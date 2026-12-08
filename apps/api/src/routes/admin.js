import { Router } from 'express';
import bcrypt from 'bcryptjs';
import rateLimit from 'express-rate-limit';
import QRCode from 'qrcode';
import { z } from 'zod';
import { USER_STATUS } from '@veritas/shared';
import { db, insertId, now, parseJson } from '../db/index.js';
import { ah, parse, HttpError } from '../lib/http.js';
import {
  ADMIN_COOKIE, adminCookieOptions, newTotpSecret, publicAdmin, requireAdmin, requireAdminOrigin, sealSecret,
  setAdminCookie, totpFor, verifyTotp,
} from '../lib/adminAuth.js';
import { readEncrypted } from '../lib/secure.js';
import { audit } from '../lib/audit.js';
import { notify } from '../lib/realtime.js';
import { removeFile } from '../lib/uploads.js';
import { getProfile } from '../lib/identity.js';
import { adminMaySeeEnrollment } from '../lib/privacy.js';

const r = Router();
r.use(requireAdminOrigin);

const loginLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 20, standardHeaders: true, legacyHeaders: false });
const codeLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: true, legacyHeaders: false });
const DUMMY = bcrypt.hashSync('timing-equaliser', 12);
const num = (x) => Number(x || 0);

// =================== auth ===================

r.post('/auth/login', loginLimiter, ah(async (req, res) => {
  const { email, password } = parse(z.object({ email: z.string().trim().toLowerCase().email(), password: z.string().min(1).max(200) }), req.body);
  const admin = await db('admins').where({ email }).first();
  const ok = await bcrypt.compare(password, admin?.password_hash || DUMMY);
  if (!admin || !ok || !admin.active) {
    await audit({ req, actorType: 'system', action: 'admin.login_failed', meta: { email } });
    throw new HttpError(401, 'Invalid credentials');
  }
  const scope = admin.totp_enabled ? 'mfa' : 'setup';
  setAdminCookie(res, admin, scope);
  res.json({ next: scope === 'mfa' ? 'totp' : 'setup' });
}));

r.post('/auth/totp/setup', requireAdmin(['setup']), ah(async (req, res) => {
  const secret = newTotpSecret();
  await db('admins').where({ id: req.admin.id }).update({ totp_secret: sealSecret(secret) });
  const uri = totpFor(req.admin, secret).toString();
  res.json({ secret, uri, qr: await QRCode.toDataURL(uri, { margin: 1, width: 220 }) });
}));

r.post('/auth/totp/enable', codeLimiter, requireAdmin(['setup']), ah(async (req, res) => {
  const { code } = parse(z.object({ code: z.string().trim().min(6).max(8) }), req.body);
  const admin = await db('admins').where({ id: req.admin.id }).first();
  if (!verifyTotp(admin, code)) throw new HttpError(400, 'That code is not valid — check your authenticator app and device clock');
  await db('admins').where({ id: admin.id }).update({ totp_enabled: true, last_login_at: now() });
  await audit({ req, action: 'admin.totp_enabled', targetType: 'admin', targetId: admin.id });
  await audit({ req, action: 'admin.login', targetType: 'admin', targetId: admin.id });
  setAdminCookie(res, admin, 'full');
  res.json({ admin: publicAdmin({ ...admin, totp_enabled: true }) });
}));

r.post('/auth/totp/verify', codeLimiter, requireAdmin(['mfa']), ah(async (req, res) => {
  const { code } = parse(z.object({ code: z.string().trim().min(6).max(8) }), req.body);
  if (!verifyTotp(req.admin, code)) {
    await audit({ req, action: 'admin.login_failed', targetType: 'admin', targetId: req.admin.id, meta: { stage: 'totp' } });
    throw new HttpError(400, 'Invalid code');
  }
  await db('admins').where({ id: req.admin.id }).update({ last_login_at: now() });
  await audit({ req, action: 'admin.login', targetType: 'admin', targetId: req.admin.id });
  setAdminCookie(res, req.admin, 'full');
  res.json({ admin: publicAdmin(req.admin) });
}));

r.post('/auth/logout', (req, res) => {
  res.clearCookie(ADMIN_COOKIE, { ...adminCookieOptions(0), maxAge: undefined });
  res.json({ ok: true });
});

