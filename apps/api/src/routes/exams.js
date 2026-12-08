import { Router } from 'express';
import fs from 'node:fs';
import { z } from 'zod';
import { db, insertId, now } from '../db/index.js';
import { ah, parse, HttpError } from '../lib/http.js';
import { requireAuth, requireRole } from '../lib/auth.js';
import { DEFAULT_SETTINGS, examSettings, ownCourse, ownExam, serializeExam, serializeQuestion } from '../lib/access.js';
import {
  pdfUpload, imageUpload, sheetUpload, verifyMagic, relPath, absPath, removeFile, copyUpload,
} from '../lib/uploads.js';
import { analyzePdf } from '../lib/questionDetect.js';
import { emit, notify, rt, rooms } from '../lib/realtime.js';
import { attemptSummaries } from '../lib/stats.js';
import { audit } from '../lib/audit.js';
import { recomputeTotal } from '../lib/attemptLogic.js';
import { reviewQueue } from '../lib/review.js';
import { purgeExamMedia } from '../lib/privacy.js';
import { flagClusters, reviewFlags } from '../lib/comms.js';
import { parseCsv, readXlsx, writeCsv, writeXlsx } from '../lib/sheets.js';
import { parseJson } from '../db/index.js';
import { FLAGS } from '@veritas/shared';

const r = Router();
r.use(requireAuth, requireRole('teacher'));

const settingsSchema = z.object({
  requireFullscreen: z.boolean(),
  detectTabSwitch: z.boolean(),
  detectMultipleFaces: z.boolean(),
  detectNoFace: z.boolean(),
  detectGaze: z.boolean(),
  detectPosture: z.boolean(),
  blockCopyPaste: z.boolean(),
  evidenceSnapshots: z.boolean(),
  gazeSensitivity: z.enum(['low', 'medium', 'high']),
  repeatThreshold: z.number().int().min(2).max(20),
  autoTerminateHighFlags: z.number().int().min(0).max(50),
  requireIdentity: z.boolean(),
  strictIdentity: z.boolean(),
  periodicIdentityChecks: z.boolean(),
  identityCheckMinutes: z.number().int().min(2).max(60),
  allowCameraView: z.boolean(),
}).partial();

const examSchema = z.object({
  course_id: z.coerce.number().int(),
  title: z.string().trim().min(2).max(190),
  instructions: z.string().max(5000).optional().default(''),
  mode: z.enum(['online', 'paper']),
  detection_mode: z.enum(['auto', 'manual']).default('manual'),
  start_at: z.number().int().nullable().optional(),
  end_at: z.number().int().nullable().optional(),
  duration_min: z.number().int().min(5).max(600),
  upload_grace_min: z.number().int().min(2).max(60).default(10),
  is_practice: z.boolean().optional().default(false),
  settings: settingsSchema.optional().default({}),
});

function checkWindow(b) {
  if (b.start_at && b.end_at && b.end_at <= b.start_at) throw new HttpError(400, 'End time must be after start time');
}

r.get('/', ah(async (req, res) => {
  const q = db('exams as e')
    .join('courses as c', 'c.id', 'e.course_id')
    .where('c.teacher_id', req.user.id)
    .select(
      'e.*', 'c.title as course_title',
      db.raw('(select count(*) from questions q where q.exam_id = e.id) as question_count'),
      db.raw('(select count(*) from attempts a where a.exam_id = e.id) as attempt_count'),
      db.raw(`(select count(*) from attempts a where a.exam_id = e.id and a.status in ('in_progress','uploading')) as live_count`),
      db.raw(`(select count(*) from appeals ap join attempts a on a.id = ap.attempt_id where a.exam_id = e.id and ap.status = 'open') as open_appeals`),
      db.raw(`(select count(*) from help_requests h where h.exam_id = e.id and h.status = 'open') as open_help`),
      db.raw(`(select count(*) from attempts a where a.exam_id = e.id and a.status in ('submitted','terminated')) as finished_count`),
      db.raw(`(select count(*) from attempts a where a.exam_id = e.id and a.status in ('submitted','terminated') and a.graded = ?) as graded_count`, [true]),
    )
    .orderBy('e.created_at', 'desc');
  if (req.query.courseId) q.andWhere('e.course_id', req.query.courseId);
  const exams = await q;
  res.json({
    exams: exams.map((e) => ({
      ...serializeExam(e),
      question_count: Number(e.question_count),
      attempt_count: Number(e.attempt_count),
      live_count: Number(e.live_count),
      open_appeals: Number(e.open_appeals),
      open_help: Number(e.open_help),
      finished_count: Number(e.finished_count),
      graded_count: Number(e.graded_count),
    })),
  });
}));

