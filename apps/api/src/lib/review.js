/**
 * Review queue: which attempts need a teacher's attention, ranked by a transparent risk score.
 * Low-severity flags never put an attempt in the queue on their own; they are summarised instead.
 */
import { FLAGS } from '@veritas/shared';
import { db } from '../db/index.js';

const W = { high: 10, medium: 3, low: 0.5, appeal: 8, identity: 12, disconnect: 1 };

export async function reviewQueue(teacherId, { examId = null, includeAll = false } = {}) {
  const q = db('attempts as a')
    .join('exams as e', 'e.id', 'a.exam_id')
    .join('courses as c', 'c.id', 'e.course_id')
    .join('users as u', 'u.id', 'a.student_id')
    .where('c.teacher_id', teacherId)
    .select('a.id', 'a.exam_id', 'a.status', 'a.identity_status', 'a.started_at', 'a.submitted_at', 'a.graded',
      'e.title as exam_title', 'e.mode', 'u.name as student_name', 'u.reg_no', 'u.email as student_email');
  if (examId) q.andWhere('a.exam_id', examId);
  const attempts = await q;
  if (!attempts.length) return [];
  const ids = attempts.map((a) => a.id);

  const chunks = [];
  for (let i = 0; i < ids.length; i += 500) chunks.push(ids.slice(i, i + 500));
  const flagRows = [];
  const appealRows = [];
  const eventRows = [];
  const noteRows = [];
  for (const part of chunks) {
    flagRows.push(...await db('flags').whereIn('attempt_id', part).whereNot('status', 'dismissed')
      .select('attempt_id', 'type', 'severity').count({ n: '*' }).groupBy('attempt_id', 'type', 'severity'));
    appealRows.push(...await db('appeals').whereIn('attempt_id', part).where('status', 'open')
      .select('attempt_id').count({ n: '*' }).groupBy('attempt_id'));
    noteRows.push(...await db('flags').whereIn('attempt_id', part).where('status', 'open').whereNotNull('student_note')
      .select('attempt_id').count({ n: '*' }).groupBy('attempt_id'));
    eventRows.push(...await db('attempt_events').whereIn('attempt_id', part).where('kind', 'disconnect')
      .select('attempt_id').count({ n: '*' }).sum({ ms: 'duration_ms' }).groupBy('attempt_id'));
  }

  const by = new Map(attempts.map((a) => [a.id, { ...a, graded: Boolean(a.graded), flags: { high: 0, medium: 0, low: 0 }, types: {}, low_summary: {}, appeals_open: 0, disconnects: 0, offline_ms: 0 }]));
  for (const f of flagRows) {
    const a = by.get(f.attempt_id);
    const n = Number(f.n);
    a.flags[f.severity] += n;
    a.types[f.type] = (a.types[f.type] || 0) + n;
    if (f.severity === 'low') a.low_summary[f.type] = (a.low_summary[f.type] || 0) + n;
  }
  for (const r of appealRows) by.get(r.attempt_id).appeals_open = Number(r.n);
  for (const r of noteRows) by.get(r.attempt_id).notes = Number(r.n);
  for (const r of eventRows) {
    const a = by.get(r.attempt_id);
    a.disconnects = Number(r.n);
    a.offline_ms = Number(r.ms) || 0;
  }

  const out = [];
  for (const a of by.values()) {
    const identityIssue = a.identity_status === 'unverified' || (a.types.identity_mismatch || 0) > 0;
    const reasons = [];
    if (a.appeals_open) reasons.push({ kind: 'appeal', text: `${a.appeals_open} open appeal${a.appeals_open > 1 ? 's' : ''}` });
    if (a.identity_status === 'unverified') reasons.push({ kind: 'identity', text: 'Started without a face match' });
    if (a.types.identity_mismatch) reasons.push({ kind: 'identity', text: `Face did not match ${a.types.identity_mismatch}×` });
    for (const [type, n] of Object.entries(a.types)) {
      if (type === 'identity_mismatch' || type === 'identity_unverified') continue;
      if (FLAGS[type]?.severity === 'low' && n < 3) continue;
      if (a.low_summary[type] === n && n < 5) continue; // only low flags of this type, not many
      reasons.push({ kind: 'flag', severity: FLAGS[type]?.severity || 'medium', text: `${FLAGS[type]?.label || type}${n > 1 ? ` ×${n}` : ''}` });
    }
    if (a.notes) reasons.push({ kind: 'note', text: `${a.notes} student note${a.notes > 1 ? 's' : ''} to read` });
    if (a.disconnects) reasons.push({ kind: 'connection', text: `Disconnected ${a.disconnects}× (${Math.round(a.offline_ms / 60000)} min)` });

    const risk = Math.round(
      a.flags.high * W.high + a.flags.medium * W.medium + Math.min(5, a.flags.low * W.low)
      + a.appeals_open * W.appeal + (identityIssue ? W.identity : 0) + Math.min(3, a.disconnects * W.disconnect),
    );
    const needsAttention = a.appeals_open > 0 || a.flags.high > 0 || identityIssue || a.flags.medium >= 3 || a.notes > 0;
    if (!needsAttention && !includeAll) continue;
    out.push({
      ...a,
      risk,
      needs_attention: needsAttention,
      reasons,
      low_summary: Object.entries(a.low_summary).map(([type, n]) => ({ type, label: FLAGS[type]?.label || type, n })).sort((x, y) => y.n - x.n),
      types: undefined,
    });
  }
  out.sort((x, y) => (y.appeals_open > 0) - (x.appeals_open > 0) || y.risk - x.risk || (y.started_at || 0) - (x.started_at || 0));
  return out;
}
