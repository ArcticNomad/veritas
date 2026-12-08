import { Router } from 'express';
import crypto from 'node:crypto';
import { z } from 'zod';
import { db, insertId, now, parseJson } from '../db/index.js';
import { ah, parse, HttpError } from '../lib/http.js';
import { requireAuth, requireRole } from '../lib/auth.js';
import { ownCourse, serializeExam } from '../lib/access.js';
import { notify } from '../lib/realtime.js';

const r = Router();
r.use(requireAuth);

const ALPH = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function joinCode() {
  const bytes = crypto.randomBytes(7);
  return [...bytes].map((b) => ALPH[b % ALPH.length]).join('');
}
async function uniqueJoinCode() {
  for (let i = 0; i < 10; i++) {
    const c = joinCode();
    if (!(await db('courses').where({ join_code: c }).first())) return c;
  }
  throw new HttpError(500, 'Could not allocate join code');
}

// ---------- teacher ----------

r.get('/', requireRole('teacher'), ah(async (req, res) => {
  const courses = await db('courses as c')
    .where('c.teacher_id', req.user.id)
    .select(
      'c.*',
      db.raw('(select count(*) from enrollments en where en.course_id = c.id) as student_count'),
      db.raw('(select count(*) from exams e where e.course_id = c.id) as exam_count'),
    )
    .orderBy('c.created_at', 'desc');
  res.json({ courses: courses.map((c) => ({ ...c, student_count: Number(c.student_count), exam_count: Number(c.exam_count) })) });
}));

const courseSchema = z.object({
  title: z.string().trim().min(2).max(190),
  code: z.string().trim().max(40).optional().default(''),
});

r.post('/', requireRole('teacher'), ah(async (req, res) => {
  const body = parse(courseSchema, req.body);
  const id = await insertId('courses', { ...body, teacher_id: req.user.id, join_code: await uniqueJoinCode(), created_at: now() });
  res.status(201).json({ course: await db('courses').where({ id }).first() });
}));

r.get('/:id', requireRole('teacher'), ah(async (req, res) => {
  const course = await ownCourse(req.user.id, req.params.id);
  const students = await db('enrollments as en')
    .join('users as u', 'u.id', 'en.student_id')
    .leftJoin('face_profiles as f', 'f.user_id', 'u.id')
    .where('en.course_id', course.id)
    .select('u.id', 'u.name', 'u.email', 'u.reg_no', 'en.created_at as enrolled_at', 'f.created_at as face_enrolled_at')
    .orderByRaw('coalesce(u.reg_no, u.name)');
  const exams = await db('exams').where({ course_id: course.id }).orderBy('created_at', 'desc');

  // readiness: latest self-run system check + practice exams attempted
  const ids = students.map((s) => s.id);
  const checks = ids.length
    ? await db('system_checks').whereIn('user_id', ids).select('user_id', 'passed', 'created_at', 'results').orderBy('created_at', 'desc')
    : [];
  const latest = new Map();
  for (const c of checks) if (!latest.has(c.user_id)) latest.set(c.user_id, c);
  const practiceIds = exams.filter((e) => e.is_practice && e.status !== 'draft').map((e) => e.id);
  const practiceDone = practiceIds.length && ids.length
    ? await db('attempts').whereIn('exam_id', practiceIds).whereIn('student_id', ids).select('student_id').count({ n: '*' }).groupBy('student_id')
    : [];
  const doneBy = new Map(practiceDone.map((p) => [p.student_id, Number(p.n)]));
  res.json({
    course,
    students: students.map((s) => {
      const c = latest.get(s.id);
      return {
        ...s,
        face_enrolled: Boolean(s.face_enrolled_at),
        system_check: c ? { passed: Boolean(c.passed), at: c.created_at, failed: (parseJson(c.results, {}).failed || []) } : null,
        practice_done: doneBy.get(s.id) || 0,
      };
    }),
    practice_exams: practiceIds.length,
    exams: exams.map(serializeExam),
  });
}));

