import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { FACE } from '@veritas/shared';
import { db, insertId, now } from '../db/index.js';
import { ah, parse, HttpError } from '../lib/http.js';
import { requireAuth, requireRole } from '../lib/auth.js';
import { studentExam } from '../lib/access.js';
import { analyzeJpeg, distance, FACE_MODEL, isJpeg, meanDescriptor } from '../lib/face.js';
import { readEncrypted, writeEncrypted } from '../lib/secure.js';
import { teacherMaySeeEnrollment } from '../lib/privacy.js';
import { faceErrorToHttp, faceUpload, getProfile, identityStatus, runCheck } from '../lib/identity.js';
import { audit } from '../lib/audit.js';
import { removeFile } from '../lib/uploads.js';

const faceLimiter = rateLimit({ windowMs: 10 * 60 * 1000, limit: 30, standardHeaders: true, legacyHeaders: false, keyGenerator: (req) => `u${req.user?.id}` });

const sendJpeg = (res, buf) => {
  res.setHeader('Content-Type', 'image/jpeg');
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.send(buf);
};

// ================= /api/me/face — the student's own enrollment =================

export const myFace = Router();
myFace.use(requireAuth);

myFace.get('/', ah(async (req, res) => {
  const p = await getProfile(req.user.id);
  const reqRow = await db('face_reenroll_requests').where({ user_id: req.user.id }).orderBy('created_at', 'desc').first();
  res.json({
    enrolled: Boolean(p),
    enrolled_at: p?.created_at || null,
    photos: p ? p.photo_paths.length : 0,
    quality: p?.quality ?? null,
    reenroll_request: reqRow ? { id: reqRow.id, status: reqRow.status, created_at: reqRow.created_at, decision_note: reqRow.decision_note } : null,
    can_enroll: !p || reqRow?.status === 'approved',
  });
}));

/**
 * Enroll: 3 JPEG shots captured live (front + slight turns) after a client-side liveness challenge.
 * Server checks each shot has exactly one clear face and that all shots are the same person.
 */
myFace.post('/enroll', faceLimiter, faceUpload.array('shots', FACE.ENROLL_SHOTS), ah(async (req, res) => {
  if (req.user.role !== 'student') throw new HttpError(403, 'Only students enroll a face');
  const existing = await getProfile(req.user.id);
  const approved = await db('face_reenroll_requests').where({ user_id: req.user.id, status: 'approved' }).orderBy('created_at', 'desc').first();
  if (existing && !approved) throw new HttpError(409, 'Your face is already enrolled. Request re-enrollment if you need to change it.');
  const files = req.files || [];
  if (files.length !== FACE.ENROLL_SHOTS) throw new HttpError(400, `Send exactly ${FACE.ENROLL_SHOTS} photos`);
  if (!files.every((f) => isJpeg(f.buffer))) throw new HttpError(400, 'Photos must be JPEG');

  const analyses = [];
  for (const [i, f] of files.entries()) {
    try {
      analyses.push(await analyzeJpeg(f.buffer));
    } catch (e) {
      const err = faceErrorToHttp(e);
      err.message = `Photo ${i + 1}: ${err.message}`;
      throw err;
    }
  }
  // consistency: every pair of shots must be the same person
  for (let i = 0; i < analyses.length; i++) {
    for (let j = i + 1; j < analyses.length; j++) {
      if (distance(analyses[i].descriptor, analyses[j].descriptor) > 0.45) {
        throw new HttpError(422, 'The photos don’t look like the same person. Retake them with only you in view.');
      }
    }
  }
  // duplicate-identity guard: the same face shouldn't belong to two accounts
  const others = await db('face_profiles').whereNot({ user_id: req.user.id }).select('user_id', 'descriptor');
  const mean = meanDescriptor(analyses.map((a) => a.descriptor));
  const clash = others.find((o) => distance(mean, JSON.parse(o.descriptor)) < 0.35);
  if (clash) {
    await audit({ req, action: 'face.enrolled', targetType: 'user', targetId: req.user.id, meta: { blocked: true, duplicateOf: clash.user_id } });
    throw new HttpError(409, 'This face is already registered to another account. Contact your administrator.');
  }

  const photo_paths = files.map((f) => writeEncrypted('faces', f.buffer));
  const row = {
    user_id: req.user.id,
    descriptor: JSON.stringify(mean),
    descriptors: JSON.stringify(analyses.map((a) => a.descriptor)),
    photo_paths: JSON.stringify(photo_paths),
    quality: analyses.reduce((s, a) => s + a.score, 0) / analyses.length,
    model: FACE_MODEL,
    created_at: now(),
  };
  if (existing) {
    existing.photo_paths.forEach(removeFile);
    await db('face_profiles').where({ user_id: req.user.id }).update(row);
    await db('face_reenroll_requests').where({ id: approved.id }).update({ status: 'used' });
  } else {
    await insertId('face_profiles', row);
  }
  await audit({ req, action: 'face.enrolled', targetType: 'user', targetId: req.user.id, meta: { reenroll: Boolean(existing), quality: row.quality } });
  res.status(201).json({ enrolled: true, quality: row.quality });
}));

