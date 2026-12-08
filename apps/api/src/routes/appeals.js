import { Router } from 'express';
import { z } from 'zod';
import { db, insertId, now, parseJson } from '../db/index.js';
import { ah, parse, HttpError } from '../lib/http.js';
import { requireAuth, requireRole } from '../lib/auth.js';
import { appealForUser, attemptForUser } from '../lib/access.js';
import { emit, notify, rooms } from '../lib/realtime.js';
import { FLAG_RULES } from '../lib/flagRules.js';
import { audit } from '../lib/audit.js';
import { appealWindow } from '../lib/comms.js';

const r = Router();
r.use(requireAuth);

export async function addMessage(appealId, senderId, body, kind = 'text') {
  const row = { appeal_id: appealId, sender_id: senderId, body, kind, created_at: now() };
  const id = await insertId('appeal_messages', row);
  const sender = await db('users').where({ id: senderId }).first();
  const msg = { id, ...row, sender_name: sender?.name, sender_role: sender?.role };
  emit(rooms.appeal(appealId), 'appeal:message', msg);
  return msg;
}

async function appealDetail(id) {
  const ap = await db('appeals as ap')
    .join('flags as f', 'f.id', 'ap.flag_id')
    .join('attempts as a', 'a.id', 'ap.attempt_id')
    .join('exams as e', 'e.id', 'a.exam_id')
    .join('users as u', 'u.id', 'ap.student_id')
    .where('ap.id', id)
    .select(
      'ap.*', 'u.name as student_name', 'u.email as student_email',
      'e.id as exam_id', 'e.title as exam_title', 'a.status as attempt_status',
      'f.type as flag_type', 'f.severity as flag_severity', 'f.explanation as flag_explanation',
      'f.occurred_at as flag_occurred_at', 'f.occurrence as flag_occurrence', 'f.repeated as flag_repeated',
      'f.confidence as flag_confidence', 'f.details as flag_details', 'f.status as flag_status', 'f.snapshot_path',
      'f.student_note as flag_note', 'f.review_note as flag_review_note',
    )
    .first();
  if (!ap) return null;
  return {
    ...ap,
    flag_label: FLAG_RULES[ap.flag_type]?.label || ap.flag_type,
    flag_details: parseJson(ap.flag_details, {}),
    flag_repeated: Boolean(ap.flag_repeated),
    has_snapshot: Boolean(ap.snapshot_path),
    snapshot_path: undefined,
  };
}

// student files an appeal against a flag
r.post('/flags/:flagId', requireRole('student'), ah(async (req, res) => {
  const flag = await db('flags').where({ id: req.params.flagId }).first();
  if (!flag) throw new HttpError(404, 'Flag not found');
  const attempt = await attemptForUser(req.user, flag.attempt_id);
  const { reason } = parse(z.object({ reason: z.string().trim().min(5).max(2000) }), req.body);
  if (await db('appeals').where({ flag_id: flag.id }).first()) throw new HttpError(409, 'This flag has already been appealed');
  const exam = await db('exams').where({ id: attempt.exam_id }).first();
  const win = appealWindow(flag, attempt, exam);
  if (!win.ok) throw new HttpError(409, win.reason);

  const id = await insertId('appeals', {
    flag_id: flag.id, attempt_id: attempt.id, student_id: req.user.id, reason, status: 'open', created_at: now(),
  });
  await db('flags').where({ id: flag.id }).update({ status: 'appealed' });
  await addMessage(id, req.user.id, reason, 'text');
  await addMessage(id, req.user.id, `Appeal opened for flag "${FLAG_RULES[flag.type]?.label || flag.type}" (${flag.severity}).`, 'system');

  const detail = await appealDetail(id);
  emit(rooms.user(attempt.teacher_id), 'appeal:new', detail);
  emit(rooms.monitor(attempt.exam_id), 'monitor:appeal', { id, attempt_id: attempt.id, flag_id: flag.id, status: 'open', student_name: req.user.name });
  await notify(attempt.teacher_id, {
    type: 'appeal',
    title: `Appeal from ${req.user.name}`,
    body: `${detail.flag_label} · ${exam.title}${['in_progress', 'uploading'].includes(attempt.status) ? ' · exam in progress' : ''}`,
    link: `/teacher/appeals/${id}`,
  });
  res.status(201).json({ appeal: detail });
}));