r.put('/:id', requireRole('teacher'), ah(async (req, res) => {
  const course = await ownCourse(req.user.id, req.params.id);
  const body = parse(courseSchema, req.body);
  await db('courses').where({ id: course.id }).update(body);
  res.json({ course: await db('courses').where({ id: course.id }).first() });
}));

r.post('/:id/regenerate-code', requireRole('teacher'), ah(async (req, res) => {
  const course = await ownCourse(req.user.id, req.params.id);
  await db('courses').where({ id: course.id }).update({ join_code: await uniqueJoinCode() });
  res.json({ course: await db('courses').where({ id: course.id }).first() });
}));

r.delete('/:id', requireRole('teacher'), ah(async (req, res) => {
  const course = await ownCourse(req.user.id, req.params.id);
  await db('courses').where({ id: course.id }).del();
  res.json({ ok: true });
}));

r.delete('/:id/students/:sid', requireRole('teacher'), ah(async (req, res) => {
  const course = await ownCourse(req.user.id, req.params.id);
  await db('enrollments').where({ course_id: course.id, student_id: req.params.sid }).del();
  res.json({ ok: true });
}));

// ---------- student ----------

export const studentCourses = Router();
studentCourses.use(requireAuth, requireRole('student'));

studentCourses.get('/', ah(async (req, res) => {
  const courses = await db('enrollments as en')
    .join('courses as c', 'c.id', 'en.course_id')
    .join('users as t', 't.id', 'c.teacher_id')
    .where('en.student_id', req.user.id)
    .select('c.id', 'c.title', 'c.code', 't.name as teacher_name', 'en.created_at as enrolled_at')
    .orderBy('en.created_at', 'desc');
  res.json({ courses });
}));

studentCourses.post('/join', ah(async (req, res) => {
  const { code } = parse(z.object({ code: z.string().trim().toUpperCase().min(4).max(16) }), req.body);
  const course = await db('courses').where({ join_code: code }).first();
  if (!course) throw new HttpError(404, 'No course with that join code');
  const exists = await db('enrollments').where({ course_id: course.id, student_id: req.user.id }).first();
  if (!exists) {
    await db('enrollments').insert({ course_id: course.id, student_id: req.user.id, created_at: now() });
    await notify(course.teacher_id, {
      type: 'enrollment',
      title: `${req.user.name} joined ${course.title}`,
      link: `/teacher/courses/${course.id}`,
    });
  }
  res.json({ course: { id: course.id, title: course.title, code: course.code } });
}));

studentCourses.delete('/:id', ah(async (req, res) => {
  await db('enrollments').where({ course_id: req.params.id, student_id: req.user.id }).del();
  res.json({ ok: true });
}));

// ---------- student: self-run system check ----------

export const systemCheck = Router();
systemCheck.use(requireAuth, requireRole('student'));

const CHECK_KEYS = ['camera', 'face', 'fullscreen', 'browser', 'network', 'storage', 'microphone'];

systemCheck.get('/', ah(async (req, res) => {
  const last = await db('system_checks').where({ user_id: req.user.id }).orderBy('created_at', 'desc').first();
  res.json({ last: last ? { passed: Boolean(last.passed), at: last.created_at, results: parseJson(last.results, {}) } : null });
}));

systemCheck.post('/', ah(async (req, res) => {
  const body = parse(z.object({
    results: z.record(z.string(), z.object({ ok: z.boolean(), detail: z.string().max(300).optional() })),
  }), req.body);
  const results = Object.fromEntries(Object.entries(body.results).filter(([k]) => CHECK_KEYS.includes(k)));
  const required = ['camera', 'face', 'browser', 'network'];
  const failed = required.filter((k) => !results[k]?.ok);
  const passed = failed.length === 0;
  const t = now();
  // keep history short: the last 10 checks per student
  await db('system_checks').insert({ user_id: req.user.id, passed, results: JSON.stringify({ ...results, failed }), user_agent: String(req.get('user-agent') || '').slice(0, 300), created_at: t });
  const old = await db('system_checks').where({ user_id: req.user.id }).orderBy('created_at', 'desc').offset(10).pluck('id');
  if (old.length) await db('system_checks').whereIn('id', old).del();
  res.status(201).json({ passed, failed, at: t });
}));

export default r;
