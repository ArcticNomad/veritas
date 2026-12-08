import { db } from '../db/index.js';

/** Per-attempt rows with flag / appeal counts for monitor + report screens. */
export async function attemptSummaries(examId) {
  const rows = await db('attempts as a')
    .join('users as u', 'u.id', 'a.student_id')
    .where('a.exam_id', examId)
    .select(
      'a.*', 'u.name as student_name', 'u.email as student_email', 'u.reg_no',
      db.raw('(select count(*) from flags f where f.attempt_id = a.id) as flag_total'),
      db.raw(`(select count(*) from flags f where f.attempt_id = a.id and f.severity = 'high' and f.status <> 'dismissed') as flag_high`),
      db.raw(`(select count(*) from flags f where f.attempt_id = a.id and f.severity = 'medium' and f.status <> 'dismissed') as flag_medium`),
      db.raw(`(select count(*) from flags f where f.attempt_id = a.id and f.severity = 'low' and f.status <> 'dismissed') as flag_low`),
      db.raw('(select count(*) from appeals ap where ap.attempt_id = a.id) as appeal_total'),
      db.raw(`(select count(*) from appeals ap where ap.attempt_id = a.id and ap.status = 'open') as appeal_open`),
      db.raw(`(select count(*) from appeals ap where ap.attempt_id = a.id and ap.status = 'accepted') as appeal_accepted`),
      db.raw('(select count(*) from scans s where s.attempt_id = a.id) as scan_count'),
    )
    .orderBy('u.name');
  const num = ['flag_total', 'flag_high', 'flag_medium', 'flag_low', 'appeal_total', 'appeal_open', 'appeal_accepted', 'scan_count'];
  return rows.map((r) => {
    const o = { ...r, graded: Boolean(r.graded) };
    for (const k of num) o[k] = Number(r[k]);
    // Integrity score: transparent, simple — starts at 100, deducts per upheld/open flag by severity.
    o.integrity = Math.max(0, 100 - o.flag_high * 15 - o.flag_medium * 6 - o.flag_low * 2);
    return o;
  });
}
