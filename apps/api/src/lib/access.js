import { DEFAULT_EXAM_SETTINGS } from '@veritas/shared';
import { db, parseJson } from '../db/index.js';
import { HttpError } from './http.js';

export const DEFAULT_SETTINGS = DEFAULT_EXAM_SETTINGS;

export function examSettings(exam) {
  return { ...DEFAULT_SETTINGS, ...parseJson(exam.settings, {}) };
}

export function serializeExam(exam) {
  if (!exam) return exam;
  return {
    ...exam,
    results_published: Boolean(exam.results_published),
    is_practice: Boolean(exam.is_practice),
    settings: examSettings(exam),
    has_pdf: Boolean(exam.pdf_path),
    pdf_path: undefined,
  };
}

export function serializeQuestion(q, { forStudent = false } = {}) {
  const out = {
    id: q.id,
    exam_id: q.exam_id,
    position: q.position,
    type: q.type,
    text: q.text,
    options: parseJson(q.options, []),
    marks: q.marks,
  };
  if (!forStudent) {
    out.correct_option = q.correct_option;
    out.detect_meta = parseJson(q.detect_meta, null);
    out.rubric = parseJson(q.rubric, null);
  }
  return out;
}

export async function ownCourse(teacherId, courseId) {
  const course = await db('courses').where({ id: courseId, teacher_id: teacherId }).first();
  if (!course) throw new HttpError(404, 'Course not found');
  return course;
}

export async function ownExam(teacherId, examId) {
  const exam = await db('exams as e')
    .join('courses as c', 'c.id', 'e.course_id')
    .where('e.id', examId)
    .andWhere('c.teacher_id', teacherId)
    .select('e.*', 'c.title as course_title', 'c.teacher_id')
    .first();
  if (!exam) throw new HttpError(404, 'Exam not found');
  return exam;
}

export async function studentExam(studentId, examId) {
  const exam = await db('exams as e')
    .join('courses as c', 'c.id', 'e.course_id')
    .join('enrollments as en', 'en.course_id', 'c.id')
    .where('e.id', examId)
    .andWhere('en.student_id', studentId)
    .whereNot('e.status', 'draft')
    .select('e.*', 'c.title as course_title', 'c.teacher_id')
    .first();
  if (!exam) throw new HttpError(404, 'Exam not found');
  return exam;
}

/** Load an attempt and verify the user may see it (its student or the exam's teacher). */
export async function attemptForUser(user, attemptId) {
  const a = await db('attempts as a')
    .join('exams as e', 'e.id', 'a.exam_id')
    .join('courses as c', 'c.id', 'e.course_id')
    .join('users as u', 'u.id', 'a.student_id')
    .where('a.id', attemptId)
    .select('a.*', 'e.title as exam_title', 'e.mode', 'e.course_id', 'c.teacher_id', 'u.name as student_name', 'u.email as student_email')
    .first();
  if (!a) throw new HttpError(404, 'Attempt not found');
  if (user.role === 'student' && a.student_id !== user.id) throw new HttpError(404, 'Attempt not found');
  if (user.role === 'teacher' && a.teacher_id !== user.id) throw new HttpError(404, 'Attempt not found');
  return a;
}

export async function appealForUser(user, appealId) {
  const ap = await db('appeals as ap')
    .join('attempts as a', 'a.id', 'ap.attempt_id')
    .join('exams as e', 'e.id', 'a.exam_id')
    .join('courses as c', 'c.id', 'e.course_id')
    .where('ap.id', appealId)
    .select('ap.*', 'c.teacher_id', 'a.exam_id')
    .first();
  if (!ap) throw new HttpError(404, 'Appeal not found');
  if (user.role === 'student' && ap.student_id !== user.id) throw new HttpError(404, 'Appeal not found');
  if (user.role === 'teacher' && ap.teacher_id !== user.id) throw new HttpError(404, 'Appeal not found');
  return ap;
}

/** Exam availability from the student's perspective. */
export function examWindow(exam, t = Date.now()) {
  if (exam.status === 'closed') return 'closed';
  if (exam.start_at && t < exam.start_at) return 'upcoming';
  if (exam.end_at && t > exam.end_at) return 'ended';
  return 'open';
}
