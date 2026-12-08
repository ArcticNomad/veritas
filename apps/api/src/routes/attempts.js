import { Router } from 'express';
import fs from 'node:fs';
import { z } from 'zod';
import { db, insertId, now, parseJson } from '../db/index.js';
import { ah, parse, HttpError } from '../lib/http.js';
import { requireAuth, requireRole } from '../lib/auth.js';
import {
  attemptForUser, examSettings, examWindow, serializeExam, serializeQuestion, studentExam,
} from '../lib/access.js';
import { emit, notify, rooms } from '../lib/realtime.js';
import {
  noteReconnect, enforceDeadline, finalizeAttempt, recomputeTotal, uploadDeadlineOf, SUBMIT_GRACE_MS,
} from '../lib/attemptLogic.js';
import { FLAG_RULES, CLIENT_FLAG_TYPES } from '../lib/flagRules.js';
import { recordFlag } from '../lib/flags.js';
import { appealWindow, assertNoOpenHelp, reviewFlags } from '../lib/comms.js';
import { identityStatus, faceUpload, runCheck, IDENTITY_STATUS } from '../lib/identity.js';
import { audit } from '../lib/audit.js';
import { absPath, relPath, removeFile, saveSnapshot, scanUpload, verifyMagic } from '../lib/uploads.js';

// ================= student: exam list / start =================

export const studentExams = Router();
studentExams.use(requireAuth, requireRole('student'));

studentExams.get('/', ah(async (req, res) => {
  const exams = await db('exams as e')
    .join('courses as c', 'c.id', 'e.course_id')
    .join('enrollments as en', 'en.course_id', 'c.id')
    .leftJoin('attempts as a', function joinA() {
      this.on('a.exam_id', '=', 'e.id').andOn('a.student_id', '=', db.raw('?', [req.user.id]));
    })
    .where('en.student_id', req.user.id)
    .whereNot('e.status', 'draft')
    .select(
      'e.*', 'c.title as course_title',
      'a.id as attempt_id', 'a.status as attempt_status', 'a.total_score', 'a.graded', 'a.submitted_at',
      db.raw('(select coalesce(sum(q.marks),0) from questions q where q.exam_id = e.id) as total_marks'),
    )
    .orderBy([{ column: 'e.start_at', order: 'asc' }, { column: 'e.created_at', order: 'desc' }]);
  const t = now();
  res.json({
    exams: exams.map((e) => {
      const base = serializeExam(e);
      const visible = Boolean(e.results_published) || Boolean(e.is_practice);
      return {
        ...base,
        window: examWindow(e, t),
        total_marks: Number(e.total_marks),
        attempt: e.attempt_id
          ? { id: e.attempt_id, status: e.attempt_status, submitted_at: e.submitted_at, total_score: visible ? e.total_score : undefined, graded: visible ? Boolean(e.graded) : undefined }
          : null,
      };
    }),
  });
}));

studentExams.get('/:id', ah(async (req, res) => {
  const exam = await studentExam(req.user.id, req.params.id);
  const attempt = await db('attempts').where({ exam_id: exam.id, student_id: req.user.id }).first();
  const qs = await db('questions').where({ exam_id: exam.id });
  const summary = qs.reduce((acc, q) => ({ ...acc, [q.type]: (acc[q.type] || 0) + 1 }), { mcq: 0, short: 0, long: 0 });
  res.json({
    exam: { ...serializeExam(exam), window: examWindow(exam), total_marks: qs.reduce((s, q) => s + Number(q.marks), 0), question_summary: summary },
    attempt: attempt ? { id: attempt.id, status: attempt.status } : null,
    server_time: now(),
  });
}));

