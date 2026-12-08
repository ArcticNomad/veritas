import jwt from 'jsonwebtoken';
import { USER_STATUS } from '@veritas/shared';
import { config } from '../config.js';
import { db } from '../db/index.js';
import { HttpError } from './http.js';

export const COOKIE = 'veritas_session';

export function signToken(user) {
  return jwt.sign({ sub: user.id, role: user.role, tv: user.token_version || 0 }, config.jwtSecret, { expiresIn: config.jwtTtl, audience: 'veritas-app' });
}

/** Host-only cookie on the API origin; SameSite=Lax works across subdomains of the same site. */
export function cookieOptions() {
  return { httpOnly: true, sameSite: 'lax', secure: config.https, path: '/', maxAge: 12 * 60 * 60 * 1000 };
}

export function verifyToken(token) {
  try {
    return jwt.verify(token, config.jwtSecret, { audience: 'veritas-app' });
  } catch {
    return null;
  }
}

export function publicUser(u, extra = {}) {
  return {
    id: u.id, name: u.name, email: u.email, role: u.role, institution: u.institution,
    status: u.status, reg_no: u.reg_no, ...extra,
  };
}

export async function loadUser(id) {
  const user = await db('users as u')
    .leftJoin('face_profiles as f', 'f.user_id', 'u.id')
    .where('u.id', id)
    .select('u.*', 'f.created_at as face_enrolled_at')
    .first();
  return user;
}

export async function userFromToken(token) {
  const payload = token && verifyToken(token);
  if (!payload) return null;
  const user = await loadUser(payload.sub);
  if (!user || user.status === USER_STATUS.SUSPENDED) return null;
  if ((user.token_version || 0) !== (payload.tv || 0)) return null; // revoked
  return publicUser(user, { face_enrolled: Boolean(user.face_enrolled_at), face_enrolled_at: user.face_enrolled_at });
}

export async function requireAuth(req, _res, next) {
  try {
    const user = await userFromToken(req.cookies?.[COOKIE]);
    if (!user) throw new HttpError(401, 'Not authenticated');
    req.user = user;
    next();
  } catch (e) {
    next(e);
  }
}

/** Role gate. Pending teachers may sign in but cannot use teacher features until approved. */
export const requireRole = (role) => (req, _res, next) => {
  if (req.user?.role !== role) return next(new HttpError(403, `Only ${role}s can do that`));
  if (req.user.status !== USER_STATUS.ACTIVE) return next(new HttpError(403, 'Your account is awaiting approval by an administrator'));
  next();
};