myFace.get('/photo/:i', ah(async (req, res) => {
  const p = await getProfile(req.user.id);
  const rel = p?.photo_paths[Number(req.params.i)];
  if (!rel) throw new HttpError(404, 'No photo');
  sendJpeg(res, readEncrypted(rel));
}));

myFace.post('/reenroll-request', ah(async (req, res) => {
  const { reason } = parse(z.object({ reason: z.string().trim().min(5).max(1000) }), req.body);
  if (!(await getProfile(req.user.id))) throw new HttpError(400, 'You have not enrolled yet');
  const pending = await db('face_reenroll_requests').where({ user_id: req.user.id, status: 'pending' }).first();
  if (pending) throw new HttpError(409, 'You already have a pending request');
  const id = await insertId('face_reenroll_requests', { user_id: req.user.id, reason, status: 'pending', created_at: now() });
  await audit({ req, action: 'face.reenroll_requested', targetType: 'user', targetId: req.user.id, meta: { requestId: id } });
  res.status(201).json({ ok: true });
}));

// ================= exam-start verification =================

export const examIdentity = Router();
examIdentity.use(requireAuth, requireRole('student'));

examIdentity.get('/:id/identity', ah(async (req, res) => {
  const exam = await studentExam(req.user.id, req.params.id);
  res.json(await identityStatus(req.user.id, exam));
}));

examIdentity.post('/:id/verify-identity', faceLimiter, faceUpload.single('photo'), ah(async (req, res) => {
  const exam = await studentExam(req.user.id, req.params.id);
  const status = await identityStatus(req.user.id, exam);
  if (!status.required) return res.json({ ...status, result: 'not_required' });
  if (!status.enrolled) throw new HttpError(409, 'Enroll your face before taking exams');
  if (status.verified) return res.json({ ...status, result: 'match' });
  if (status.tries_left <= 0) throw new HttpError(429, 'No verification attempts left for this exam');
  if (!req.file) throw new HttpError(400, 'Attach a photo');
  const liveness = req.body?.liveness === 'true';
  const out = await runCheck({ user: req.user, exam, kind: 'start', jpeg: req.file.buffer, liveness });
  await audit({ req, action: out.result === 'match' ? 'identity.verified' : 'identity.failed', targetType: 'exam', targetId: exam.id, meta: { distance: out.distance, result: out.result, liveness } });
  res.json({ ...(await identityStatus(req.user.id, exam)), result: out.result, distance: out.distance, similarity: out.similarity });
}));

// ================= photo access for reviewers =================

export const facePhotos = Router();
facePhotos.use(requireAuth, requireRole('teacher'));

facePhotos.get('/students/:id/face/:i', ah(async (req, res) => {
  // only while one of this teacher's exams with the student is still unreleased
  if (!(await teacherMaySeeEnrollment(req.user.id, Number(req.params.id)))) throw new HttpError(404, 'Not found');
  const p = await getProfile(Number(req.params.id));
  const rel = p?.photo_paths[Number(req.params.i)];
  if (!rel) throw new HttpError(404, 'No photo');
  sendJpeg(res, readEncrypted(rel));
}));

facePhotos.get('/identity-checks/:id/photo', ah(async (req, res) => {
  const c = await db('identity_checks as ic').join('exams as e', 'e.id', 'ic.exam_id').join('courses as co', 'co.id', 'e.course_id')
    .where('ic.id', req.params.id).andWhere('co.teacher_id', req.user.id).select('ic.*').first();
  if (!c?.photo_path) throw new HttpError(404, 'No photo');
  sendJpeg(res, readEncrypted(c.photo_path));
}));
