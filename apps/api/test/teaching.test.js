import './setup.js';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { migrate } from '../src/db/schema.js';
import { db } from '../src/db/index.js';
import { readXlsx, parseCsv } from '../src/lib/sheets.js';

let server;
let base;
before(async () => {
  await migrate();
  const { default: app } = await import('../src/app.js');
  server = http.createServer(app).listen(0);
  base = `http://127.0.0.1:${server.address().port}/api`;
});
after(async () => {
  server.close();
  await db.destroy();
});

const jar = () => {
  let cookie = '';
  const call = async (method, url, body, { raw = false, form } = {}) => {
    const headers = { 'X-Requested-With': 'veritas', Origin: 'http://web.test', ...(cookie && { cookie }) };
    if (!form) headers['Content-Type'] = 'application/json';
    const res = await fetch(base + url, { method, headers, body: form || (body ? JSON.stringify(body) : undefined) });
    const set = res.headers.getSetCookie?.() || [];
    if (set.length) cookie = set.map((c) => c.split(';')[0]).join('; ');
    if (raw) return { status: res.status, buf: Buffer.from(await res.arrayBuffer()), headers: res.headers };
    return { status: res.status, body: await res.json().catch(() => null) };
  };
  return call;
};

async function setup() {
  const t = jar();
  await t('POST', '/auth/register', { name: 'Dr T', email: 'dr@t.test', password: 'abc12345', role: 'teacher' });
  await db('users').where({ email: 'dr@t.test' }).update({ status: 'active' });
  const course = (await t('POST', '/courses', { title: 'Image Processing', code: 'CSC331' })).body.course;
  const exam = (await t('POST', '/exams', {
    course_id: course.id, title: 'Quiz 1', mode: 'online', duration_min: 30,
    settings: { requireIdentity: false, requireFullscreen: false },
  })).body.exam;
  const qs = (await t('PUT', `/exams/${exam.id}/questions`, {
    questions: [
      { type: 'mcq', text: 'Pick $x^2$', options: ['a', 'b'], correct_option: 0, marks: 2 },
      { type: 'long', text: 'Explain the Laplacian', marks: 10, rubric: { criteria: [{ label: 'Definition', points: 4 }], comments: ['Good'] } },
    ],
  })).body.questions;
  await t('POST', `/exams/${exam.id}/publish`);
  const students = [];
  for (const [i, name] of ['Ali', 'Sara', 'Bilal'].entries()) {
    const s = jar();
    await s('POST', '/auth/register', { name, email: `${name}@t.test`, password: 'abc12345', role: 'student', reg_no: `FA23-BCS-00${i + 1}` });
    await s('POST', '/student/courses/join', { code: course.join_code });
    students.push(s);
  }
  return { t, course, exam, qs, students };
}

let ctx;

test('grade by question, rubric and totals', async () => {
  ctx = await setup();
  const { t, exam, qs, students } = ctx;
  const [ali, sara] = students;
  const a1 = (await ali('POST', `/student/exams/${exam.id}/start`, {})).body.attempt_id;
  const a2 = (await sara('POST', `/student/exams/${exam.id}/start`, {})).body.attempt_id;
  await ali('PUT', `/attempts/${a1}/answers`, { answers: [{ question_id: qs[0].id, selected_option: 0 }, { question_id: qs[1].id, response: 'It is a second derivative filter' }] });
  await sara('PUT', `/attempts/${a2}/answers`, { answers: [{ question_id: qs[0].id, selected_option: 1 }] });

  // cannot grade while writing
  let r = await t('PUT', `/exams/${exam.id}/grading`, { attempt_id: a1, question_id: qs[1].id, score: 5 });
  assert.equal(r.status, 409);

  await ali('POST', `/attempts/${a1}/submit`);
  await sara('POST', `/attempts/${a2}/submit`);

  r = await t('GET', `/exams/${exam.id}/grading`);
  assert.equal(r.status, 200);
  assert.equal(r.body.attempts.length, 2);
  assert.deepEqual(r.body.questions[1].rubric.criteria, [{ label: 'Definition', points: 4 }]);
  assert.equal(r.body.answers.find((x) => x.attempt_id === a1 && x.question_id === qs[0].id).score, 2); // MCQ auto-marked

  r = await t('PUT', `/exams/${exam.id}/grading`, { attempt_id: a1, question_id: qs[1].id, score: 11 });
  assert.equal(r.status, 400); // over max
  r = await t('PUT', `/exams/${exam.id}/grading`, { attempt_id: a1, question_id: qs[1].id, score: 7, feedback: 'Good' });
  assert.equal(r.status, 200);
  assert.equal(r.body.attempt.total_score, 9);
  assert.equal(r.body.attempt.graded, true);

  r = await t('PUT', `/exams/${exam.id}/questions/${qs[1].id}/rubric`, { criteria: [{ label: 'Formula', points: 3 }], comments: ['Show the kernel'] });
  assert.equal(r.status, 200);
  assert.equal(r.body.rubric.comments[0], 'Show the kernel');
});