studentExams.post('/:id/start', ah(async (req, res) => {
  const exam = await studentExam(req.user.id, req.params.id);
  const existing = await db('attempts').where({ exam_id: exam.id, student_id: req.user.id }).first();
  if (existing) {
    if (['in_progress', 'uploading'].includes(existing.status)) return res.json({ attempt_id: existing.id, resumed: true });
    throw new HttpError(409, 'You have already submitted this exam');
  }
  const w = examWindow(exam);
  if (w !== 'open') throw new HttpError(403, w === 'upcoming' ? 'This exam has not started yet' : 'This exam is no longer open');

  // ---- identity gate ----
  const { continue_unverified: continueUnverified } = parse(z.object({ continue_unverified: z.boolean().optional() }), req.body || {});
  const idStatus = await identityStatus(req.user.id, exam);
  let identity_status = IDENTITY_STATUS.NOT_REQUIRED;
  let identity_check_id = null;
  if (idStatus.required) {
    if (!idStatus.enrolled) throw new HttpError(409, 'Enroll your face before taking exams');
    if (idStatus.verified) {
      identity_status = IDENTITY_STATUS.VERIFIED;
      identity_check_id = idStatus.verified_check_id;
    } else if (continueUnverified && idStatus.can_continue_unverified) {
      identity_status = IDENTITY_STATUS.UNVERIFIED;
    } else {
      throw new HttpError(403, idStatus.strict && idStatus.tries_left === 0
        ? 'Identity could not be verified and this exam requires a match. Contact your instructor.'
        : 'Verify your identity before starting');
    }
  }

  const t = now();
  const deadline = Math.min(t + exam.duration_min * 60 * 1000, exam.end_at || Infinity);
  let id;
  try {
    id = await insertId('attempts', {
      exam_id: exam.id, student_id: req.user.id, status: 'in_progress', started_at: t, deadline_at: deadline, last_seen_at: t,
      identity_status, identity_check_id,
    });
  } catch {
    // unique(exam_id, student_id) race — another tab started it
    const again = await db('attempts').where({ exam_id: exam.id, student_id: req.user.id }).first();
    return res.json({ attempt_id: again.id, resumed: true });
  }
  // link this exam's start checks to the attempt so the teacher can review them
  await db('identity_checks').where({ user_id: req.user.id, exam_id: exam.id, kind: 'start' }).whereNull('attempt_id').update({ attempt_id: id });
  const attempt = await db('attempts').where({ id }).first();
  if (identity_status === IDENTITY_STATUS.UNVERIFIED) {
    const fails = await db('identity_checks').where({ attempt_id: id, kind: 'start' }).whereNot('result', 'match');
    const best = fails.filter((f) => f.distance != null).sort((a, b) => a.distance - b.distance)[0];
    await recordFlag({
      attempt, exam, studentName: req.user.name, type: 'identity_unverified',
      details: { tries: fails.length, bestDistance: best?.distance ?? null, threshold: idStatus.threshold },
    });
    await audit({ req, action: 'identity.bypassed', targetType: 'attempt', targetId: id, meta: { tries: fails.length } });
  }
  emit(rooms.monitor(exam.id), 'monitor:attempt', { id, status: 'in_progress', student_name: req.user.name, new: true });
  res.status(201).json({ attempt_id: id, resumed: false, identity_status });
}));

// ================= attempts (shared) =================

const r = Router();
r.use(requireAuth);

const settingsOf = (exam) => examSettings(exam);

async function loadExamFor(attempt) {
  return db('exams').where({ id: attempt.exam_id }).first();
}

