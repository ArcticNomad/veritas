import { db, now } from '../db/index.js';
import { emit, notify, rooms } from './realtime.js';

export const SUBMIT_GRACE_MS = 30 * 1000; // network slack for last autosave/submit

/**
 * Connection log. The client sends a heartbeat every 8 s; a silence longer than OFFLINE_AFTER_MS
 * counts as a disconnect and is logged in attempt_events when the student comes back, so the teacher
 * can judge load-shedding complaints. The timer is NOT paused — the teacher can add time manually.
 */
export const OFFLINE_AFTER_MS = 20 * 1000;

/**
 * Call when a student's client is heard from again (socket join, heartbeat, autosave, page load),
 * BEFORE last_seen_at is refreshed. Returns the (possibly updated) attempt.
 */
export async function noteReconnect(attempt, t = now()) {
  if (attempt.status !== 'in_progress' || !attempt.last_seen_at) return attempt;
  const gap = t - attempt.last_seen_at;
  if (gap <= OFFLINE_AFTER_MS) return attempt;
  // conditional update: two signals arriving together must not log twice
  const n = await db('attempts').where({ id: attempt.id, last_seen_at: attempt.last_seen_at }).update({ last_seen_at: t });
  if (!n) return db('attempts').where({ id: attempt.id }).first();
  await db('attempt_events').insert({
    attempt_id: attempt.id, kind: 'disconnect', started_at: attempt.last_seen_at, ended_at: t, duration_ms: gap, credited_ms: 0,
  });
  emit(rooms.monitor(attempt.exam_id), 'monitor:reconnect', { id: attempt.id, gap_ms: gap });
  return { ...attempt, last_seen_at: t };
}

/** Auto-mark MCQs that have an answer key; recompute total + graded flag. */
export async function gradeAttempt(attemptId) {
  const attempt = await db('attempts').where({ id: attemptId }).first();
  const questions = await db('questions').where({ exam_id: attempt.exam_id });
  const answers = await db('answers').where({ attempt_id: attemptId });
  const byQ = new Map(answers.map((a) => [a.question_id, a]));
  const t = now();
  for (const q of questions) {
    if (q.type !== 'mcq' || q.correct_option == null) continue;
    const a = byQ.get(q.id);
    const score = a && a.selected_option === q.correct_option ? Number(q.marks) : 0;
    if (a) {
      if (a.score == null) await db('answers').where({ id: a.id }).update({ score });
    } else {
      await db('answers').insert({ attempt_id: attemptId, question_id: q.id, response: null, selected_option: null, score: 0, updated_at: t });
    }
  }
  return recomputeTotal(attemptId);
}

export async function recomputeTotal(attemptId) {
  const attempt = await db('attempts').where({ id: attemptId }).first();
  const questions = await db('questions').where({ exam_id: attempt.exam_id });
  if (questions.length === 0) return attempt; // paper exam without question list: total set manually
  const answers = await db('answers').where({ attempt_id: attemptId });
  const scored = new Map(answers.filter((a) => a.score != null).map((a) => [a.question_id, Number(a.score)]));
  const total = [...scored.values()].reduce((s, x) => s + x, 0);
  const graded = questions.every((q) => scored.has(q.id));
  await db('attempts').where({ id: attemptId }).update({ total_score: total, graded });
  return db('attempts').where({ id: attemptId }).first();
}

export async function finalizeAttempt(attempt, status, reason) {
  const t = now();
  await db('attempts').where({ id: attempt.id }).update({
    status,
    submitted_at: t,
    writing_ended_at: attempt.writing_ended_at || Math.min(t, attempt.deadline_at),
    end_reason: reason || null,
  });
  await gradeAttempt(attempt.id);
  const fresh = await db('attempts').where({ id: attempt.id }).first();
  emit(rooms.attempt(attempt.id), 'attempt:status', { id: attempt.id, status, reason });
  // any live camera check-in ends with the attempt
  const views = await db('attempt_events').where({ attempt_id: attempt.id, kind: 'camera_view' }).whereNull('ended_at');
  if (views.length) {
    await db('attempt_events').whereIn('id', views.map((v) => v.id)).update({ ended_at: t, duration_ms: db.raw('? - started_at', [t]) });
    for (const v of views) emit(`camview:${v.id}`, 'cam:stop', { viewId: v.id, reason: 'attempt_ended' });
  }
  emit(rooms.monitor(attempt.exam_id), 'monitor:attempt', { id: attempt.id, status, reason });
  return fresh;
}

