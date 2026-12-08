import { Router } from 'express';
import bcrypt from 'bcryptjs';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { USER_STATUS } from '@veritas/shared';
import { db, insertId, now } from '../db/index.js';
import { config } from '../config.js';
import { ah, parse, HttpError } from '../lib/http.js';
import { COOKIE, cookieOptions, requireAuth, signToken, userFromToken } from '../lib/auth.js';
import { audit } from '../lib/audit.js';

const r = Router();

const limiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 50, standardHeaders: true, legacyHeaders: false });
const DUMMY_HASH = bcrypt.hashSync('timing-equaliser', 11); // compare against something even for unknown emails

const password = z.string().min(8, 'Password must be at least 8 characters').max(200)
  .refine((p) => /[a-zA-Z]/.test(p) && /\d/.test(p), 'Password must contain letters and numbers');

const registerSchema = z.object({
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().toLowerCase().email().max(190),
  password,
  role: z.enum(['teacher', 'student']),
  institution: z.string().trim().max(190).optional().default(''),
  reg_no: z.string().trim().toUpperCase().max(40).optional().default(''),
}).refine((b) => b.role !== 'student' || b.reg_no.length >= 3, { message: 'Registration number is required for students', path: ['reg_no'] });

async function sessionUser(id) {
  const u = await db('users').where({ id }).first();
  return u;
}

r.post('/register', limiter, ah(async (req, res) => {
  const body = parse(registerSchema, req.body);
  if (await db('users').where({ email: body.email }).first()) throw new HttpError(409, 'An account with this email already exists');
  if (body.reg_no && (await db('users').where({ reg_no: body.reg_no, role: 'student' }).first())) {
    throw new HttpError(409, 'This registration number is already registered');
  }
  const status = body.role === 'teacher' && config.requireTeacherApproval ? USER_STATUS.PENDING : USER_STATUS.ACTIVE;
  const id = await insertId('users', {
    name: body.name, email: body.email, password_hash: await bcrypt.hash(body.password, 11), role: body.role,
    institution: body.institution, reg_no: body.role === 'student' ? body.reg_no : null, status, created_at: now(), last_login_at: now(),
  });
  const user = await sessionUser(id);
  await audit({ req, actor: user, action: 'auth.register', targetType: 'user', targetId: id, meta: { role: body.role, status } });
  res.cookie(COOKIE, signToken(user), cookieOptions());
  res.status(201).json({ user: await userFromToken(signToken(user)) });
}));

const loginSchema = z.object({ email: z.string().trim().toLowerCase().email(), password: z.string().min(1).max(200) });

r.post('/login', limiter, ah(async (req, res) => {
  const { email, password: pw } = parse(loginSchema, req.body);
  const user = await db('users').where({ email }).first();
  const ok = await bcrypt.compare(pw, user?.password_hash || DUMMY_HASH);
  if (!user || !ok) {
    await audit({ req, actorType: 'system', action: 'auth.login_failed', meta: { email } });
    throw new HttpError(401, 'Invalid email or password');
  }
  if (user.status === USER_STATUS.SUSPENDED) throw new HttpError(403, 'This account has been suspended. Contact your administrator.');
  await db('users').where({ id: user.id }).update({ last_login_at: now() });
  await audit({ req, actor: user, action: 'auth.login', targetType: 'user', targetId: user.id });
  const token = signToken(user);
  res.cookie(COOKIE, token, cookieOptions());
  res.json({ user: await userFromToken(token) });
}));

r.post('/logout', (req, res) => {
  res.clearCookie(COOKIE, { ...cookieOptions(), maxAge: undefined });
  res.json({ ok: true });
});

r.get('/me', requireAuth, (req, res) => res.json({ user: req.user }));

r.patch('/me', requireAuth, ah(async (req, res) => {
  const body = parse(z.object({ name: z.string().trim().min(2).max(120).optional(), institution: z.string().trim().max(190).optional() }), req.body);
  await db('users').where({ id: req.user.id }).update(body);
  res.json({ user: { ...req.user, ...body } });
}));

r.post('/me/password', requireAuth, limiter, ah(async (req, res) => {
  const { current, next } = parse(z.object({ current: z.string().min(1), next: password }), req.body);
  const user = await sessionUser(req.user.id);
  if (!(await bcrypt.compare(current, user.password_hash))) throw new HttpError(400, 'Current password is incorrect');
  // bumping token_version signs out every other session
  await db('users').where({ id: user.id }).update({ password_hash: await bcrypt.hash(next, 11), token_version: (user.token_version || 0) + 1 });
  const fresh = await sessionUser(user.id);
  await audit({ req, action: 'auth.password_changed', targetType: 'user', targetId: user.id });
  res.cookie(COOKIE, signToken(fresh), cookieOptions());
  res.json({ ok: true });
}));

r.post('/me/logout-all', requireAuth, ah(async (req, res) => {
  const user = await sessionUser(req.user.id);
  await db('users').where({ id: user.id }).update({ token_version: (user.token_version || 0) + 1 });
  res.clearCookie(COOKIE, { ...cookieOptions(), maxAge: undefined });
  res.json({ ok: true });
}));

export default r;