r.post('/', ah(async (req, res) => {
  const body = parse(examSchema, req.body);
  checkWindow(body);
  await ownCourse(req.user.id, body.course_id);
  const settings = { ...DEFAULT_SETTINGS, ...body.settings };
  const id = await insertId('exams', { ...body, settings: JSON.stringify(settings), status: 'draft', created_at: now() });
  res.status(201).json({ exam: serializeExam(await db('exams').where({ id }).first()) });
}));

// ---------- review queue (across the teacher's exams) ----------

r.get('/review-queue', ah(async (req, res) => {
  const examId = req.query.examId ? Number(req.query.examId) : null;
  if (examId) await ownExam(req.user.id, examId);
  const items = await reviewQueue(req.user.id, { examId, includeAll: req.query.all === '1' });
  res.json({ items: items.slice(0, 300), total: items.length });
}));

// ---------- images embedded in questions ----------

r.post('/images', imageUpload.single('image'), ah(async (req, res) => {
  if (!req.file) throw new HttpError(400, 'Attach an image');
  verifyMagic(req.file);
  res.status(201).json({ ref: `veritas-img:${req.file.filename}` });
}));

r.get('/:id', ah(async (req, res) => {
  const exam = await ownExam(req.user.id, req.params.id);
  const questions = await db('questions').where({ exam_id: exam.id }).orderBy('position');
  const attemptCount = Number((await db('attempts').where({ exam_id: exam.id }).count({ n: '*' }).first()).n);
  res.json({ exam: serializeExam(exam), questions: questions.map((q) => serializeQuestion(q)), attempt_count: attemptCount });
}));

r.put('/:id', ah(async (req, res) => {
  const exam = await ownExam(req.user.id, req.params.id);
  const body = parse(examSchema.omit({ course_id: true }).partial(), req.body);
  checkWindow({ start_at: body.start_at ?? exam.start_at, end_at: body.end_at ?? exam.end_at });
  const patch = { ...body };
  if (body.settings) patch.settings = JSON.stringify({ ...examSettings(exam), ...body.settings });
  if (body.mode && body.mode !== exam.mode) {
    const n = Number((await db('attempts').where({ exam_id: exam.id }).count({ n: '*' }).first()).n);
    if (n > 0) throw new HttpError(409, 'Cannot change exam type after students have started');
  }
  await db('exams').where({ id: exam.id }).update(patch);
  res.json({ exam: serializeExam(await ownExam(req.user.id, exam.id)) });
}));

r.delete('/:id', ah(async (req, res) => {
  const exam = await ownExam(req.user.id, req.params.id);
  removeFile(exam.pdf_path);
  await db('exams').where({ id: exam.id }).del();
  await audit({ req, action: 'exam.deleted', targetType: 'exam', targetId: exam.id, meta: { title: exam.title } });
  res.json({ ok: true });
}));

// ---------- PDF upload + question detection ----------

r.post('/:id/pdf', pdfUpload.single('pdf'), ah(async (req, res) => {
  const exam = await ownExam(req.user.id, req.params.id);
  if (!req.file) throw new HttpError(400, 'Attach a PDF file');
  verifyMagic(req.file);
  removeFile(exam.pdf_path);
  await db('exams').where({ id: exam.id }).update({ pdf_path: relPath(req.file.path), pdf_name: req.file.originalname.slice(0, 190) });
  let analysis = null;
  if (req.query.analyze === '1' || exam.detection_mode === 'auto') {
    try {
      analysis = await analyzePdf(fs.readFileSync(req.file.path));
    } catch (e) {
      analysis = { questions: [], summary: { mcq: 0, short: 0, long: 0 }, warnings: [`Could not read PDF text: ${e.message}`] };
    }
  }
  res.json({ exam: serializeExam(await ownExam(req.user.id, exam.id)), analysis });
}));

r.post('/:id/analyze', ah(async (req, res) => {
  const exam = await ownExam(req.user.id, req.params.id);
  if (!exam.pdf_path) throw new HttpError(400, 'Upload a PDF first');
  res.json({ analysis: await analyzePdf(fs.readFileSync(absPath(exam.pdf_path))) });
}));

r.delete('/:id/pdf', ah(async (req, res) => {
  const exam = await ownExam(req.user.id, req.params.id);
  removeFile(exam.pdf_path);
  await db('exams').where({ id: exam.id }).update({ pdf_path: null, pdf_name: null });
  res.json({ ok: true });
}));

// ---------- questions ----------

const questionSchema = z.object({
  id: z.number().int().optional(),
  type: z.enum(['mcq', 'short', 'long']),
  text: z.string().trim().min(1).max(10000),
  options: z.array(z.string().trim().min(1).max(1000)).max(10).optional().default([]),
  correct_option: z.number().int().min(0).max(9).nullable().optional(),
  marks: z.number().min(0).max(1000),
  detect_meta: z.any().optional(),
  rubric: z.any().optional(),
});