/**
 * Enforce server-side deadlines. Online exams auto-submit at the deadline;
 * paper exams move to the scan-upload phase, then auto-submit when the upload window closes.
 */
export async function enforceDeadline(attempt, exam) {
  const t = now();
  if (attempt.status === 'in_progress' && t > attempt.deadline_at + SUBMIT_GRACE_MS) {
    if (exam.mode === 'paper') {
      await db('attempts').where({ id: attempt.id }).update({ status: 'uploading', writing_ended_at: attempt.deadline_at });
      emit(rooms.attempt(attempt.id), 'attempt:status', { id: attempt.id, status: 'uploading', reason: 'Time is up — upload your answer sheets now' });
      emit(rooms.monitor(attempt.exam_id), 'monitor:attempt', { id: attempt.id, status: 'uploading' });
      return db('attempts').where({ id: attempt.id }).first();
    }
    return finalizeAttempt(attempt, 'submitted', 'Auto-submitted when time ran out');
  }
  if (attempt.status === 'uploading') {
    const uploadDeadline = uploadDeadlineOf(attempt, exam);
    if (t > uploadDeadline + SUBMIT_GRACE_MS) {
      const scans = Number((await db('scans').where({ attempt_id: attempt.id }).count({ n: '*' }).first()).n);
      const fresh = await finalizeAttempt(attempt, 'submitted', scans ? 'Auto-submitted when the upload window closed' : 'Upload window closed with no scans uploaded');
      if (!scans) {
        const course = await db('courses').where({ id: exam.course_id }).first();
        await notify(course.teacher_id, {
          type: 'missing_scans',
          title: 'Paper exam submitted without scans',
          body: `Attempt #${attempt.id} in ${exam.title}`,
          link: `/teacher/attempts/${attempt.id}`,
        });
      }
      return fresh;
    }
  }
  return attempt;
}

export function uploadDeadlineOf(attempt, exam) {
  const ended = attempt.writing_ended_at || attempt.deadline_at;
  return ended + exam.upload_grace_min * 60 * 1000;
}

/** Periodic sweep so abandoned attempts still close on time. */
export async function sweepDeadlines() {
  const t = now();
  const rows = await db('attempts as a')
    .join('exams as e', 'e.id', 'a.exam_id')
    .whereIn('a.status', ['in_progress', 'uploading'])
    .andWhere('a.deadline_at', '<', t - SUBMIT_GRACE_MS)
    .select('a.*', 'e.mode', 'e.upload_grace_min', 'e.course_id', 'e.title');
  for (const a of rows) {
    const exam = { mode: a.mode, upload_grace_min: a.upload_grace_min, course_id: a.course_id, title: a.title };
    try { await enforceDeadline(a, exam); } catch (e) { console.error('sweep', e); }
  }
}

/**
 * Heartbeat watchdog: an in-progress attempt whose client stopped reporting gets a
 * server-side "monitoring_lost" flag (catches closed tabs, network loss and disabled proctoring JS).
 * One flag per silent gap.
 */
export async function sweepHeartbeats() {
  const { config } = await import('../config.js');
  const { recordFlag } = await import('./flags.js');
  const t = now();
  const cutoff = t - config.heartbeatTimeoutSec * 1000;
  const rows = await db('attempts as a')
    .join('exams as e', 'e.id', 'a.exam_id')
    .join('users as u', 'u.id', 'a.student_id')
    .where('a.status', 'in_progress')
    .andWhere('a.last_seen_at', '<', cutoff)
    .andWhere('a.deadline_at', '>', t)
    .andWhere((w) => w.whereNull('a.monitor_gap_flagged_at').orWhereRaw('a.monitor_gap_flagged_at < a.last_seen_at'))
    .select('a.*', 'u.name as student_name');
  for (const a of rows) {
    const exam = await db('exams').where({ id: a.exam_id }).first();
    await db('attempts').where({ id: a.id }).update({ monitor_gap_flagged_at: t });
    await recordFlag({ attempt: a, exam, studentName: a.student_name, type: 'monitoring_lost', details: { silentSec: Math.round((t - a.last_seen_at) / 1000) } });
  }
}
