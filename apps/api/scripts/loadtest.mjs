// Load test: N concurrent students start the seeded online exam, keep a socket open with heartbeats,
// autosave answers every ~3s and raise a flag every ~12s for 30s. Usage: node scripts/loadtest.mjs 200
import { io } from 'socket.io-client';
// Run against a server started with the same JWT_SECRET (and DATABASE_URL, if using Postgres).
const { db, insertId } = await import('../src/db/index.js');
const { signToken } = await import('../src/lib/auth.js');
const N = Number(process.argv[2] || 200), DUR = 30000, B = process.env.TARGET || 'http://localhost:4000';
const hash = (await db('users').where({ email: 'student@veritas.test' }).first()).password_hash;
const users = [];
for (let i = 0; i < N; i++) {
  const email = `load${i}@veritas.test`;
  let u = await db('users').where({ email }).first();
  const id = u?.id ?? await insertId('users', { name: `Load ${i}`, email, role: 'student', password_hash: hash, created_at: Date.now() });
  if (!(await db('enrollments').where({ course_id: 1, student_id: id }).first())) await db('enrollments').insert({ course_id: 1, student_id: id, created_at: Date.now() });
  users.push({ id, role: 'student', token_version: 0 });
}
// the load test measures proctoring traffic, not face matching: disable the identity gate on exam 1
const ex = await db('exams').where({ id: 1 }).first();
await db('exams').where({ id: 1 }).update({ settings: JSON.stringify({ ...JSON.parse(ex.settings || '{}'), requireIdentity: false }) });
await db.destroy();
const lat = { save: [], flag: [], start: [] }; let errors = 0;
async function call(kind, cookie, method, url, body) {
  const t = performance.now();
  const r = await fetch(B + url, { method, headers: { cookie, 'Content-Type': 'application/json', 'X-Requested-With': 'veritas' }, body: body && JSON.stringify(body) });
  lat[kind]?.push(performance.now() - t);
  if (!r.ok) errors++;
  return r.json().catch(() => ({}));
}
const qids = [1, 2, 3, 4, 5, 6, 7, 8, 9];
const t0 = Date.now();
await Promise.all(users.map(async (u, i) => {
  const cookie = `veritas_session=${signToken(u)}`;
  const s = await call('start', cookie, 'POST', '/api/student/exams/1/start');
  const sock = io(B, { transports: ['websocket'], extraHeaders: { cookie } });
  await new Promise((r) => sock.on('connect', r));
  sock.emit('attempt:join', { attemptId: s.attempt_id }, () => {});
  const hb = setInterval(() => sock.emit('attempt:heartbeat', { attemptId: s.attempt_id, status: { faces: 1, fullscreen: true, visible: true } }, () => {}), 2000);
  const end = Date.now() + DUR;
  let k = 0;
  while (Date.now() < end) {
    await new Promise((r) => setTimeout(r, 2500 + Math.random() * 1000));
    await call('save', cookie, 'PUT', `/api/attempts/${s.attempt_id}/answers`, { answers: [{ question_id: qids[k % 9], response: `answer ${k} `.repeat(20), selected_option: k % 4 }] });
    if (k++ % 4 === 3) await call('flag', cookie, 'POST', `/api/attempts/${s.attempt_id}/flags`, { type: 'gaze_away', details: { durationMs: 4000, direction: 'left' }, confidence: 0.7 });
  }
  clearInterval(hb); sock.close();
}));
const pct = (a, p) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length * p)]?.toFixed(1); };
for (const k of Object.keys(lat)) console.log(`${k.padEnd(6)} n=${lat[k].length} p50=${pct(lat[k], 0.5)}ms p95=${pct(lat[k], 0.95)}ms p99=${pct(lat[k], 0.99)}ms`);
console.log(`errors=${errors} students=${N} wall=${((Date.now() - t0) / 1000).toFixed(1)}s`);
process.exit(0);