r.get('/:id', ah(async (req, res) => {
  let attempt = await attemptForUser(req.user, req.params.id);
  const exam = await loadExamFor(attempt);
  if (req.user.role === 'student') attempt = { ...attempt, ...(await noteReconnect(attempt)) };
  attempt = { ...attempt, ...(await enforceDeadline(attempt, exam)) };
  const isTeacher = req.user.role === 'teacher';
  const active = ['in_progress', 'uploading'].includes(attempt.status);
  // practice exams show results (and the answer key) straight away
  const showResults = isTeacher || Boolean(exam.results_published) || (Boolean(exam.is_practice) && !active);

  const questions = await db('questions').where({ exam_id: exam.id }).orderBy('position');
  const answers = await db('answers').where({ attempt_id: attempt.id });
  const flags = await db('flags').where({ attempt_id: attempt.id }).orderBy('occurred_at');
  const appeals = await db('appeals').where({ attempt_id: attempt.id }).orderBy('created_at');
  const scans = await db('scans').where({ attempt_id: attempt.id }).orderBy('created_at');
  const checks = await db('identity_checks').where({ attempt_id: attempt.id }).orderBy('created_at');
  const enrolled = await db('face_profiles').where({ user_id: attempt.student_id }).first();
  const events = await db('attempt_events').where({ attempt_id: attempt.id }).orderBy('started_at');
  const help = await db('help_requests').where({ attempt_id: attempt.id }).orderBy('created_at');
  const announcements = await db('announcements').where({ exam_id: exam.id }).orderBy('created_at', 'desc').limit(50);

  res.json({
    attempt: {
      ...attempt,
      graded: Boolean(attempt.graded),
      total_score: showResults ? attempt.total_score : undefined,
      feedback: showResults ? attempt.feedback : undefined,
      upload_deadline_at: exam.mode === 'paper' ? uploadDeadlineOf(attempt, exam) : null,
    },
    connection_log: events.filter((e) => e.kind === 'disconnect').map((e) => ({ id: e.id, kind: e.kind, started_at: e.started_at, ended_at: e.ended_at, duration_ms: e.duration_ms })),
    camera_views: events.filter((e) => e.kind === 'camera_view').map((e) => ({ id: e.id, started_at: e.started_at, ended_at: e.ended_at, duration_ms: e.duration_ms, by: parseJson(e.details, {}).teacher_name || 'Instructor' })),
    exam: serializeExam(exam),
    questions: questions.map((q) => serializeQuestion(q, { forStudent: !isTeacher && !showResults })),
    answers: answers.map((a) => ({
      question_id: a.question_id,
      response: a.response,
      selected_option: a.selected_option,
      score: showResults ? a.score : undefined,
      feedback: showResults ? a.feedback : undefined,
    })),
    flags: flags.map((f) => ({
      ...f, details: parseJson(f.details, {}), repeated: Boolean(f.repeated), label: FLAG_RULES[f.type]?.label || f.type,
      has_snapshot: Boolean(f.snapshot_path), snapshot_path: undefined,
      can_appeal: !isTeacher && appealWindow(f, attempt, exam).ok,
    })),
    help_requests: help,
    announcements,
    appeals,
    scans: scans.map((s) => ({ id: s.id, original_name: s.original_name, mime: s.mime, size: s.size, created_at: s.created_at })),
    identity: {
      status: attempt.identity_status,
      enrolled: Boolean(enrolled),
      enrolled_photos: enrolled ? JSON.parse(enrolled.photo_paths).length : 0,
      checks: checks.map((c) => ({
        id: c.id, kind: c.kind, result: c.result, distance: c.distance, threshold: c.threshold,
        liveness_passed: c.liveness_passed == null ? null : Boolean(c.liveness_passed),
        has_photo: isTeacher && Boolean(c.photo_path), created_at: c.created_at,
      })),
      periodic: settingsOf(exam).periodicIdentityChecks ? settingsOf(exam).identityCheckMinutes : 0,
    },
    server_time: now(),
    active,
  });
}));

async function activeStudentAttempt(req, { allowUploading = false } = {}) {
  if (req.user.role !== 'student') throw new HttpError(403, 'Students only');
  let attempt = await attemptForUser(req.user, req.params.id);
  const exam = await loadExamFor(attempt);
  attempt = { ...attempt, ...(await noteReconnect(attempt)) };
  attempt = { ...attempt, ...(await enforceDeadline(attempt, exam)) };
  const ok = attempt.status === 'in_progress' || (allowUploading && attempt.status === 'uploading');
  if (!ok) throw new HttpError(409, attempt.status === 'uploading' ? 'Writing time is over — upload your scans' : 'This attempt is closed');
  return { attempt, exam };
}

