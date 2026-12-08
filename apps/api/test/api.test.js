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
  return async (method, url, body, headers = {}) => {
    const res = await fetch(base + url, {
      method,
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'veritas', Origin: 'http://web.test', ...(cookie && { cookie }), ...headers },
      body: body ? JSON.stringify(body) : undefined,
    });
    const set = res.headers.getSetCookie?.() || [];
    if (set.length) cookie = set.map((c) => c.split(';')[0]).join('; ');
    return { status: res.status, body: await res.json().catch(() => null), headers: res.headers };
  };
};

test('student registration requires reg no; teacher starts pending', async () => {
  const s = jar();
  let r = await s('POST', '/auth/register', { name: 'Stu', email: 'stu@t.test', password: 'abc12345', role: 'student' });
  assert.equal(r.status, 400);
  r = await s('POST', '/auth/register', { name: 'Stu', email: 'stu@t.test', password: 'abc12345', role: 'student', reg_no: 'fa23-bcs-001' });
  assert.equal(r.status, 201);
  assert.equal(r.body.user.reg_no, 'FA23-BCS-001');
  assert.equal(r.body.user.face_enrolled, false);

  const t = jar();
  r = await t('POST', '/auth/register', { name: 'Teach', email: 'teach@t.test', password: 'abc12345', role: 'teacher' });
  assert.equal(r.body.user.status, 'pending');
  r = await t('GET', '/courses');
  assert.equal(r.status, 403);
});

test('CSRF header is required for mutations', async () => {
  const res = await fetch(`${base}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  assert.equal(res.status, 403);
});

test('admin endpoints reject the web origin (CORS) and unauthenticated calls', async () => {
  const pre = await fetch(`${base}/admin/auth/login`, { method: 'OPTIONS', headers: { Origin: 'http://web.test', 'Access-Control-Request-Method': 'POST' } });
  assert.equal(pre.headers.get('access-control-allow-origin'), null);
  const ok = await fetch(`${base}/admin/auth/login`, { method: 'OPTIONS', headers: { Origin: 'http://admin.test', 'Access-Control-Request-Method': 'POST' } });
  assert.equal(ok.headers.get('access-control-allow-origin'), 'http://admin.test');
  const r = await fetch(`${base}/admin/overview`);
  assert.equal(r.status, 401);
});

test('password change revokes other sessions', async () => {
  const a = jar();
  const b = jar();
  const rg = await a('POST', '/auth/register', { name: 'Pat', email: 'p@t.test', password: 'abc12345', role: 'student', reg_no: 'X-1' });
  assert.equal(rg.status, 201, JSON.stringify(rg.body));
  const lg = await b('POST', '/auth/login', { email: 'p@t.test', password: 'abc12345' });
  assert.equal(lg.status, 200, JSON.stringify(lg.body));
  assert.equal((await b('GET', '/auth/me')).status, 200);
  assert.equal((await a('POST', '/auth/me/password', { current: 'abc12345', next: 'newpass123' })).status, 200);
  assert.equal((await b('GET', '/auth/me')).status, 401);
  assert.equal((await a('GET', '/auth/me')).status, 200);
});
