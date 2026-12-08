/**
 * Student media retention.
 *
 * Once an exam's results are released, every picture of a student captured for that exam
 * (identity-check photos, evidence snapshots) is permanently deleted from disk and its path cleared,
 * so neither the teacher nor an admin can view or keep it. Nothing new is stored for that exam afterwards.
 * Videos are never recorded. Answer-sheet scans are the student's written work (needed for marks
 * and appeals) and are kept.
 *
 * Enrollment photos (the student's reference face) are viewable by a teacher only while one of that
 * teacher's exams with this student is still unreleased, and by an admin only while the student has a
 * pending re-enrollment request.
 */
import { db, now } from '../db/index.js';
import { removeFile } from './uploads.js';
import { audit } from './audit.js';

export async function purgeExamMedia(examId, { req = null } = {}) {
  const checks = await db('identity_checks').where({ exam_id: examId }).whereNotNull('photo_path').select('id', 'photo_path');
  const snaps = await db('flags as f').join('attempts as a', 'a.id', 'f.attempt_id')
    .where('a.exam_id', examId).whereNotNull('f.snapshot_path').select('f.id', 'f.snapshot_path');
  for (const c of checks) removeFile(c.photo_path);
  for (const s of snaps) removeFile(s.snapshot_path);
  if (checks.length) await db('identity_checks').whereIn('id', checks.map((c) => c.id)).update({ photo_path: null });
  if (snaps.length) await db('flags').whereIn('id', snaps.map((s) => s.id)).update({ snapshot_path: null });
  const exam = await db('exams').where({ id: examId }).first();
  if (exam && !exam.media_purged_at) await db('exams').where({ id: examId }).update({ media_purged_at: now() });
  if (checks.length || snaps.length) {
    await audit({ req, actorType: req ? undefined : 'system', action: 'media.purged', targetType: 'exam', targetId: examId, meta: { identity_photos: checks.length, snapshots: snaps.length } });
  }
  return { identity_photos: checks.length, snapshots: snaps.length };
}

/** Safety net: anything stored for a released exam after release (late finishers) is removed too. */
export async function sweepReleasedMedia() {
  const ids = await db('exams').where({ results_published: true }).pluck('id');
  for (const id of ids) {
    const left = await db('identity_checks').where({ exam_id: id }).whereNotNull('photo_path').first()
      || await db('flags as f').join('attempts as a', 'a.id', 'f.attempt_id').where('a.exam_id', id).whereNotNull('f.snapshot_path').first();
    if (left) await purgeExamMedia(id);
  }
}

/** Should media for this exam still be stored? */
export const keepsMedia = (exam) => !exam?.results_published;

/** Teacher may see a student's enrollment photo only while reviewing an unreleased exam of theirs. */
export async function teacherMaySeeEnrollment(teacherId, studentId) {
  return db('attempts as a').join('exams as e', 'e.id', 'a.exam_id').join('courses as c', 'c.id', 'e.course_id')
    .where({ 'a.student_id': studentId, 'c.teacher_id': teacherId })
    .andWhere('e.results_published', false)
    .first();
}

/** Admin may see enrollment photos only to decide a pending re-enrollment request. */
export async function adminMaySeeEnrollment(studentId) {
  return db('face_reenroll_requests').where({ user_id: studentId, status: 'pending' }).first();
}