r.get('/', ah(async (req, res) => {
  const q = db('appeals as ap')
    .join('flags as f', 'f.id', 'ap.flag_id')
    .join('attempts as a', 'a.id', 'ap.attempt_id')
    .join('exams as e', 'e.id', 'a.exam_id')
    .join('courses as c', 'c.id', 'e.course_id')
    .join('users as u', 'u.id', 'ap.student_id')
    .select(
      'ap.*', 'u.name as student_name', 'e.title as exam_title', 'e.id as exam_id', 'a.status as attempt_status',
      'f.type as flag_type', 'f.severity as flag_severity',
      db.raw('(select count(*) from appeal_messages m where m.appeal_id = ap.id) as message_count'),
    )
    .orderBy('ap.created_at', 'desc');
  if (req.user.role === 'teacher') q.where('c.teacher_id', req.user.id);
  else q.where('ap.student_id', req.user.id);
  if (req.query.status) q.andWhere('ap.status', req.query.status);
  if (req.query.examId) q.andWhere('e.id', req.query.examId);
  const rows = await q;
  res.json({ appeals: rows.map((x) => ({ ...x, flag_label: FLAG_RULES[x.flag_type]?.label || x.flag_type, message_count: Number(x.message_count) })) });
}));

r.get('/:id', ah(async (req, res) => {
  await appealForUser(req.user, req.params.id);
  const detail = await appealDetail(req.params.id);
  const messages = await db('appeal_messages as m')
    .join('users as u', 'u.id', 'm.sender_id')
    .where('m.appeal_id', req.params.id)
    .select('m.*', 'u.name as sender_name', 'u.role as sender_role')
    .orderBy('m.created_at');
  res.json({ appeal: detail, messages });
}));

r.post('/:id/messages', ah(async (req, res) => {
  const ap = await appealForUser(req.user, req.params.id);
  const { body } = parse(z.object({ body: z.string().trim().min(1).max(2000) }), req.body);
  const msg = await addMessage(ap.id, req.user.id, body);
  const other = req.user.role === 'teacher' ? ap.student_id : ap.teacher_id;
  // notify the other party only if they're not currently viewing the thread
  emit(rooms.user(other), 'appeal:ping', { appeal_id: ap.id, from: req.user.name, body: body.slice(0, 140) });
  res.status(201).json({ message: msg });
}));

r.post('/:id/resolve', requireRole('teacher'), ah(async (req, res) => {
  const ap = await appealForUser(req.user, req.params.id);
  if (ap.status !== 'open') throw new HttpError(409, 'Appeal already resolved');
  const { decision, note } = parse(z.object({ decision: z.enum(['accepted', 'rejected']), note: z.string().trim().max(2000).optional().default('') }), req.body);
  const t = now();
  await db('appeals').where({ id: ap.id }).update({ status: decision, resolution_note: note, resolved_by: req.user.id, resolved_at: t });
  await db('flags').where({ id: ap.flag_id }).update({ status: decision === 'accepted' ? 'dismissed' : 'upheld' });
  await audit({ req, action: 'appeal.resolved', targetType: 'appeal', targetId: ap.id, meta: { decision } });
  await addMessage(ap.id, req.user.id, `Appeal ${decision === 'accepted' ? 'ACCEPTED — the flag was dismissed' : 'REJECTED — the flag stands'}${note ? `: ${note}` : '.'}`, 'system');
  const detail = await appealDetail(ap.id);
  emit(rooms.appeal(ap.id), 'appeal:resolved', detail);
  emit(rooms.attempt(ap.attempt_id), 'appeal:resolved', detail);
  emit(rooms.monitor(ap.exam_id), 'monitor:appeal', { id: ap.id, attempt_id: ap.attempt_id, flag_id: ap.flag_id, status: decision });
  await notify(ap.student_id, {
    type: 'appeal_resolved',
    title: `Your appeal was ${decision}`,
    body: `${detail.flag_label} · ${detail.exam_title}`,
    link: `/student/appeals/${ap.id}`,
  });
  res.json({ appeal: detail });
}));

export default r;