r.get('/auth/me', requireAdmin(), (req, res) => res.json({ admin: publicAdmin(req.admin) }));

r.post('/auth/password', codeLimiter, requireAdmin(), ah(async (req, res) => {
  const { current, next, code } = parse(z.object({ current: z.string().min(1), next: z.string().min(12, 'Admin passwords need at least 12 characters').max(200), code: z.string().min(6) }), req.body);
  if (!(await bcrypt.compare(current, req.admin.password_hash))) throw new HttpError(400, 'Current password is incorrect');
  if (!verifyTotp(req.admin, code)) throw new HttpError(400, 'Invalid authenticator code');
  await db('admins').where({ id: req.admin.id }).update({ password_hash: await bcrypt.hash(next, 12), token_version: (req.admin.token_version || 0) + 1 });
  const fresh = await db('admins').where({ id: req.admin.id }).first();
  setAdminCookie(res, fresh, 'full');
  res.json({ ok: true });
}));

// everything below needs a full admin session
r.use(requireAdmin());

// =================== overview ===================

r.get('/overview', ah(async (req, res) => {
  const t = now();
  const weekAgo = t - 7 * 86400e3;
  const usersBy = await db('users').select('role', 'status').count({ n: '*' }).groupBy('role', 'status');
  const examsBy = await db('exams').select('status').count({ n: '*' }).groupBy('status');
  const [courses, live, openAppeals, pendingTeachers, pendingFace, enrolledFaces, students] = await Promise.all([
    db('courses').count({ n: '*' }).first(),
    db('attempts').whereIn('status', ['in_progress', 'uploading']).count({ n: '*' }).first(),
    db('appeals').where({ status: 'open' }).count({ n: '*' }).first(),
    db('users').where({ role: 'teacher', status: USER_STATUS.PENDING }).count({ n: '*' }).first(),
    db('face_reenroll_requests').where({ status: 'pending' }).count({ n: '*' }).first(),
    db('face_profiles').count({ n: '*' }).first(),
    db('users').where({ role: 'student' }).count({ n: '*' }).first(),
  ]);
  const flags = await db('flags').where('occurred_at', '>', weekAgo).select('severity', 'occurred_at');
  const days = [...Array(7)].map((_, i) => {
    const start = new Date(t - (6 - i) * 86400e3);
    start.setHours(0, 0, 0, 0);
    return { day: start.getTime(), low: 0, medium: 0, high: 0 };
  });
  for (const f of flags) {
    const d = [...days].reverse().find((x) => f.occurred_at >= x.day);
    if (d) d[f.severity]++;
  }
  const idChecks = await db('identity_checks').where('created_at', '>', weekAgo).select('result').count({ n: '*' }).groupBy('result');
  const recentAudit = await db('audit_logs').orderBy('created_at', 'desc').limit(8);
  res.json({
    users: usersBy.map((x) => ({ ...x, n: num(x.n) })),
    exams: Object.fromEntries(examsBy.map((x) => [x.status, num(x.n)])),
    courses: num(courses.n),
    live_attempts: num(live.n),
    open_appeals: num(openAppeals.n),
    pending_teachers: num(pendingTeachers.n),
    pending_face_requests: num(pendingFace.n),
    face_enrolled: num(enrolledFaces.n),
    students: num(students.n),
    flags_by_day: days,
    identity_checks: Object.fromEntries(idChecks.map((x) => [x.result, num(x.n)])),
    recent_audit: recentAudit.map((a) => ({ ...a, meta: parseJson(a.meta) })),
  });
}));

// =================== users ===================

r.get('/users', ah(async (req, res) => {
  const { q = '', role, status, page = 1, pageSize = 25 } = req.query;
  const base = db('users as u').leftJoin('face_profiles as f', 'f.user_id', 'u.id');
  if (q) {
    const like = `%${String(q).toLowerCase()}%`;
    base.where((w) => w.whereRaw('lower(u.name) like ?', [like]).orWhereRaw('lower(u.email) like ?', [like]).orWhereRaw('lower(coalesce(u.reg_no, \'\')) like ?', [like]));
  }
  if (role) base.andWhere('u.role', role);
  if (status) base.andWhere('u.status', status);
  const total = num((await base.clone().count({ n: '*' }).first()).n);
  const size = Math.min(100, Math.max(5, Number(pageSize)));
  const rows = await base.clone()
    .select('u.id', 'u.name', 'u.email', 'u.role', 'u.status', 'u.reg_no', 'u.institution', 'u.created_at', 'u.last_login_at', 'f.created_at as face_enrolled_at')
    .orderBy('u.created_at', 'desc').limit(size).offset((Math.max(1, Number(page)) - 1) * size);
  res.json({ users: rows, total, page: Number(page), pageSize: size });
}));

