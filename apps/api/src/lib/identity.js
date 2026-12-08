import multer from 'multer';
import { FACE, IDENTITY_STATUS } from '@veritas/shared';
import { db, insertId, now, parseJson } from '../db/index.js';
import { config } from '../config.js';
import { analyzeJpeg, compare, FaceError, isJpeg } from './face.js';
import { writeEncrypted } from './secure.js';
import { HttpError } from './http.js';
import { examSettings } from './access.js';

/** In-memory upload for face images (never touch disk unencrypted). */
export const faceUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 2 * 1024 * 1024, files: FACE.ENROLL_SHOTS },
  fileFilter: (_req, file, cb) => {
    if (file.mimetype !== 'image/jpeg') return cb(new HttpError(400, 'Face images must be JPEG'));
    cb(null, true);
  },
});

export async function getProfile(userId) {
  const p = await db('face_profiles').where({ user_id: userId }).first();
  if (!p) return null;
  return { ...p, descriptor: parseJson(p.descriptor), descriptors: parseJson(p.descriptors, []), photo_paths: parseJson(p.photo_paths, []) };
}

export function faceErrorToHttp(e) {
  if (e instanceof FaceError) return new HttpError(422, e.message, { code: e.code });
  return e;
}

const VERIFY_WINDOW_MS = 15 * 60 * 1000; // a successful start check is valid for 15 minutes

/** What the student needs to do before starting this exam. */
export async function identityStatus(userId, exam) {
  const settings = examSettings(exam);
  const required = Boolean(settings.requireIdentity);
  const profile = required ? await db('face_profiles').where({ user_id: userId }).first() : null;
  const checks = required
    ? await db('identity_checks').where({ user_id: userId, exam_id: exam.id, kind: 'start' }).whereNull('attempt_id').orderBy('created_at', 'desc')
    : [];
  const recentMatch = checks.find((c) => c.result === 'match' && now() - c.created_at < VERIFY_WINDOW_MS);
  const failed = checks.filter((c) => c.result !== 'match').length;
  return {
    required,
    strict: Boolean(settings.strictIdentity),
    enrolled: Boolean(profile),
    verified: Boolean(recentMatch),
    verified_check_id: recentMatch?.id || null,
    failed_tries: failed,
    tries_left: Math.max(0, FACE.MAX_VERIFY_TRIES - failed),
    can_continue_unverified: required && !settings.strictIdentity && failed >= FACE.MAX_VERIFY_TRIES,
    threshold: config.face.matchThreshold,
  };
}

/**
 * Compare a live photo with the student's enrolled face.
 * Always records the check; keeps the (encrypted) photo for start checks and for any mismatch.
 */
export async function runCheck({ user, exam, attemptId = null, kind, jpeg, liveness = null }) {
  if (!isJpeg(jpeg)) throw new HttpError(400, 'Photo must be a JPEG');
  const profile = await getProfile(user.id);
  if (!profile) throw new HttpError(409, 'You have not enrolled your face yet');

  let result;
  let cmp = null;
  let score = null;
  try {
    const a = await analyzeJpeg(jpeg);
    score = a.score;
    cmp = compare(a.descriptor, profile);
    result = cmp.match ? 'match' : 'mismatch';
  } catch (e) {
    if (!(e instanceof FaceError)) throw e;
    result = e.code === 'multiple_faces' ? 'multiple_faces' : e.code === 'no_face' ? 'no_face' : 'no_face';
  }
  const keepPhoto = !exam.results_published && (kind === 'start' || result === 'mismatch' || result === 'multiple_faces');
  const photo_path = keepPhoto ? writeEncrypted('identity', jpeg) : null;
  const id = await insertId('identity_checks', {
    user_id: user.id,
    exam_id: exam.id,
    attempt_id: attemptId,
    kind,
    result,
    distance: cmp?.distance ?? null,
    threshold: config.face.matchThreshold,
    detection_score: score,
    photo_path,
    liveness_passed: liveness == null ? null : Boolean(liveness),
    created_at: now(),
  });
  return { id, result, distance: cmp?.distance ?? null, similarity: cmp?.similarity ?? null, threshold: config.face.matchThreshold };
}

export { IDENTITY_STATUS };