const rubricSchema = z.object({
  criteria: z.array(z.object({ label: z.string().trim().min(1).max(300), points: z.number().min(-1000).max(1000) })).max(30).default([]),
  comments: z.array(z.string().trim().min(1).max(1000)).max(50).default([]),
});
const cleanRubric = (v) => (v == null ? null : JSON.stringify(parse(rubricSchema, v)));

r.put('/:id/questions', ah(async (req, res) => {
  const exam = await ownExam(req.user.id, req.params.id);
  const { questions } = parse(z.object({ questions: z.array(questionSchema).max(300) }), req.body);
  for (const [i, q] of questions.entries()) {
    if (q.type === 'mcq') {
      if (q.options.length < 2) throw new HttpError(400, `Question ${i + 1}: MCQs need at least 2 options`);
      if (q.correct_option != null && q.correct_option >= q.options.length) throw new HttpError(400, `Question ${i + 1}: correct option out of range`);
    }
  }
  const started = Number((await db('attempts').where({ exam_id: exam.id }).count({ n: '*' }).first()).n) > 0;
  const existing = await db('questions').where({ exam_id: exam.id });
  const existingIds = new Set(existing.map((q) => q.id));
  const keepIds = new Set(questions.filter((q) => q.id && existingIds.has(q.id)).map((q) => q.id));
  if (started && (questions.some((q) => !q.id || !existingIds.has(q.id)) || existing.some((q) => !keepIds.has(q.id)))) {
    throw new HttpError(409, 'Students have started this exam — you can edit marks, text and answer keys, but not add or remove questions');
  }
  await db.transaction(async (trx) => {
    const toDelete = existing.filter((q) => !keepIds.has(q.id)).map((q) => q.id);
    if (toDelete.length) await trx('questions').whereIn('id', toDelete).del();
    for (const [i, q] of questions.entries()) {
      const row = {
        exam_id: exam.id,
        position: i + 1,
        type: q.type,
        text: q.text,
        options: JSON.stringify(q.type === 'mcq' ? q.options : []),
        correct_option: q.type === 'mcq' ? q.correct_option ?? null : null,
        marks: q.marks,
        detect_meta: q.detect_meta ? JSON.stringify(q.detect_meta) : null,
        rubric: q.rubric === undefined ? undefined : cleanRubric(q.rubric),
      };
      if (q.id && keepIds.has(q.id)) await trx('questions').where({ id: q.id }).update(row);
      else await trx('questions').insert(row);
    }
  });
  const fresh = await db('questions').where({ exam_id: exam.id }).orderBy('position');
  res.json({ questions: fresh.map((q) => serializeQuestion(q)) });
}));

// ---------- lifecycle ----------

r.post('/:id/publish', ah(async (req, res) => {
  const exam = await ownExam(req.user.id, req.params.id);
  const qCount = Number((await db('questions').where({ exam_id: exam.id }).count({ n: '*' }).first()).n);
  if (exam.mode === 'online' && qCount === 0) throw new HttpError(400, 'Add at least one question before publishing an online exam');
  if (exam.mode === 'paper' && !exam.pdf_path && qCount === 0) throw new HttpError(400, 'Upload the question paper PDF (or add questions) before publishing');
  const missingKey = await db('questions').where({ exam_id: exam.id, type: 'mcq' }).whereNull('correct_option').count({ n: '*' }).first();
  await db('exams').where({ id: exam.id }).update({ status: 'published' });
  await audit({ req, action: 'exam.published', targetType: 'exam', targetId: exam.id });
  const students = await db('enrollments').where({ course_id: exam.course_id }).pluck('student_id');
  await Promise.all(students.map((sid) => notify(sid, {
    type: 'exam_published',
    title: `${exam.is_practice ? 'Practice exam' : 'New exam'}: ${exam.title}`,
    body: `${exam.course_title} · ${exam.mode === 'paper' ? 'Paper-based' : 'Online'} · ${exam.duration_min} min`,
    link: `/student/exams/${exam.id}`,
  })));
  res.json({
    exam: serializeExam(await ownExam(req.user.id, exam.id)),
    warnings: Number(missingKey.n) ? [`${missingKey.n} MCQ(s) have no answer key and will need manual marking`] : [],
  });
}));

r.post('/:id/unpublish', ah(async (req, res) => {
  const exam = await ownExam(req.user.id, req.params.id);
  const n = Number((await db('attempts').where({ exam_id: exam.id }).count({ n: '*' }).first()).n);
  if (n > 0) throw new HttpError(409, 'Students have already started — close the exam instead');
  await db('exams').where({ id: exam.id }).update({ status: 'draft' });
  res.json({ exam: serializeExam(await ownExam(req.user.id, exam.id)) });
}));