async function loadUser(id) {
  const u = await db('users').where({ id }).first();
  if (!u) throw new HttpError(404, 'User not found');
  return u;
}

r.get('/users/:id', ah(async (req, res) => {
  const u = await loadUser(req.params.id);
  const face = await getProfile(u.id);
  const courses = u.role === 'teacher'
    ? await db('courses').where({ teacher_id: u.id }).select('id', 'title', 'code', 'created_at')
    : await db('enrollments as en').join('courses as c', 'c.id', 'en.course_id').where('en.student_id', u.id).select('c.id', 'c.title', 'c.code', 'en.created_at');
  const attempts = u.role === 'student'
    ? await db('attempts as a').join('exams as e', 'e.id', 'a.exam_id').where('a.student_id', u.id)
      .select('a.id', 'a.status', 'a.identity_status', 'a.started_at', 'a.total_score', 'e.title as exam_title',
        db.raw('(select count(*) from flags f where f.attempt_id = a.id) as flags')).orderBy('a.started_at', 'desc').limit(20)
    : [];
  const checks = await db('identity_checks as ic').leftJoin('exams as e', 'e.id', 'ic.exam_id').where('ic.user_id', u.id)
    .select('ic.id', 'ic.kind', 'ic.result', 'ic.distance', 'ic.threshold', 'ic.created_at', 'e.title as exam_title', db.raw('case when ic.photo_path is null then 0 else 1 end as has_photo'))
    .orderBy('ic.created_at', 'desc').limit(20);
  const requests = await db('face_reenroll_requests').where({ user_id: u.id }).orderBy('created_at', 'desc');
  const auditRows = await db('audit_logs').where({ target_type: 'user', target_id: u.id }).orWhere({ actor_type: 'user', actor_id: u.id }).orderBy('created_at', 'desc').limit(30);
  res.json({
    user: { id: u.id, name: u.name, email: u.email, role: u.role, status: u.status, reg_no: u.reg_no, institution: u.institution, created_at: u.created_at, last_login_at: u.last_login_at },
    face: face ? { enrolled_at: face.created_at, photos: face.photo_paths.length, quality: face.quality, model: face.model, photos_viewable: requests.some((r) => r.status === 'pending') } : null,
    courses,
    attempts: attempts.map((a) => ({ ...a, flags: num(a.flags) })),
    identity_checks: checks.map((c) => ({ ...c, has_photo: Boolean(num(c.has_photo)) })),
    reenroll_requests: requests,
    audit: auditRows.map((a) => ({ ...a, meta: parseJson(a.meta) })),
  });
}));

r.get('/users/:id/face/:i', ah(async (req, res) => {
  // admins see enrollment photos only to decide a pending re-enrollment request
  if (!(await adminMaySeeEnrollment(Number(req.params.id)))) throw new HttpError(404, 'Photos are only viewable while a re-enrollment request is pending');
  const p = await getProfile(Number(req.params.id));
  const rel = p?.photo_paths[Number(req.params.i)];
  if (!rel) throw new HttpError(404, 'No photo');
  res.setHeader('Content-Type', 'image/jpeg');
  res.setHeader('Cache-Control', 'private, no-store');
  res.send(readEncrypted(rel));
}));

r.get('/identity-checks/:id/photo', ah(async (req, res) => {
  const c = await db('identity_checks').where({ id: req.params.id }).first();
  if (!c?.photo_path) throw new HttpError(404, 'No photo');
  res.setHeader('Content-Type', 'image/jpeg');
  res.setHeader('Cache-Control', 'private, no-store');
  res.send(readEncrypted(c.photo_path));
}));

const reasonSchema = z.object({ reason: z.string().trim().max(500).optional().default('') });