test('export xlsx includes absent students; fill a CSV marks sheet', async () => {
  const { t, exam } = ctx;
  const r = await t('GET', `/exams/${exam.id}/export.xlsx`, null, { raw: true });
  assert.equal(r.status, 200);
  const grid = readXlsx(r.buf);
  assert.equal(grid[0][0], 'Registration No.');
  const bilal = grid.find((row) => row[0] === 'FA23-BCS-003');
  assert.equal(bilal[grid[0].indexOf('Status')], 'Absent');
  const ali = grid.find((row) => row[0] === 'FA23-BCS-001');
  assert.equal(ali[grid[0].indexOf('Total')], '9');

  const csv = 'Sr,Reg. No.,Name,Marks Obtained\r\n1,fa23-bcs-001,Ali,\r\n2,FA23-BCS-003,Bilal,\r\n3,FA23-BCS-999,Ghost,\r\n';
  const form = new FormData();
  form.append('sheet', new Blob([csv], { type: 'text/csv' }), 'cuonline.csv');
  const f = await t('POST', `/exams/${exam.id}/export/fill`, null, { form });
  assert.equal(f.status, 200, JSON.stringify(f.body));
  assert.equal(f.body.summary.target_column, 'Marks Obtained');
  assert.equal(f.body.summary.matched, 2);
  assert.deepEqual(f.body.summary.unmatched_rows, ['FA23-BCS-999']);
  const filled = parseCsv(Buffer.from(f.body.file_base64, 'base64').toString('utf8')).rows;
  assert.equal(filled[1][3], '9');
  assert.equal(filled[2][3], 'A');
});

test('disconnections are logged but the timer is not paused', async () => {
  const { exam, students } = ctx;
  const bilal = students[2];
  const aid = (await bilal('POST', `/student/exams/${exam.id}/start`, {})).body.attempt_id;
  const before = await db('attempts').where({ id: aid }).first();
  // simulate 2 minutes of silence (power cut)
  await db('attempts').where({ id: aid }).update({ last_seen_at: before.last_seen_at - 120000 });
  const r = await bilal('GET', `/attempts/${aid}`);
  assert.equal(r.status, 200);
  const after = await db('attempts').where({ id: aid }).first();
  assert.equal(after.deadline_at, before.deadline_at);
  assert.equal(r.body.connection_log.length, 1);
  assert.ok(r.body.connection_log[0].duration_ms >= 119000);
});

test('review queue surfaces high flags and appeals, summarises low flags', async () => {
  const { t, exam, students } = ctx;
  const aid = (await db('attempts').where({ exam_id: exam.id, status: 'in_progress' }).first()).id;
  const bilal = students[2];
  for (let i = 0; i < 3; i++) await bilal('POST', `/attempts/${aid}/flags`, { type: 'copy_paste', details: { action: 'paste' } });
  let r = await t('GET', `/exams/review-queue?examId=${exam.id}`);
  assert.equal(r.status, 200);
  // copy_paste is low severity, but the 3rd repeat escalates to high -> needs attention
  const item = r.body.items.find((x) => x.id === aid);
  assert.ok(item, 'escalated attempt is queued');
  assert.ok(item.risk > 0);
  assert.ok(item.reasons.length > 0);

  r = await t('GET', `/exams/review-queue?examId=${exam.id}&all=1`);
  assert.ok(r.body.items.length >= 3);
});