r.post('/:id/close', ah(async (req, res) => {
  const exam = await ownExam(req.user.id, req.params.id);
  await db('exams').where({ id: exam.id }).update({ status: 'closed' });
  await audit({ req, action: 'exam.closed', targetType: 'exam', targetId: exam.id });
  res.json({ exam: serializeExam(await ownExam(req.user.id, exam.id)) });
}));

r.post('/:id/reopen', ah(async (req, res) => {
  const exam = await ownExam(req.user.id, req.params.id);
  await db('exams').where({ id: exam.id }).update({ status: 'published' });
  await audit({ req, action: 'exam.published', targetType: 'exam', targetId: exam.id });
  res.json({ exam: serializeExam(await ownExam(req.user.id, exam.id)) });
}));

r.post('/:id/publish-results', ah(async (req, res) => {
  const exam = await ownExam(req.user.id, req.params.id);
  const publish = req.body?.publish !== false;
  await db('exams').where({ id: exam.id }).update({ results_published: publish });
  await audit({ req, action: 'results.published', targetType: 'exam', targetId: exam.id, meta: { publish } });
  let purged = null;
  if (publish) {
    // privacy: student photos/snapshots for this exam are deleted for good once results are out
    purged = await purgeExamMedia(exam.id, { req });
    const attempts = await db('attempts').where({ exam_id: exam.id }).whereIn('status', ['submitted', 'terminated']);
    await Promise.all(attempts.map((a) => notify(a.student_id, {
      type: 'results',
      title: `Results published: ${exam.title}`,
      link: `/student/attempts/${a.id}`,
    })));
  }
  res.json({ exam: serializeExam(await ownExam(req.user.id, exam.id)), purged });
}));

// ---------- live monitor ----------

r.get('/:id/monitor', ah(async (req, res) => {
  const exam = await ownExam(req.user.id, req.params.id);
  const attempts = await attemptSummaries(exam.id);
  const online = new Set();
  if (rt.io) {
    for (const a of attempts) {
      const sockets = await rt.io.in(rooms.attempt(a.id)).fetchSockets();
      if (sockets.some((s) => s.data.user?.role === 'student')) online.add(a.id);
    }
  }
  const enrolled = await db('enrollments as en')
    .join('users as u', 'u.id', 'en.student_id')
    .where('en.course_id', exam.course_id)
    .select('u.id', 'u.name', 'u.email');
  const started = new Set(attempts.map((a) => a.student_id));
  const recentFlags = await db('flags as f')
    .join('attempts as a', 'a.id', 'f.attempt_id')
    .join('users as u', 'u.id', 'a.student_id')
    .where('a.exam_id', exam.id)
    .select('f.*', 'u.name as student_name')
    .orderBy('f.occurred_at', 'desc')
    .limit(100);
  res.json({
    exam: serializeExam(exam),
    attempts: attempts.map((a) => ({ ...a, online: online.has(a.id) })),
    not_started: enrolled.filter((s) => !started.has(s.id)),
    recent_flags: recentFlags.map((f) => ({ ...f, label: FLAGS[f.type]?.label || f.type, details: undefined, repeated: Boolean(f.repeated) })),
  });
}));

// ---------- reports ----------

async function buildReport(exam) {
  const attempts = await attemptSummaries(exam.id);
  const questions = await db('questions').where({ exam_id: exam.id }).orderBy('position');
  const totalMarks = questions.reduce((s, q) => s + Number(q.marks || 0), 0);
  const byType = await db('flags as f')
    .join('attempts as a', 'a.id', 'f.attempt_id')
    .where('a.exam_id', exam.id)
    .select('f.type', 'f.severity')
    .count({ n: '*' })
    .groupBy('f.type', 'f.severity');
  const appeals = await db('appeals as ap')
    .join('attempts as a', 'a.id', 'ap.attempt_id')
    .where('a.exam_id', exam.id)
    .select('ap.status')
    .count({ n: '*' })
    .groupBy('ap.status');
  const scores = attempts.filter((a) => a.graded && a.total_score != null).map((a) => Number(a.total_score));
  const avg = scores.length ? scores.reduce((s, x) => s + x, 0) / scores.length : null;
  return {
    exam: serializeExam(exam),
    total_marks: totalMarks,
    question_count: questions.length,
    attempts,
    stats: {
      attempts: attempts.length,
      submitted: attempts.filter((a) => a.status === 'submitted').length,
      terminated: attempts.filter((a) => a.status === 'terminated').length,
      graded: attempts.filter((a) => a.graded).length,
      average: avg,
      highest: scores.length ? Math.max(...scores) : null,
      lowest: scores.length ? Math.min(...scores) : null,
      flagged_students: attempts.filter((a) => a.flag_total > 0).length,
    },
    flags_by_type: byType.map((x) => ({ type: x.type, severity: x.severity, n: Number(x.n) })),
    appeals_by_status: Object.fromEntries(appeals.map((x) => [x.status, Number(x.n)])),
  };
}

