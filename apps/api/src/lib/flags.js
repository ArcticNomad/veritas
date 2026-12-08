import { db, insertId, now } from '../db/index.js';
import { examSettings } from './access.js';
import { buildFlag } from './flagRules.js';
import { emit, notify, rooms } from './realtime.js';
import { finalizeAttempt } from './attemptLogic.js';

const lastHighNotice = new Map(); // `${attemptId}:${type}` -> ts (throttle teacher notifications)

/**
 * Record a flag for an attempt: occurrence counting, escalation, live monitor event,
 * teacher notification for high severity, optional auto-termination.
 * Used for client-reported flags and server-raised ones (identity, heartbeat watchdog).
 */
export async function recordFlag({ attempt, exam, studentName, type, details = {}, confidence = null, snapshotPath = null, occurredAt }) {
  const t = now();
  const settings = examSettings(exam);
  const prev = Number((await db('flags').where({ attempt_id: attempt.id, type }).count({ n: '*' }).first()).n);
  const occurrence = prev + 1;
  const built = buildFlag(type, details, occurrence, settings.repeatThreshold);
  const occurred = occurredAt && Math.abs(occurredAt - t) < 5 * 60000 ? occurredAt : t;

  const id = await insertId('flags', {
    attempt_id: attempt.id,
    type,
    severity: built.severity,
    explanation: built.explanation,
    confidence,
    details: JSON.stringify(details),
    occurrence,
    repeated: built.repeated,
    snapshot_path: snapshotPath,
    status: 'open',
    occurred_at: occurred,
  });
  const flag = {
    id, attempt_id: attempt.id, type, label: built.label, severity: built.severity, explanation: built.explanation,
    confidence, details, occurrence, repeated: built.repeated, status: 'open', occurred_at: occurred, has_snapshot: Boolean(snapshotPath),
  };
  emit(rooms.monitor(exam.id), 'monitor:flag', { ...flag, student_name: studentName, exam_id: exam.id });
  emit(rooms.attempt(attempt.id), 'flag:recorded', flag);

  if (flag.severity === 'high') {
    const key = `${attempt.id}:${type}`;
    if (!lastHighNotice.has(key) || t - lastHighNotice.get(key) > 120000) {
      lastHighNotice.set(key, t);
      const course = await db('courses').where({ id: exam.course_id }).first();
      await notify(course.teacher_id, {
        type: 'high_flag',
        title: `High-severity flag: ${studentName}`,
        body: `${built.label} — ${exam.title}`,
        link: `/teacher/exams/${exam.id}/monitor`,
      });
    }
  }

  let terminated = false;
  if (settings.autoTerminateHighFlags > 0 && attempt.status === 'in_progress') {
    const highs = Number((await db('flags').where({ attempt_id: attempt.id, severity: 'high' }).whereNot('status', 'dismissed').count({ n: '*' }).first()).n);
    if (highs >= settings.autoTerminateHighFlags) {
      await finalizeAttempt(attempt, 'terminated', `Automatically ended after ${highs} high-severity flags (you can still appeal each flag)`);
      terminated = true;
    }
  }
  return { flag, terminated };
}
