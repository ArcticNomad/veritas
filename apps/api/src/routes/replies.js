import { Router } from 'express';
import { z } from 'zod';
import { db, insertId, now } from '../db/index.js';
import { ah, parse, HttpError } from '../lib/http.js';
import { requireAuth, requireRole } from '../lib/auth.js';

/** A teacher's saved replies, reused for flag reviews, help requests and appeals. */
const r = Router();
r.use(requireAuth, requireRole('teacher'));

const DEFAULTS = [
  'Noted — no penalty. This was a known issue during the exam.',
  'Thanks for explaining. The flag has been dismissed.',
  'Reviewed: the flag stands. You can appeal once results are released.',
  'Please re-read the question; it is correct as written.',
  'Refresh the page — your answers are saved automatically.',
];

r.get('/', ah(async (req, res) => {
  let rows = await db('saved_replies').where({ teacher_id: req.user.id }).orderBy('created_at');
  if (!rows.length) {
    const t = now();
    for (const [i, body] of DEFAULTS.entries()) await db('saved_replies').insert({ teacher_id: req.user.id, body, created_at: t + i });
    rows = await db('saved_replies').where({ teacher_id: req.user.id }).orderBy('created_at');
  }
  res.json({ replies: rows });
}));

r.post('/', ah(async (req, res) => {
  const { body } = parse(z.object({ body: z.string().trim().min(2).max(1000) }), req.body);
  const count = Number((await db('saved_replies').where({ teacher_id: req.user.id }).count({ n: '*' }).first()).n);
  if (count >= 50) throw new HttpError(400, 'You can keep up to 50 saved replies');
  const id = await insertId('saved_replies', { teacher_id: req.user.id, body, created_at: now() });
  res.status(201).json({ reply: { id, body } });
}));

r.delete('/:id', ah(async (req, res) => {
  const n = await db('saved_replies').where({ id: req.params.id, teacher_id: req.user.id }).del();
  if (!n) throw new HttpError(404, 'Not found');
  res.json({ ok: true });
}));

export default r;
