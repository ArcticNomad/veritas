import 'dotenv/config';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const env = process.env;
const isProd = env.NODE_ENV === 'production';
const list = (v) => (v || '').split(',').map((s) => s.trim()).filter(Boolean);

function required(name) {
  if (isProd && !env[name]) throw new Error(`${name} must be set in production`);
  return env[name];
}

const jwtSecret = required('JWT_SECRET') || 'dev-only-insecure-secret-change-me';

// 32-byte key for encrypting face photos at rest (hex or base64). Dev falls back to a key derived from JWT_SECRET.
function faceKey() {
  const raw = required('FACE_ENC_KEY');
  if (!raw) return crypto.createHash('sha256').update(`face:${jwtSecret}`).digest();
  const buf = /^[0-9a-f]{64}$/i.test(raw) ? Buffer.from(raw, 'hex') : Buffer.from(raw, 'base64');
  if (buf.length !== 32) throw new Error('FACE_ENC_KEY must be 32 bytes (64 hex chars or base64)');
  return buf;
}

export const config = {
  isProd,
  port: Number(env.PORT || 4000),

  // Public origins of the two front-ends. Used for CORS, cookies and framing rules.
  webOrigin: env.WEB_ORIGIN || 'http://localhost:5173',
  adminOrigin: env.ADMIN_ORIGIN || 'http://localhost:5174',
  extraOrigins: list(env.EXTRA_ORIGINS),

  // Secure cookies + HSTS-style behaviour. Defaults on in production; HTTPS=false for plain-http demos.
  https: env.HTTPS ? env.HTTPS === 'true' : isProd,

  jwtSecret,
  jwtTtl: env.JWT_TTL || '12h',
  adminJwtSecret: required('ADMIN_JWT_SECRET') || `${jwtSecret}:admin`,
  adminJwtTtl: env.ADMIN_JWT_TTL || '4h',

  databaseUrl: env.DATABASE_URL || '',
  sqliteFile: env.SQLITE_FILE || path.resolve(__dirname, '../data/veritas.sqlite'),
  redisUrl: env.REDIS_URL || '',
  uploadDir: env.UPLOAD_DIR || path.resolve(__dirname, '../data/uploads'),

  requireTeacherApproval: (env.REQUIRE_TEACHER_APPROVAL ?? 'true') === 'true',

  face: {
    key: faceKey(),
    matchThreshold: Number(env.FACE_MATCH_THRESHOLD || 0.5), // euclidean distance; lower = stricter
    maxConcurrent: Number(env.FACE_MAX_CONCURRENT || 2),
  },

  heartbeatTimeoutSec: Number(env.HEARTBEAT_TIMEOUT_SEC || 60),

  // WebRTC relay (TURN) for voice calls and camera check-ins on networks that block peer-to-peer.
  // coturn with `use-auth-secret`: credentials are minted per user and expire (no static passwords).
  rtc: {
    stunUrls: list(env.STUN_URLS || 'stun:stun.l.google.com:19302,stun:stun1.l.google.com:19302'),
    turnUrls: list(env.TURN_URLS),
    turnSecret: env.TURN_SECRET || '',
    turnTtlSec: Number(env.TURN_TTL_SEC || 3600),
  },
  cameraViewSec: Number(env.CAMERA_VIEW_SEC || 120),
  maxPdfMb: 15,
  maxScanMb: 12,
};

export const allowedOrigins = () => [config.webOrigin, config.adminOrigin, ...config.extraOrigins];