// ---- autosave answers ----
const answerSchema = z.object({
  question_id: z.number().int(),
  response: z.string().max(50000).nullable().optional(),
  selected_option: z.number().int().min(0).max(9).nullable().optional(),
});

r.put('/:id/answers', ah(async (req, res) => {
  const { attempt, exam } = await activeStudentAttempt(req);
  if (now() > attempt.deadline_at + SUBMIT_GRACE_MS) throw new HttpError(409, 'Time is up');
  const { answers } = parse(z.object({ answers: z.array(answerSchema).min(1).max(300) }), req.body);
  const qids = new Set(await db('questions').where({ exam_id: exam.id }).pluck('id'));
  const t = now();
  for (const a of answers) {
    if (!qids.has(a.question_id)) throw new HttpError(400, 'Unknown question');
    const row = { response: a.response ?? null, selected_option: a.selected_option ?? null, updated_at: t, score: null };
    const updated = await db('answers').where({ attempt_id: attempt.id, question_id: a.question_id }).update(row);
    if (!updated) await db('answers').insert({ attempt_id: attempt.id, question_id: a.question_id, ...row });
  }
  await db('attempts').where({ id: attempt.id }).update({ last_seen_at: t });
  emit(rooms.monitor(exam.id), 'monitor:progress', { id: attempt.id, answered: await db('answers').where({ attempt_id: attempt.id }).where((q) => q.whereNotNull('response').orWhereNotNull('selected_option')).count({ n: '*' }).first().then((x) => Number(x.n)) });
  res.json({ ok: true, saved_at: t });
}));

// ---- paper: finish writing → upload phase ----
r.post('/:id/finish-writing', ah(async (req, res) => {
  const { attempt, exam } = await activeStudentAttempt(req);
  if (exam.mode !== 'paper') throw new HttpError(400, 'Only paper exams have an upload phase');
  const t = Math.min(now(), attempt.deadline_at);
  await db('attempts').where({ id: attempt.id }).update({ status: 'uploading', writing_ended_at: t });
  emit(rooms.monitor(exam.id), 'monitor:attempt', { id: attempt.id, status: 'uploading' });
  res.json({ ok: true, upload_deadline_at: t + exam.upload_grace_min * 60 * 1000 });
}));

// ---- paper: scans ----
r.post('/:id/scans', scanUpload.array('files', 20), ah(async (req, res) => {
  let ctx;
  try {
    ctx = await activeStudentAttempt(req, { allowUploading: true });
  } catch (e) {
    for (const f of req.files || []) fs.rmSync(f.path, { force: true });
    throw e;
  }
  const { attempt, exam } = ctx;
  if (exam.mode !== 'paper') throw new HttpError(400, 'Scans are only for paper exams');
  if (!req.files?.length) throw new HttpError(400, 'Attach at least one file');
  const existing = Number((await db('scans').where({ attempt_id: attempt.id }).count({ n: '*' }).first()).n);
  if (existing + req.files.length > 30) {
    for (const f of req.files) fs.rmSync(f.path, { force: true });
    throw new HttpError(400, 'Maximum 30 scan files per attempt');
  }
  for (const f of req.files) verifyMagic(f);
  const t = now();
  for (const f of req.files) {
    await db('scans').insert({ attempt_id: attempt.id, path: relPath(f.path), original_name: f.originalname.slice(0, 190), mime: f.mimetype, size: f.size, created_at: t });
  }
  emit(rooms.monitor(exam.id), 'monitor:attempt', { id: attempt.id, status: attempt.status, scans: existing + req.files.length });
  const scans = await db('scans').where({ attempt_id: attempt.id }).orderBy('created_at');
  res.json({ scans: scans.map((s) => ({ id: s.id, original_name: s.original_name, mime: s.mime, size: s.size, created_at: s.created_at })) });
}));

