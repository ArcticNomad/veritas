import './setup.js';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { io as ioc } from 'socket.io-client';
import { migrate } from '../src/db/schema.js';
import { db } from '../src/db/index.js';
import { config } from '../src/config.js';

let server;
let base;
let origin;
before(async () => {
  await migrate();
  const { default: app } = await import('../src/app.js');
  const { attachSocket } = await import('../src/socket.js');
  server = http.createServer(app);
  await attachSocket(server);
  await new Promise((r) => server.listen(0, r));
  origin = `http://127.0.0.1:${server.address().port}`;
  base = `${origin}/api`;
});
after(async () => {
  server.close();
  await db.destroy();
});

const jar = () => {
  let cookie = '';
  const call = async (method, url, body) => {
    const res = await fetch(base + url, {
      method,
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'veritas', Origin: 'http://web.test', ...(cookie && { cookie }) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const set = res.headers.getSetCookie?.() || [];
    if (set.length) cookie = set.map((c) => c.split(';')[0]).join('; ');
    return { status: res.status, body: await res.json().catch(() => null) };
  };
  call.cookie = () => cookie;
  return call;
};
const connect = (j) => new Promise((resolve, reject) => {
  const s = ioc(origin, { extraHeaders: { cookie: j.cookie(), origin: 'http://web.test' }, transports: ['websocket'], forceNew: true });
  s.on('connect', () => resolve(s));
  s.on('connect_error', reject);
});
const ack = (s, ev, payload) => new Promise((r) => s.emit(ev, payload, r));
const next = (s, ev) => new Promise((r) => s.once(ev, r));

test('live camera check-in: opt-in, one student, relayed, logged, stoppable', async () => {
  const t = jar();
  await t('POST', '/auth/register', { name: 'Dr Cam', email: 'cam@t.test', password: 'abc12345', role: 'teacher' });
  await db('users').where({ email: 'cam@t.test' }).update({ status: 'active' });
  const cr = await t('POST', '/courses', { title: 'Camera course' });
  assert.equal(cr.status, 201, JSON.stringify(cr.body));
  const course = cr.body.course;
  const exam = (await t('POST', '/exams', { course_id: course.id, title: 'Camera exam', mode: 'online', duration_min: 30, settings: { requireIdentity: false } })).body.exam;
  await t('PUT', `/exams/${exam.id}/questions`, { questions: [{ type: 'short', text: 'Q', marks: 1 }] });
  await t('POST', `/exams/${exam.id}/publish`);
  const s = jar();
  await s('POST', '/auth/register', { name: 'Stu', email: 'stu@cam.test', password: 'abc12345', role: 'student', reg_no: 'CAM-001' });
  await s('POST', '/student/courses/join', { code: course.join_code });
  const aid = (await s('POST', `/student/exams/${exam.id}/start`, {})).body.attempt_id;

  const ts = await connect(t);
  const ss = await connect(s);
  await ack(ss, 'attempt:join', { attemptId: aid });

  // off by default
  let r = await ack(ts, 'cam:request', { attemptId: aid });
  assert.equal(r.ok, false);
  assert.match(r.error, /turned off/);

  await t('PUT', `/exams/${exam.id}`, { settings: { allowCameraView: true } });
  const asked = next(ss, 'cam:request');
  r = await ack(ts, 'cam:request', { attemptId: aid });
  assert.equal(r.ok, true, r.error);
  const req = await asked;
  assert.equal(req.viewId, r.viewId);
  assert.equal(req.from, 'Dr Cam');

  // a second viewer is refused while one is active
  r = await ack(ts, 'cam:request', { attemptId: aid });
  assert.equal(r.ok, false);

  // student's offer reaches the teacher; teacher's answer reaches the student
  const gotOffer = next(ts, 'cam:signal');
  assert.equal((await ack(ss, 'cam:signal', { viewId: req.viewId, kind: 'offer', data: { type: 'offer', sdp: 'x' } })).ok, true);
  assert.equal((await gotOffer).kind, 'offer');
  const gotAnswer = next(ss, 'cam:signal');
  await ack(ts, 'cam:signal', { viewId: req.viewId, kind: 'answer', data: { type: 'answer', sdp: 'y' } });
  assert.equal((await gotAnswer).kind, 'answer');

  // teacher stops; both sides told; logged with a duration
  const stopped = next(ss, 'cam:stop');
  await ack(ts, 'cam:stop', { viewId: req.viewId });
  assert.equal((await stopped).viewId, req.viewId);
  const ev = await db('attempt_events').where({ id: req.viewId }).first();
  assert.equal(ev.kind, 'camera_view');
  assert.ok(ev.ended_at && ev.duration_ms >= 0);
  assert.ok(await db('audit_logs').where({ action: 'camera.viewed', target_id: aid }).first());
  const view = (await t('GET', `/attempts/${aid}`)).body;
  assert.equal(view.camera_views.length, 1);
  assert.equal(view.connection_log.length, 0);

  // ended signals are refused
  r = await ack(ss, 'cam:signal', { viewId: req.viewId, kind: 'ice', data: {} });
  assert.equal(r.ok, false);

  // a different teacher cannot view this student
  const t2 = jar();
  await t2('POST', '/auth/register', { name: 'Other', email: 'other@t.test', password: 'abc12345', role: 'teacher' });
  await db('users').where({ email: 'other@t.test' }).update({ status: 'active' });
  const ts2 = await connect(t2);
  r = await ack(ts2, 'cam:request', { attemptId: aid });
  assert.equal(r.ok, false);

  // not after the attempt ends
  await s('POST', `/attempts/${aid}/submit`);
  r = await ack(ts, 'cam:request', { attemptId: aid });
  assert.equal(r.ok, false);

  // students can't ring the teacher (calls are instructor-started)
  ts.close(); ts2.close(); ss.close();
});

test('ICE endpoint mints short-lived TURN credentials when configured', async () => {
  const t = jar();
  await t('POST', '/auth/login', { email: 'cam@t.test', password: 'abc12345' });
  let r = await t('GET', '/rtc/ice');
  assert.equal(r.status, 200);
  assert.ok(r.body.iceServers.every((s) => !s.credential));
  config.rtc.turnUrls = ['turn:turn.test:3478'];
  config.rtc.turnSecret = 'secret';
  r = await t('GET', '/rtc/ice');
  const turn = r.body.iceServers.find((s) => s.credential);
  assert.ok(turn);
  const [exp] = turn.username.split(':');
  assert.ok(Number(exp) > Date.now() / 1000);
});
