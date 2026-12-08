import jwt from 'jsonwebtoken';
import { TOTP, Secret } from 'otpauth';
import { config } from '../config.js';
import { db } from '../db/index.js';
import { HttpError } from './http.js';
import { decryptString, encryptString } from './secure.js';

/**
 * Admin sessions are fully separate from user sessions:
 *  - own table (admins), own JWT secret + audience, own cookie scoped to /api/admin
 *  - two-step login: password → TOTP (scope "mfa"), or first-time TOTP setup (scope "setup")
 *  - only a "full" token reaches admin endpoints
 */
export const ADMIN_COOKIE = 'veritas_admin';

export function adminCookieOptions(maxAgeMs) {
  return { httpOnly: true, sameSite: 'strict', secure: config.https, path: '/api/admin', maxAge: maxAgeMs };
}

export function signAdmin(admin, scope) {
  const ttl = scope === 'full' ? config.adminJwtTtl : '10m';
  return jwt.sign({ sub: admin.id, scope, tv: admin.token_version || 0 }, config.adminJwtSecret, { expiresIn: ttl, audience: 'veritas-admin' });
}

export function setAdminCookie(res, admin, scope) {
  const maxAge = scope === 'full' ? 4 * 3600 * 1000 : 10 * 60 * 1000;
  res.cookie(ADMIN_COOKIE, signAdmin(admin, scope), adminCookieOptions(maxAge));
}

export const publicAdmin = (a) => ({ id: a.id, name: a.name, email: a.email, totp_enabled: Boolean(a.totp_enabled), last_login_at: a.last_login_at });

export async function adminFromRequest(req) {
  const token = req.cookies?.[ADMIN_COOKIE];
  if (!token) return null;
  let p;
  try {
    p = jwt.verify(token, config.adminJwtSecret, { audience: 'veritas-admin' });
  } catch {
    return null;
  }
  const admin = await db('admins').where({ id: p.sub }).first();
  if (!admin || !admin.active || (admin.token_version || 0) !== (p.tv || 0)) return null;
  return { admin, scope: p.scope };
}

/** Gate for admin routes. scope: 'full' (default) or an array of acceptable scopes. */
export const requireAdmin = (scopes = ['full']) => async (req, _res, next) => {
  try {
    const s = await adminFromRequest(req);
    if (!s || !scopes.includes(s.scope)) throw new HttpError(401, 'Admin authentication required');
    req.admin = s.admin;
    req.adminScope = s.scope;
    next();
  } catch (e) {
    next(e);
  }
};

/** Defence in depth: admin mutations must come from the admin origin. */
export function requireAdminOrigin(req, _res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  const origin = req.get('Origin');
  if (origin && origin !== config.adminOrigin) return next(new HttpError(403, 'Bad origin'));
  next();
}

// ---------- TOTP ----------

export function newTotpSecret() {
  return new Secret({ size: 20 }).base32;
}

export function totpFor(admin, base32) {
  return new TOTP({ issuer: 'Veritas Admin', label: admin.email, algorithm: 'SHA1', digits: 6, period: 30, secret: Secret.fromBase32(base32) });
}

export function verifyTotp(admin, code) {
  if (!admin.totp_secret) return false;
  const totp = totpFor(admin, decryptString(admin.totp_secret));
  return totp.validate({ token: String(code).replace(/\s/g, ''), window: 1 }) !== null;
}

export const sealSecret = encryptString;