r.post('/users/:id/approve', ah(async (req, res) => {
  const u = await loadUser(req.params.id);
  if (u.status !== USER_STATUS.PENDING) throw new HttpError(409, 'User is not pending');
  await db('users').where({ id: u.id }).update({ status: USER_STATUS.ACTIVE });
  await audit({ req, action: 'user.approved', targetType: 'user', targetId: u.id });
  await notify(u.id, { type: 'account_approved', title: 'Your instructor account has been approved', body: 'You can now create courses and exams.', link: '/teacher' });
  res.json({ ok: true });
}));

r.post('/users/:id/suspend', ah(async (req, res) => {
  const u = await loadUser(req.params.id);
  const { reason } = parse(reasonSchema, req.body);
  // bump token_version: kills existing sessions immediately
  await db('users').where({ id: u.id }).update({ status: USER_STATUS.SUSPENDED, token_version: (u.token_version || 0) + 1 });
  await audit({ req, action: 'user.suspended', targetType: 'user', targetId: u.id, meta: { reason } });
  res.json({ ok: true });
}));

r.post('/users/:id/reactivate', ah(async (req, res) => {
  const u = await loadUser(req.params.id);
  await db('users').where({ id: u.id }).update({ status: USER_STATUS.ACTIVE });
  await audit({ req, action: 'user.reactivated', targetType: 'user', targetId: u.id });
  res.json({ ok: true });
}));

r.post('/users/:id/logout-all', ah(async (req, res) => {
  const u = await loadUser(req.params.id);
  await db('users').where({ id: u.id }).update({ token_version: (u.token_version || 0) + 1 });
  res.json({ ok: true });
}));

r.post('/users/:id/reset-face', ah(async (req, res) => {
  const u = await loadUser(req.params.id);
  const p = await getProfile(u.id);
  if (!p) throw new HttpError(409, 'No face enrolled');
  p.photo_paths.forEach(removeFile);
  await db('face_profiles').where({ user_id: u.id }).del();
  await audit({ req, action: 'face.reset', targetType: 'user', targetId: u.id, meta: parse(reasonSchema, req.body) });
  await notify(u.id, { type: 'face_reset', title: 'Please re-enroll your face', body: 'An administrator reset your face enrollment. You will be asked to capture new photos.', link: '/student/face' });
  res.json({ ok: true });
}));

r.delete('/users/:id', ah(async (req, res) => {
  const u = await loadUser(req.params.id);
  const { confirm } = parse(z.object({ confirm: z.string() }), req.body || {});
  if (confirm !== u.email) throw new HttpError(400, 'Type the user’s email to confirm deletion');
  const p = await getProfile(u.id);
  p?.photo_paths.forEach(removeFile);
  const checks = await db('identity_checks').where({ user_id: u.id }).whereNotNull('photo_path').pluck('photo_path');
  checks.forEach(removeFile);
  await db('users').where({ id: u.id }).del();
  await audit({ req, action: 'user.deleted', targetType: 'user', targetId: u.id, meta: { email: u.email, role: u.role } });
  res.json({ ok: true });
}));

// =================== face re-enrollment requests ===================

r.get('/face-requests', ah(async (req, res) => {
  const status = req.query.status || 'pending';
  const q = db('face_reenroll_requests as fr').join('users as u', 'u.id', 'fr.user_id')
    .select('fr.*', 'u.name', 'u.email', 'u.reg_no').orderBy('fr.created_at', 'desc').limit(200);
  if (status !== 'all') q.where('fr.status', status);
  res.json({ requests: await q });
}));

r.post('/face-requests/:id/decide', ah(async (req, res) => {
  const { decision, note } = parse(z.object({ decision: z.enum(['approved', 'rejected']), note: z.string().trim().max(500).optional().default('') }), req.body);
  const fr = await db('face_reenroll_requests').where({ id: req.params.id }).first();
  if (!fr || fr.status !== 'pending') throw new HttpError(409, 'Request is not pending');
  await db('face_reenroll_requests').where({ id: fr.id }).update({ status: decision, decision_note: note, decided_by: req.admin.id, decided_at: now() });
  await audit({ req, action: decision === 'approved' ? 'face.reenroll_approved' : 'face.reenroll_rejected', targetType: 'user', targetId: fr.user_id, meta: { requestId: fr.id, note } });
  await notify(fr.user_id, {
    type: 'face_reenroll', title: `Face re-enrollment ${decision}`,
    body: decision === 'approved' ? 'You can now capture new photos.' : note || 'Your request was not approved.',
    link: '/student/face',
  });
  res.json({ ok: true });
}));

