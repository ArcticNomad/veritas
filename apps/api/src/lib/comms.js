/**
 * In-exam communication designed for 50–100 students at once:
 * flag notes (instead of live appeals), flag review (single + bulk), help requests, announcements,
 * and detection of flag clusters that share a cause.
 */
import { FLAGS } from '@veritas/shared';
import { db, now } from '../db/index.js';
import { emit, rooms } from './realtime.js';
import { HttpError } from './http.js';

/** Flags that may be appealed while the exam is still running (they can end or invalidate an attempt). */
export const LIVE_APPEAL_TYPES = new Set(['identity_mismatch', 'identity_unverified']);

/**
 * When may a student open a formal appeal on a flag?
 * During the exam they add a note instead; the teacher reviews flags afterwards.
 */
export function appealWindow(flag, attempt, exam) {
  if (flag.status === 'dismissed') return { ok: false, reason: 'This flag was dismissed — nothing to appeal' };
  if (exam.results_published) return { ok: true };
  if (attempt.status === 'terminated') return { ok: true };
  if (LIVE_APPEAL_TYPES.has(flag.type)) return { ok: true };
  return { ok: false, reason: 'Add a note to this flag instead — your instructor reviews every flag after the exam. You can appeal once results are released.' };
}

export const flagLabel = (type) => FLAGS[type]?.label || type;

/** Set the review outcome of flags (teacher). Flags with an open appeal are left for the appeal. */
export async function reviewFlags({ examId, flagIds, status, note, teacherId }) {
  const rows = await db('flags as f').join('attempts as a', 'a.id', 'f.attempt_id')
    .where('a.exam_id', examId).whereIn('f.id', flagIds)
    .select('f.id', 'f.attempt_id', 'f.status');
  const t = now();
  const eligible = rows.filter((r) => r.status !== 'appealed');
  if (eligible.length) {
    await db('flags').whereIn('id', eligible.map((r) => r.id)).update({
      status, review_note: note || null, reviewed_by: teacherId, reviewed_at: t,
    });
  }
  const byAttempt = new Map();
  for (const r of eligible) byAttempt.set(r.attempt_id, [...(byAttempt.get(r.attempt_id) || []), r.id]);
  for (const [aid, ids] of byAttempt) emit(rooms.attempt(aid), 'flag:reviewed', { flag_ids: ids, status, review_note: note || null });
  return { updated: eligible.length, skipped: rows.length - eligible.length, missing: flagIds.length - rows.length };
}

/**
 * Many students getting the same flag within a couple of minutes usually means a shared cause
 * (a pop-up, a power cut, a room problem) — not many cheaters. Group them so one decision covers all.
 */
export async function flagClusters(examId, { gapMs = 2 * 60000 } = {}) {
  const attempts = Number((await db('attempts').where({ exam_id: examId }).count({ n: '*' }).first()).n);
  const minStudents = Math.max(3, Math.ceil(attempts * 0.1));
  const flags = await db('flags as f').join('attempts as a', 'a.id', 'f.attempt_id').join('users as u', 'u.id', 'a.student_id')
    .where('a.exam_id', examId).where('f.status', 'open')
    .whereNotIn('f.type', [...LIVE_APPEAL_TYPES])
    .select('f.id', 'f.attempt_id', 'f.type', 'f.severity', 'f.occurred_at', 'u.name as student_name')
    .orderBy([{ column: 'f.type' }, { column: 'f.occurred_at' }]);
  const clusters = [];
  let cur = null;
  const close = () => {
    if (!cur) return;
    const students = new Set(cur.items.map((x) => x.attempt_id));
    if (students.size >= minStudents) {
      clusters.push({
        type: cur.type,
        label: flagLabel(cur.type),
        from: cur.items[0].occurred_at,
        to: cur.items[cur.items.length - 1].occurred_at,
        students: students.size,
        flags: cur.items.length,
        severities: cur.items.reduce((acc, x) => ({ ...acc, [x.severity]: (acc[x.severity] || 0) + 1 }), {}),
        flag_ids: cur.items.map((x) => x.id),
        sample: [...new Set(cur.items.map((x) => x.student_name))].slice(0, 5),
      });
    }
    cur = null;
  };
  for (const f of flags) {
    if (!cur || cur.type !== f.type || f.occurred_at - cur.items[cur.items.length - 1].occurred_at > gapMs) {
      close();
      cur = { type: f.type, items: [] };
    }
    cur.items.push(f);
  }
  close();
  return { clusters: clusters.sort((a, b) => b.students - a.students), min_students: minStudents, attempts };
}

export async function assertNoOpenHelp(attemptId) {
  const open = await db('help_requests').where({ attempt_id: attemptId, status: 'open' }).first();
  if (open) throw new HttpError(409, 'You already have a help request waiting — your instructor will reply soon');
}