r.get('/:id/report', ah(async (req, res) => {
  const exam = await ownExam(req.user.id, req.params.id);
  res.json(await buildReport(exam));
}));

r.get('/:id/report.csv', ah(async (req, res) => {
  const exam = await ownExam(req.user.id, req.params.id);
  const rep = await buildReport(exam);
  const esc = (v) => {
    const s = v == null ? '' : String(v);
    // neutralise spreadsheet formula injection
    const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
    return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  const header = ['Student', 'Email', 'Status', 'Started', 'Submitted', 'Score', `Out of`, 'Graded', 'Flags (high)', 'Flags (medium)', 'Flags (low)', 'Appeals', 'Appeals accepted'];
  const rows = rep.attempts.map((a) => [
    a.student_name, a.student_email, a.status,
    new Date(a.started_at).toISOString(), a.submitted_at ? new Date(a.submitted_at).toISOString() : '',
    a.total_score ?? '', rep.total_marks, a.graded ? 'yes' : 'no',
    a.flag_high, a.flag_medium, a.flag_low, a.appeal_total, a.appeal_accepted,
  ]);
  const csv = [header, ...rows].map((row) => row.map(esc).join(',')).join('\n');
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="veritas-exam-${exam.id}-report.csv"`);
  res.send(csv);
}));

// ---------- grade by question ----------

/** Everything needed to mark one question across all students. */
r.get('/:id/grading', ah(async (req, res) => {
  const exam = await ownExam(req.user.id, req.params.id);
  const questions = await db('questions').where({ exam_id: exam.id }).orderBy('position');
  const attempts = await db('attempts as a')
    .join('users as u', 'u.id', 'a.student_id')
    .where('a.exam_id', exam.id)
    .select('a.id', 'a.status', 'a.graded', 'a.total_score', 'a.submitted_at', 'a.feedback', 'u.name as student_name', 'u.reg_no')
    .orderByRaw('coalesce(u.reg_no, u.name)');
  const ids = attempts.map((a) => a.id);
  const answers = ids.length ? await db('answers').whereIn('attempt_id', ids) : [];
  const scans = ids.length && exam.mode === 'paper'
    ? await db('scans').whereIn('attempt_id', ids).orderBy('created_at').select('id', 'attempt_id', 'mime', 'original_name')
    : [];
  res.json({
    exam: serializeExam(exam),
    questions: questions.map((q) => serializeQuestion(q)),
    attempts: attempts.map((a) => ({ ...a, graded: Boolean(a.graded), active: ['in_progress', 'uploading'].includes(a.status) })),
    answers: answers.map((a) => ({ attempt_id: a.attempt_id, question_id: a.question_id, response: a.response, selected_option: a.selected_option, score: a.score, feedback: a.feedback })),
    scans,
  });
}));

r.put('/:id/grading', ah(async (req, res) => {
  const exam = await ownExam(req.user.id, req.params.id);
  const body = parse(z.object({
    attempt_id: z.number().int(),
    question_id: z.number().int(),
    score: z.number().min(0).nullable(),
    feedback: z.string().max(5000).optional().default(''),
  }), req.body);
  const attempt = await db('attempts').where({ id: body.attempt_id, exam_id: exam.id }).first();
  if (!attempt) throw new HttpError(404, 'Attempt not found');
  if (['in_progress', 'uploading'].includes(attempt.status)) throw new HttpError(409, 'This student is still writing');
  const q = await db('questions').where({ id: body.question_id, exam_id: exam.id }).first();
  if (!q) throw new HttpError(404, 'Question not found');
  if (body.score != null && body.score > Number(q.marks)) throw new HttpError(400, `Score exceeds ${q.marks} marks`);
  const row = { score: body.score, feedback: body.feedback, updated_at: now() };
  const u = await db('answers').where({ attempt_id: attempt.id, question_id: q.id }).update(row);
  if (!u) await db('answers').insert({ attempt_id: attempt.id, question_id: q.id, response: null, selected_option: null, ...row });
  const fresh = await recomputeTotal(attempt.id);
  res.json({ attempt: { id: fresh.id, total_score: fresh.total_score, graded: Boolean(fresh.graded) } });
}));

r.put('/:id/questions/:qid/rubric', ah(async (req, res) => {
  const exam = await ownExam(req.user.id, req.params.id);
  const q = await db('questions').where({ id: req.params.qid, exam_id: exam.id }).first();
  if (!q) throw new HttpError(404, 'Question not found');
  const rubric = cleanRubric(req.body);
  await db('questions').where({ id: q.id }).update({ rubric });
  res.json({ rubric: parseJson(rubric) });
}));

// ---------- duplicate / copy to another course ----------

r.post('/:id/duplicate', ah(async (req, res) => {
  const exam = await ownExam(req.user.id, req.params.id);
  const body = parse(z.object({
    course_id: z.number().int().optional(),
    title: z.string().trim().min(2).max(190).optional(),
    is_practice: z.boolean().optional(),
  }), req.body || {});
  const courseId = body.course_id ?? exam.course_id;
  await ownCourse(req.user.id, courseId);
  const pdf = exam.pdf_path ? copyUpload(exam.pdf_path, 'pdfs') : null;
  const newId = await db.transaction(async (trx) => {
    const [row] = await trx('exams').insert({
      course_id: courseId,
      title: body.title || `${exam.title} (copy)`,
      instructions: exam.instructions,
      mode: exam.mode,
      status: 'draft',
      detection_mode: exam.detection_mode,
      start_at: null,
      end_at: null,
      duration_min: exam.duration_min,
      upload_grace_min: exam.upload_grace_min,
      pdf_path: pdf,
      pdf_name: exam.pdf_name,
      settings: exam.settings,
      results_published: false,
      is_practice: body.is_practice ?? Boolean(exam.is_practice),
      created_at: now(),
    }).returning('id');
    const id = typeof row === 'object' ? row.id : row;
    const qs = await trx('questions').where({ exam_id: exam.id }).orderBy('position');
    for (const q of qs) {
      await trx('questions').insert({
        exam_id: id, position: q.position, type: q.type, text: q.text, options: q.options,
        correct_option: q.correct_option, marks: q.marks, detect_meta: q.detect_meta, rubric: q.rubric,
      });
    }
    return id;
  });
  await audit({ req, action: 'exam.duplicated', targetType: 'exam', targetId: newId, meta: { from: exam.id, course_id: courseId } });
  res.status(201).json({ exam: serializeExam(await ownExam(req.user.id, newId)) });
}));

// ---------- marks export ----------

const normKey = (v) => String(v ?? '').toUpperCase().replace(/[^A-Z0-9@.]/g, '');

/** One row per enrolled student (absent students included) with per-question marks. */
async function gradebook(exam) {
  const questions = await db('questions').where({ exam_id: exam.id }).orderBy('position');
  const totalMarks = questions.reduce((s, q) => s + Number(q.marks || 0), 0);
  const students = await db('enrollments as en')
    .join('users as u', 'u.id', 'en.student_id')
    .where('en.course_id', exam.course_id)
    .select('u.id', 'u.name', 'u.email', 'u.reg_no');
  const attempts = await attemptSummaries(exam.id);
  const byStudent = new Map(attempts.map((a) => [a.student_id, a]));
  // students who attempted but have since left the course still belong in the export
  for (const a of attempts) {
    if (!students.some((s) => s.id === a.student_id)) {
      const u = await db('users').where({ id: a.student_id }).select('id', 'name', 'email', 'reg_no').first();
      if (u) students.push(u);
    }
  }
  const ids = attempts.map((a) => a.id);
  const answers = ids.length ? await db('answers').whereIn('attempt_id', ids) : [];
  const ans = new Map(answers.map((a) => [`${a.attempt_id}:${a.question_id}`, a]));
  const rows = students.map((s) => {
    const a = byStudent.get(s.id);
    const perQ = Object.fromEntries(questions.map((q) => {
      const x = a ? ans.get(`${a.id}:${q.id}`) : null;
      return [`q:${q.id}`, x?.score ?? null];
    }));
    const total = a && a.total_score != null ? Number(a.total_score) : null;
    return {
      student_id: s.id,
      reg_no: s.reg_no || '',
      name: s.name,
      email: s.email,
      status: !a ? 'absent' : a.status,
      graded: Boolean(a?.graded),
      total,
      out_of: totalMarks,
      percent: total != null && totalMarks ? Math.round((total / totalMarks) * 1000) / 10 : null,
      feedback: a?.feedback || '',
      integrity: a ? a.integrity : null,
      ...perQ,
    };
  }).sort((x, y) => (x.reg_no || x.name).localeCompare(y.reg_no || y.name, undefined, { numeric: true }));
  return { questions, totalMarks, rows };
}

function defaultLayout(questions) {
  return [
    { key: 'reg_no', header: 'Registration No.' },
    { key: 'name', header: 'Student Name' },
    ...questions.map((q, i) => ({ key: `q:${q.id}`, header: `Q${i + 1} (${q.marks})` })),
    { key: 'total', header: 'Total' },
    { key: 'out_of', header: 'Out of' },
    { key: 'percent', header: 'Percentage' },
    { key: 'status', header: 'Status' },
  ];
}

const STATUS_LABEL = { absent: 'Absent', submitted: 'Submitted', terminated: 'Ended early', in_progress: 'In progress', uploading: 'Uploading' };
const layoutSchema = z.array(z.object({ key: z.string().max(40), header: z.string().max(120) })).min(1).max(200);

r.get('/:id/gradebook', ah(async (req, res) => {
  const exam = await ownExam(req.user.id, req.params.id);
  const gb = await gradebook(exam);
  res.json({ ...gb, questions: gb.questions.map((q) => serializeQuestion(q)), default_layout: defaultLayout(gb.questions) });
}));

r.get('/:id/export.xlsx', ah(async (req, res) => {
  const exam = await ownExam(req.user.id, req.params.id);
  const gb = await gradebook(exam);
  let layout = defaultLayout(gb.questions);
  if (req.query.layout) {
    try { layout = parse(layoutSchema, JSON.parse(String(req.query.layout))); } catch { throw new HttpError(400, 'Invalid column layout'); }
  }
  const absentAs = String(req.query.absent ?? 'A').slice(0, 20);
  const cell = (row, key) => {
    if (key === 'status') return STATUS_LABEL[row.status] || row.status;
    if (row.status === 'absent' && (key === 'total' || key === 'percent' || key.startsWith('q:'))) return absentAs;
    const v = row[key];
    return v ?? '';
  };
  const data = [layout.map((c) => c.header), ...gb.rows.map((row) => layout.map((c) => cell(row, c.key)))];
  const buf = writeXlsx(data, { sheetName: exam.title });
  await audit({ req, action: 'grades.exported', targetType: 'exam', targetId: exam.id, meta: { rows: gb.rows.length } });
  const fname = `${exam.title.replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-') || 'exam'}-marks.xlsx`;
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="${fname}"`);
  res.send(buf);
}));

/**
 * Fill the teacher's own marks sheet (e.g. the CU Online upload template):
 * find the registration-number column, match students, write marks into the chosen column.
 * Returns the filled file (same format: CSV -> CSV, XLSX -> XLSX values) plus a match summary.
 */
r.post('/:id/export/fill', sheetUpload.single('sheet'), ah(async (req, res) => {
  const exam = await ownExam(req.user.id, req.params.id);
  if (!req.file) throw new HttpError(400, 'Attach your marks sheet (.xlsx or .csv)');
  const opts = parse(z.object({
    target: z.string().trim().max(120).optional().default(''),
    value: z.enum(['total', 'percent']).optional().default('total'),
    absent: z.string().max(20).optional().default('A'),
  }), req.body || {});
  const isXlsx = req.file.buffer[0] === 0x50 && req.file.buffer[1] === 0x4b;
  let grid;
  let delim = ',';
  try {
    if (isXlsx) grid = readXlsx(req.file.buffer);
    else ({ rows: grid, delim } = parseCsv(req.file.buffer.toString('utf8')));
  } catch (e) {
    throw new HttpError(400, `Could not read the sheet: ${e.message}`);
  }
  grid = grid.map((r) => (r || []).map((c) => (c == null ? '' : String(c))));
  const KEY = /reg(istration)?\.?\s*(no|num|number|#)?|roll\s*(no|number)?|enrol(l)?ment|student\s*id|^id$/i;
  let headerRow = -1;
  let keyCol = -1;
  for (let ri = 0; ri < Math.min(20, grid.length) && headerRow < 0; ri++) {
    const ci = grid[ri].findIndex((c) => KEY.test(c.trim()));
    if (ci >= 0) { headerRow = ri; keyCol = ci; }
  }
  if (headerRow < 0) throw new HttpError(400, 'Could not find a "Registration No." (or Roll No.) column in the first 20 rows');
  const headers = grid[headerRow];
  let targetCol = -1;
  if (opts.target) {
    targetCol = headers.findIndex((h) => h.trim().toLowerCase() === opts.target.toLowerCase());
    if (targetCol < 0 && /^[A-Z]{1,3}$/i.test(opts.target)) targetCol = opts.target.toUpperCase().split('').reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;
    if (targetCol < 0) throw new HttpError(400, `No column named "${opts.target}"`);
  } else {
    targetCol = headers.findIndex((h, i) => i !== keyCol && /obtained|marks|score|total|result/i.test(h));
  }
  if (targetCol < 0) {
    targetCol = headers.length;
    grid[headerRow][targetCol] = 'Marks';
  }
  const gb = await gradebook(exam);
  const byKey = new Map();
  for (const row of gb.rows) {
    if (row.reg_no) byKey.set(normKey(row.reg_no), row);
    byKey.set(normKey(row.email), row);
  }
  const seen = new Set();
  const unmatched = [];
  for (let ri = headerRow + 1; ri < grid.length; ri++) {
    const key = normKey(grid[ri][keyCol]);
    if (!key) continue;
    const row = byKey.get(key);
    if (!row) { unmatched.push(grid[ri][keyCol]); continue; }
    seen.add(row.student_id);
    while (grid[ri].length <= targetCol) grid[ri].push('');
    const v = row.status === 'absent' ? opts.absent : opts.value === 'percent' ? row.percent : row.total;
    grid[ri][targetCol] = v == null ? '' : v;
  }
  const missing = gb.rows.filter((r) => !seen.has(r.student_id)).map((r) => ({ reg_no: r.reg_no, name: r.name }));
  const ungraded = gb.rows.filter((r) => seen.has(r.student_id) && r.status !== 'absent' && !r.graded).length;
  const out = isXlsx
    ? writeXlsx(grid.map((r) => r.map((c) => (typeof c === 'string' && /^-?\d+(\.\d+)?$/.test(c) && c.length < 12 && !/^0\d/.test(c) ? Number(c) : c))), { header: false })
    : Buffer.from(writeCsv(grid, delim), 'utf8');
  await audit({ req, action: 'grades.exported', targetType: 'exam', targetId: exam.id, meta: { template: true, matched: seen.size } });
  const base = (req.file.originalname || 'marks').replace(/\.[^.]+$/, '').replace(/[^\w\- ]+/g, '').trim() || 'marks';
  res.json({
    filename: `${base}-filled.${isXlsx ? 'xlsx' : 'csv'}`,
    mime: isXlsx ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' : 'text/csv',
    file_base64: out.toString('base64'),
    summary: {
      key_column: headers[keyCol],
      target_column: grid[headerRow][targetCol],
      matched: seen.size,
      unmatched_rows: unmatched.slice(0, 50),
      unmatched_count: unmatched.length,
      missing_students: missing.slice(0, 50),
      missing_count: missing.length,
      ungraded,
    },
  });
}));

// ---------- in-exam communication ----------

r.get('/:id/help', ah(async (req, res) => {
  const exam = await ownExam(req.user.id, req.params.id);
  const rows = await db('help_requests as h').join('users as u', 'u.id', 'h.student_id')
    .where('h.exam_id', exam.id)
    .select('h.*', 'u.name as student_name', 'u.reg_no')
    .orderByRaw("case when h.status = 'open' then 0 else 1 end").orderBy('h.created_at', 'desc').limit(300);
  res.json({ help: rows });
}));

r.post('/:id/help/:hid/reply', ah(async (req, res) => {
  const exam = await ownExam(req.user.id, req.params.id);
  const { reply } = parse(z.object({ reply: z.string().trim().min(1).max(2000) }), req.body);
  const h = await db('help_requests').where({ id: req.params.hid, exam_id: exam.id }).first();
  if (!h) throw new HttpError(404, 'Request not found');
  const t = now();
  await db('help_requests').where({ id: h.id }).update({ reply, status: 'answered', replied_by: req.user.id, answered_at: t });
  const out = { ...h, reply, status: 'answered', answered_at: t };
  emit(rooms.attempt(h.attempt_id), 'help:reply', out);
  emit(rooms.monitor(exam.id), 'monitor:help', out);
  res.json({ help: out });
}));

r.get('/:id/announcements', ah(async (req, res) => {
  const exam = await ownExam(req.user.id, req.params.id);
  res.json({ announcements: await db('announcements').where({ exam_id: exam.id }).orderBy('created_at', 'desc') });
}));

r.post('/:id/announcements', ah(async (req, res) => {
  const exam = await ownExam(req.user.id, req.params.id);
  const { message } = parse(z.object({ message: z.string().trim().min(2).max(1000) }), req.body);
  const row = { exam_id: exam.id, teacher_id: req.user.id, message, created_at: now() };
  const id = await insertId('announcements', row);
  const out = { id, ...row };
  emit(rooms.exam(exam.id), 'exam:announcement', out);
  await audit({ req, action: 'exam.announcement', targetType: 'exam', targetId: exam.id });
  res.status(201).json({ announcement: out });
}));

r.get('/:id/flag-clusters', ah(async (req, res) => {
  const exam = await ownExam(req.user.id, req.params.id);
  res.json(await flagClusters(exam.id));
}));

r.post('/:id/flags/bulk', ah(async (req, res) => {
  const exam = await ownExam(req.user.id, req.params.id);
  const body = parse(z.object({
    flag_ids: z.array(z.number().int()).min(1).max(2000),
    status: z.enum(['dismissed', 'upheld']),
    note: z.string().trim().max(1000).optional().default(''),
  }), req.body);
  const out = await reviewFlags({ examId: exam.id, flagIds: body.flag_ids, status: body.status, note: body.note, teacherId: req.user.id });
  await audit({ req, action: 'flags.reviewed', targetType: 'exam', targetId: exam.id, meta: { status: body.status, ...out } });
  res.json(out);
}));

export default r;