test('duplicate exam into another course; question bank round trip', async () => {
  const { t, exam } = ctx;
  const c2 = (await t('POST', '/courses', { title: 'Image Processing — Section B' })).body.course;
  let r = await t('POST', `/exams/${exam.id}/duplicate`, { course_id: c2.id, title: 'Quiz 1 (B)' });
  assert.equal(r.status, 201);
  const copy = r.body.exam;
  assert.equal(copy.status, 'draft');
  assert.equal(copy.course_id, c2.id);
  const qs = (await t('GET', `/exams/${copy.id}`)).body.questions;
  assert.equal(qs.length, 2);
  assert.equal(qs[1].rubric.criteria[0].label, 'Formula');

  r = await t('POST', '/bank', { questions: qs.map(({ type, text, options, correct_option, marks, rubric }) => ({ type, text, options, correct_option, marks, rubric })), source: 'CSC331 · Quiz 1' });
  assert.equal(r.body.added, 2);
  r = await t('POST', '/bank', { questions: [{ type: 'long', text: 'Explain the Laplacian', marks: 10 }] });
  assert.equal(r.body.added, 0); // duplicate text skipped
  r = await t('GET', '/bank?q=laplacian');
  assert.equal(r.body.questions.length, 1);
  r = await t('DELETE', `/bank/${r.body.questions[0].id}`);
  assert.equal(r.status, 200);
});

test('student system check is recorded and shown on the course roster', async () => {
  const { t, course, students } = ctx;
  const ali = students[0];
  let r = await ali('POST', '/student/system-check', { results: { camera: { ok: true }, face: { ok: true }, browser: { ok: true }, network: { ok: false, detail: 'slow' } } });
  assert.equal(r.status, 201);
  assert.equal(r.body.passed, false);
  r = await t('GET', `/courses/${course.id}`);
  const row = r.body.students.find((s) => s.reg_no === 'FA23-BCS-001');
  assert.equal(row.system_check.passed, false);
  assert.deepEqual(row.system_check.failed, ['network']);
});

test('releasing results deletes student photos and snapshots for that exam', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const { tmpDir } = await import('./setup.js');
  const { t, exam } = ctx;
  const a = await db('attempts').where({ exam_id: exam.id }).first();
  // plant an identity photo and an evidence snapshot on disk
  const dir = path.join(tmpDir, 'uploads', 'snapshots');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'p1.jpg'), 'x');
  fs.writeFileSync(path.join(dir, 's1.jpg'), 'x');
  const [cid] = await db('identity_checks').insert({ user_id: a.student_id, exam_id: exam.id, attempt_id: a.id, kind: 'start', result: 'match', photo_path: 'snapshots/p1.jpg', created_at: Date.now() }).returning('id');
  await db('flags').insert({ attempt_id: a.id, type: 'tab_switch', severity: 'medium', explanation: 'x', snapshot_path: 'snapshots/s1.jpg', occurred_at: Date.now() });

  const r = await t('POST', `/exams/${exam.id}/publish-results`, { publish: true });
  assert.equal(r.status, 200);
  assert.equal(r.body.purged.identity_photos, 1);
  assert.equal(r.body.purged.snapshots, 1);
  assert.equal(fs.existsSync(path.join(dir, 'p1.jpg')), false);
  assert.equal(fs.existsSync(path.join(dir, 's1.jpg')), false);
  const id = typeof cid === 'object' ? cid.id : cid;
  assert.equal((await db('identity_checks').where({ id }).first()).photo_path, null);
  assert.ok((await db('exams').where({ id: exam.id }).first()).media_purged_at);
  // the photo endpoint now 404s and the enrolled reference photo is no longer viewable by the teacher
  assert.equal((await t('GET', `/review/identity-checks/${id}/photo`)).status, 404);
  assert.equal((await t('GET', `/review/students/${a.student_id}/face/0`)).status, 404);
});
