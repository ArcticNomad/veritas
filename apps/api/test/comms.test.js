import './setup.js';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { migrate } from '../src/db/schema.js';
import { db } from '../src/db/index.js';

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
  return async (method, url, body) => {
    const res = await fetch(base + url, {
      method,
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'veritas', Origin: 'http://web.test', ...(cookie && { cookie }) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const set = res.headers.getSetCookie?.() || [];
    if (set.length) cookie = set.map((c) => c.split(';')[0]).join('; ');
    return { status: res.status, body: await res.json().catch(() => null) };
  };
};

test('calm exams at scale: notes, help, announcements, clusters, bulk review', async () => {
  const t = jar();
  await t('POST', '/auth/register', { name: 'Dr T', email: 'dr@c.test', password: 'abc12345', role: 'teacher' });
  await db('users').where({ email: 'dr@c.test' }).update({ status: 'active' });
  const course = (await t('POST', '/courses', { title: 'DIP' })).body.course;
  const exam = (await t('POST', '/exams', { course_id: course.id, title: 'Mid', mode: 'online', duration_min: 30, settings: { requireIdentity: false } })).body.exam;
  await t('PUT', `/exams/${exam.id}/questions`, { questions: [{ type: 'short', text: 'Q', marks: 5 }] });
  await t('POST', `/exams/${exam.id}/publish`);

  const students = [];
  for (let i = 0; i < 4; i++) {
    const s = jar();
    await s('POST', '/auth/register', { name: `S${i}`, email: `s${i}@c.test`, password: 'abc12345', role: 'student', reg_no: `SP26-BCS-0${i}` });
    await s('POST', '/student/courses/join', { code: course.join_code });
    const aid = (await s('POST', `/student/exams/${exam.id}/start`, {})).body.attempt_id;
    // everyone gets a full-screen exit at about the same time (shared cause)
    const f = (await s('POST', `/attempts/${aid}/flags`, { type: 'fullscreen_exit', details: {} })).body.flag;
    students.push({ s, aid, flag: f });
  }
  const { s, aid, flag } = students[0];

  // live appeal is refused for ordinary flags; a note is accepted instead
  let r = await s('POST', `/appeals/flags/${flag.id}`, { reason: 'It was an accident, sorry' });
  assert.equal(r.status, 409);
  r = await s('POST', `/attempts/${aid}/flags/${flag.id}/note`, { note: 'The PDF pop-up took me out of full-screen' });
  assert.equal(r.status, 200);
  r = await s('GET', `/attempts/${aid}`);
  assert.equal(r.body.flags[0].student_note, 'The PDF pop-up took me out of full-screen');
  assert.equal(r.body.flags[0].can_appeal, false);

  // students cannot ring the teacher (socket check is unit-level; HTTP: one open help request at a time)
  r = await s('POST', `/attempts/${aid}/help`, { category: 'question', message: 'Is Q1 about the Laplacian?' });
  assert.equal(r.status, 201);
  const hid = r.body.help.id;
  r = await s('POST', `/attempts/${aid}/help`, { category: 'other', message: 'Hello again' });
  assert.equal(r.status, 409);
  r = await t('GET', `/exams/${exam.id}/help`);
  assert.equal(r.body.help.length, 1);
  r = await t('POST', `/exams/${exam.id}/help/${hid}/reply`, { reply: 'Yes.' });
  assert.equal(r.body.help.status, 'answered');
  r = await s('POST', `/attempts/${aid}/help`, { category: 'technical', message: 'Camera froze' });
  assert.equal(r.status, 201);

  // broadcast
  r = await t('POST', `/exams/${exam.id}/announcements`, { message: 'Q1 typo: 4x4 matrix' });
  assert.equal(r.status, 201);
  r = await s('GET', `/attempts/${aid}`);
  assert.equal(r.body.announcements[0].message, 'Q1 typo: 4x4 matrix');

  // cluster: 4 students, same flag, same minute
  r = await t('GET', `/exams/${exam.id}/flag-clusters`);
  assert.equal(r.status, 200);
  const c = r.body.clusters.find((x) => x.type === 'fullscreen_exit');
  assert.ok(c, 'cluster found');
  assert.equal(c.students, 4);

  // the student note puts the attempt in the review queue
  r = await t('GET', `/exams/review-queue?examId=${exam.id}`);
  assert.ok(r.body.items.some((x) => x.id === aid && x.reasons.some((y) => y.kind === 'note')));

  r = await t('POST', `/exams/${exam.id}/flags/bulk`, { flag_ids: c.flag_ids, status: 'dismissed', note: 'Known pop-up issue' });
  assert.equal(r.body.updated, 4);
  const after = await db('flags').whereIn('id', c.flag_ids);
  assert.ok(after.every((x) => x.status === 'dismissed' && x.review_note === 'Known pop-up issue'));
  r = await t('GET', `/exams/${exam.id}/flag-clusters`);
  assert.equal(r.body.clusters.length, 0);

  // saved replies come pre-filled
  r = await t('GET', '/replies');
  assert.ok(r.body.replies.length >= 3);

  // after results are released, appeals open (for flags that were not dismissed)
  const other = students[1];
  const f2 = (await other.s('POST', `/attempts/${other.aid}/flags`, { type: 'tab_switch', details: { durationMs: 5000 } })).body.flag;
  await other.s('POST', `/attempts/${other.aid}/submit`);
  await t('POST', `/exams/${exam.id}/publish-results`, { publish: true });
  r = await other.s('POST', `/appeals/flags/${f2.id}`, { reason: 'My browser crashed and reopened' });
  assert.equal(r.status, 201);
  r = await other.s('POST', `/appeals/flags/${other.flag.id}`, { reason: 'Dismissed already, try anyway' });
  assert.equal(r.status, 409);
});
