/**
 * Encryption at rest for biometric data (face photos) and admin TOTP secrets.
 * AES-256-GCM; output = 12-byte IV | 16-byte tag | ciphertext.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config.js';

const KEY = config.face.key;

export function encrypt(buf) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', KEY, iv);
  const enc = Buffer.concat([c.update(buf), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), enc]);
}

export function decrypt(buf) {
  const iv = buf.subarray(0, 12);
  const tag = buf.subarray(12, 28);
  const d = crypto.createDecipheriv('aes-256-gcm', KEY, iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(buf.subarray(28)), d.final()]);
}

export const encryptString = (s) => encrypt(Buffer.from(s, 'utf8')).toString('base64');
export const decryptString = (s) => decrypt(Buffer.from(s, 'base64')).toString('utf8');

/** Write an encrypted file under uploadDir/<sub>/ and return its relative path. */
export function writeEncrypted(sub, buf) {
  const rel = path.join(sub, `${crypto.randomBytes(16).toString('hex')}.enc`);
  const abs = path.join(config.uploadDir, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, encrypt(buf), { mode: 0o600 });
  return rel;
}

export function readEncrypted(rel) {
  const abs = path.resolve(config.uploadDir, rel);
  if (!abs.startsWith(path.resolve(config.uploadDir) + path.sep)) throw new Error('bad path');
  return decrypt(fs.readFileSync(abs));
}

export const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