r.delete('/:id/scans/:scanId', ah(async (req, res) => {
  const { attempt } = await activeStudentAttempt(req, { allowUploading: true });
  const scan = await db('scans').where({ id: req.params.scanId, attempt_id: attempt.id }).first();
  if (!scan) throw new HttpError(404, 'Scan not found');
  removeFile(scan.path);
  await db('scans').where({ id: scan.id }).del();
  res.json({ ok: true });
}));

r.get('/:id/scans/:scanId/file', ah(async (req, res) => {
  const attempt = await attemptForUser(req.user, req.params.id);
  const scan = await db('scans').where({ id: req.params.scanId, attempt_id: attempt.id }).first();
  if (!scan) throw new HttpError(404, 'Scan not found');
  res.setHeader('Content-Type', scan.mime);
  res.setHeader('Content-Disposition', `inline; filename="scan-${scan.id}"`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.sendFile(absPath(scan.path));
}));

r.get('/:id/flags/:flagId/snapshot', ah(async (req, res) => {
  const attempt = await attemptForUser(req.user, req.params.id);
  const flag = await db('flags').where({ id: req.params.flagId, attempt_id: attempt.id }).first();
  if (!flag?.snapshot_path) throw new HttpError(404, 'No snapshot');
  res.setHeader('Content-Type', 'image/jpeg');
  res.sendFile(absPath(flag.snapshot_path));
}));

// ---- submit ----
r.post('/:id/submit', ah(async (req, res) => {
  const { attempt, exam } = await activeStudentAttempt(req, { allowUploading: true });
  if (exam.mode === 'paper') {
    const n = Number((await db('scans').where({ attempt_id: attempt.id }).count({ n: '*' }).first()).n);
    if (n === 0) throw new HttpError(400, 'Upload a scan of your answer sheets before submitting');
  }
  const fresh = await finalizeAttempt(attempt, 'submitted', 'Submitted by student');
  const course = await db('courses').where({ id: exam.course_id }).first();
  await notify(course.teacher_id, {
    type: 'submission', title: `${req.user.name} submitted ${exam.title}`, link: `/teacher/attempts/${attempt.id}`,
  });
  res.json({ attempt: { id: fresh.id, status: fresh.status, submitted_at: fresh.submitted_at } });
}));

// ---- proctoring flags (client-detected) ----
const flagSchema = z.object({
  type: z.enum(CLIENT_FLAG_TYPES),
  confidence: z.number().min(0).max(1).optional(),
  details: z.record(z.string(), z.any()).optional().default({}),
  snapshot: z.string().max(400000).optional(),
  occurred_at: z.number().int().optional(),
});

r.post('/:id/flags', ah(async (req, res) => {
  const { attempt, exam } = await activeStudentAttempt(req, { allowUploading: true });
  const body = parse(flagSchema, req.body);
  const recent = Number((await db('flags').where({ attempt_id: attempt.id }).andWhere('occurred_at', '>', now() - 60000).count({ n: '*' }).first()).n);
  if (recent >= 40) throw new HttpError(429, 'Too many flags in a short time');
  const settings = examSettings(exam);
  const details = Object.fromEntries(Object.entries(body.details).slice(0, 20));
  const snapshotPath = settings.evidenceSnapshots && body.snapshot && !exam.results_published ? saveSnapshot(body.snapshot) : null;
  const out = await recordFlag({
    attempt, exam, studentName: req.user.name, type: body.type, details, confidence: body.confidence ?? null, snapshotPath, occurredAt: body.occurred_at,
  });
  res.status(201).json(out);
}));

// ---- periodic in-exam identity re-check ----
r.post('/:id/identity-check', faceUpload.single('photo'), ah(async (req, res) => {
  const { attempt, exam } = await activeStudentAttempt(req);
  const settings = examSettings(exam);
  if (!settings.periodicIdentityChecks) throw new HttpError(400, 'Periodic checks are not enabled for this exam');
  const last = await db('identity_checks').where({ attempt_id: attempt.id, kind: 'periodic' }).orderBy('created_at', 'desc').first();
  if (last && now() - last.created_at < 60000) throw new HttpError(429, 'Too soon');
  if (!req.file) throw new HttpError(400, 'Attach a photo');
  const out = await runCheck({ user: req.user, exam, attemptId: attempt.id, kind: 'periodic', jpeg: req.file.buffer });
  let flag = null;
  if (out.result === 'mismatch') {
    ({ flag } = await recordFlag({
      attempt, exam, studentName: req.user.name, type: 'identity_mismatch',
      details: { distance: out.distance, threshold: out.threshold, checkId: out.id }, confidence: 0.9, snapshotPath: null,
    }));
    await audit({ req, action: 'identity.mismatch', targetType: 'attempt', targetId: attempt.id, meta: { distance: out.distance } });
  }
  // Only the result goes back — never the distance threshold internals beyond what the flag explains.
  res.json({ result: out.result, flag });
}));

// ---- flag notes: explain a flag during the exam instead of a live appeal ----
r.post('/:id/flags/:flagId/note', requireRole('student'), ah(async (req, res) => {
  const attempt = await attemptForUser(req.user, req.params.id);
  const exam = await loadExamFor(attempt);
  if (exam.results_published) throw new HttpError(409, 'Results are out — open an appeal instead');
  const flag = await db('flags').where({ id: req.params.flagId, attempt_id: attempt.id }).first();
  if (!flag) throw new HttpError(404, 'Flag not found');
  const { note } = parse(z.object({ note: z.string().trim().min(3).max(1000) }), req.body);
  const t = now();
  await db('flags').where({ id: flag.id }).update({ student_note: note, note_at: t });
  // quiet: no notification — it shows in the review queue and on the attempt
  emit(rooms.monitor(exam.id), 'monitor:note', { attempt_id: attempt.id, flag_id: flag.id });
  res.json({ flag: { id: flag.id, student_note: note, note_at: t } });
}));

// ---- help requests: the single way to reach the teacher during an exam ----
const helpSchema = z.object({
  category: z.enum(['technical', 'question', 'other']),
  message: z.string().trim().min(3).max(1000),
});

r.post('/:id/help', ah(async (req, res) => {
  const { attempt, exam } = await activeStudentAttempt(req, { allowUploading: true });
  const body = parse(helpSchema, req.body);
  await assertNoOpenHelp(attempt.id);
  const row = { attempt_id: attempt.id, exam_id: exam.id, student_id: req.user.id, ...body, status: 'open', created_at: now() };
  const id = await insertId('help_requests', row);
  const help = { id, ...row, student_name: req.user.name, reg_no: req.user.reg_no };
  emit(rooms.monitor(exam.id), 'monitor:help', help);
  res.status(201).json({ help });
}));

r.post('/:id/help/:hid/cancel', requireRole('student'), ah(async (req, res) => {
  const attempt = await attemptForUser(req.user, req.params.id);
  const n = await db('help_requests').where({ id: req.params.hid, attempt_id: attempt.id, status: 'open' }).update({ status: 'closed', answered_at: now() });
  if (!n) throw new HttpError(404, 'No open request');
  emit(rooms.monitor(attempt.exam_id), 'monitor:help', { id: Number(req.params.hid), attempt_id: attempt.id, status: 'closed' });
  res.json({ ok: true });
}));

// ---- teacher: review a single flag ----
r.put('/:id/flags/:flagId', requireRole('teacher'), ah(async (req, res) => {
  const attempt = await attemptForUser(req.user, req.params.id);
  const { status, note } = parse(z.object({ status: z.enum(['dismissed', 'upheld', 'open']), note: z.string().trim().max(1000).optional().default('') }), req.body);
  const out = await reviewFlags({ examId: attempt.exam_id, flagIds: [Number(req.params.flagId)], status, note, teacherId: req.user.id });
  if (out.skipped) throw new HttpError(409, 'This flag has an open appeal — resolve the appeal instead');
  if (!out.updated) throw new HttpError(404, 'Flag not found');
  res.json({ ok: true });
}));

// ================= teacher actions =================

r.post('/:id/warn', requireRole('teacher'), ah(async (req, res) => {
  const attempt = await attemptForUser(req.user, req.params.id);
  const { message } = parse(z.object({ message: z.string().trim().min(1).max(500) }), req.body);
  emit(rooms.attempt(attempt.id), 'proctor:warning', { message, from: req.user.name, at: now() });
  res.json({ ok: true });
}));

r.post('/:id/terminate', requireRole('teacher'), ah(async (req, res) => {
  const attempt = await attemptForUser(req.user, req.params.id);
  if (!['in_progress', 'uploading'].includes(attempt.status)) throw new HttpError(409, 'Attempt already closed');
  const { reason } = parse(z.object({ reason: z.string().trim().min(3).max(500) }), req.body);
  await finalizeAttempt(attempt, 'terminated', `Ended by instructor: ${reason}`);
  await audit({ req, action: 'attempt.terminated', targetType: 'attempt', targetId: attempt.id, meta: { reason } });
  await notify(attempt.student_id, { type: 'terminated', title: `Your attempt at ${attempt.exam_title} was ended`, body: reason, link: `/student/attempts/${attempt.id}` });
  res.json({ ok: true });
}));

r.post('/:id/extend', requireRole('teacher'), ah(async (req, res) => {
  const attempt = await attemptForUser(req.user, req.params.id);
  if (attempt.status !== 'in_progress') throw new HttpError(409, 'Only in-progress attempts can be extended');
  const { minutes } = parse(z.object({ minutes: z.number().int().min(1).max(240) }), req.body);
  const deadline_at = attempt.deadline_at + minutes * 60000;
  await db('attempts').where({ id: attempt.id }).update({ deadline_at });
  emit(rooms.attempt(attempt.id), 'attempt:extended', { deadline_at, minutes });
  await audit({ req, action: 'attempt.extended', targetType: 'attempt', targetId: attempt.id, meta: { minutes } });
  res.json({ ok: true, deadline_at });
}));

const gradeSchema = z.object({
  scores: z.array(z.object({
    question_id: z.number().int(),
    score: z.number().min(0).nullable(),
    feedback: z.string().max(5000).optional().default(''),
  })).max(300).optional().default([]),
  total_score: z.number().min(0).nullable().optional(), // paper exams without a question list
  feedback: z.string().max(10000).optional().default(''),
});

r.put('/:id/grade', requireRole('teacher'), ah(async (req, res) => {
  const attempt = await attemptForUser(req.user, req.params.id);
  if (['in_progress', 'uploading'].includes(attempt.status)) throw new HttpError(409, 'Wait until the attempt is submitted');
  const body = parse(gradeSchema, req.body);
  const questions = await db('questions').where({ exam_id: attempt.exam_id });
  const qmap = new Map(questions.map((q) => [q.id, q]));
  const t = now();
  for (const s of body.scores) {
    const q = qmap.get(s.question_id);
    if (!q) throw new HttpError(400, 'Unknown question');
    if (s.score != null && s.score > Number(q.marks)) throw new HttpError(400, `Score for Q${q.position} exceeds ${q.marks} marks`);
    const row = { score: s.score, feedback: s.feedback, updated_at: t };
    const u = await db('answers').where({ attempt_id: attempt.id, question_id: q.id }).update(row);
    if (!u) await db('answers').insert({ attempt_id: attempt.id, question_id: q.id, response: null, selected_option: null, ...row });
  }
  await db('attempts').where({ id: attempt.id }).update({ feedback: body.feedback });
  let fresh;
  if (questions.length === 0) {
    await db('attempts').where({ id: attempt.id }).update({ total_score: body.total_score ?? null, graded: body.total_score != null });
    fresh = await db('attempts').where({ id: attempt.id }).first();
  } else {
    fresh = await recomputeTotal(attempt.id);
  }
  res.json({ attempt: { id: fresh.id, total_score: fresh.total_score, graded: Boolean(fresh.graded), feedback: fresh.feedback } });
}));

export default r;