// =================== courses / exams (read-only oversight) ===================

r.get('/courses', ah(async (req, res) => {
  const rows = await db('courses as c').join('users as t', 't.id', 'c.teacher_id')
    .select('c.id', 'c.title', 'c.code', 'c.created_at', 't.name as teacher_name', 't.email as teacher_email',
      db.raw('(select count(*) from enrollments en where en.course_id = c.id) as students'),
      db.raw('(select count(*) from exams e where e.course_id = c.id) as exams'))
    .orderBy('c.created_at', 'desc').limit(500);
  res.json({ courses: rows.map((c) => ({ ...c, students: num(c.students), exams: num(c.exams) })) });
}));

r.get('/exams', ah(async (req, res) => {
  const rows = await db('exams as e').join('courses as c', 'c.id', 'e.course_id').join('users as t', 't.id', 'c.teacher_id')
    .select('e.id', 'e.title', 'e.mode', 'e.status', 'e.start_at', 'e.end_at', 'c.title as course_title', 't.name as teacher_name',
      db.raw('(select count(*) from attempts a where a.exam_id = e.id) as attempts'),
      db.raw(`(select count(*) from flags f join attempts a on a.id = f.attempt_id where a.exam_id = e.id and f.severity = 'high') as high_flags`),
      db.raw(`(select count(*) from identity_checks ic where ic.exam_id = e.id and ic.result <> 'match') as id_failures`))
    .orderBy('e.created_at', 'desc').limit(500);
  res.json({ exams: rows.map((e) => ({ ...e, attempts: num(e.attempts), high_flags: num(e.high_flags), id_failures: num(e.id_failures) })) });
}));

// =================== audit log ===================

r.get('/audit', ah(async (req, res) => {
  const { action, q, page = 1 } = req.query;
  const size = 50;
  const base = db('audit_logs');
  if (action) base.where('action', 'like', `${String(action).replace(/[%_]/g, '')}%`);
  if (q) base.whereRaw('lower(coalesce(actor_label, \'\')) like ?', [`%${String(q).toLowerCase()}%`]);
  const total = num((await base.clone().count({ n: '*' }).first()).n);
  const rows = await base.clone().orderBy('created_at', 'desc').limit(size).offset((Math.max(1, Number(page)) - 1) * size);
  res.json({ logs: rows.map((a) => ({ ...a, meta: parseJson(a.meta) })), total, page: Number(page), pageSize: size });
}));

// =================== admins ===================

r.get('/admins', ah(async (req, res) => {
  res.json({ admins: (await db('admins').orderBy('created_at')).map((a) => ({ ...publicAdmin(a), active: Boolean(a.active), created_at: a.created_at })) });
}));

r.post('/admins', ah(async (req, res) => {
  const body = parse(z.object({ name: z.string().trim().min(2).max(120), email: z.string().trim().toLowerCase().email(), password: z.string().min(12).max(200) }), req.body);
  if (await db('admins').where({ email: body.email }).first()) throw new HttpError(409, 'Admin already exists');
  const id = await insertId('admins', { name: body.name, email: body.email, password_hash: await bcrypt.hash(body.password, 12), created_at: now() });
  await audit({ req, action: 'admin.created', targetType: 'admin', targetId: id, meta: { email: body.email } });
  res.status(201).json({ ok: true });
}));

r.post('/admins/:id/deactivate', ah(async (req, res) => {
  if (Number(req.params.id) === req.admin.id) throw new HttpError(400, 'You cannot deactivate yourself');
  const a = await db('admins').where({ id: req.params.id }).first();
  if (!a) throw new HttpError(404, 'Not found');
  await db('admins').where({ id: a.id }).update({ active: false, token_version: (a.token_version || 0) + 1 });
  await audit({ req, action: 'admin.deactivated', targetType: 'admin', targetId: a.id });
  res.json({ ok: true });
}));

export default r;
