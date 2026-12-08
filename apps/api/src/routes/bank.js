import { Router } from 'express';
import { z } from 'zod';
import { db, now, parseJson } from '../db/index.js';
import { ah, parse, HttpError } from '../lib/http.js';
import { requireAuth, requireRole } from '../lib/auth.js';

/** A teacher's personal question bank: reuse questions across exams, sections and semesters. */
const r = Router();
r.use(requireAuth, requireRole('teacher'));

const serialize = (q) => ({
  id: q.id,
  type: q.type,
  text: q.text,
  options: parseJson(q.options, []),
  correct_option: q.correct_option,
  marks: q.marks,
  rubric: parseJson(q.rubric, null),
  tags: q.tags || '',
  source: q.source || '',
  created_at: q.created_at,
});

r.get('/', ah(async (req, res) => {
  const q = db('question_bank').where({ teacher_id: req.user.id });
  if (req.query.type && ['mcq', 'short', 'long'].includes(req.query.type)) q.andWhere('type', req.query.type);
  const term = String(req.query.q || '').trim().slice(0, 100);
  if (term) {
    const like = `%${term.replace(/[%_\\]/g, (m) => `\\${m}`)}%`;
    q.andWhere((w) => w.whereRaw('lower(text) like lower(?)', [like]).orWhereRaw('lower(tags) like lower(?)', [like]).orWhereRaw('lower(source) like lower(?)', [like]));
  }
  const rows = await q.orderBy('created_at', 'desc').limit(500);
  res.json({ questions: rows.map(serialize) });
}));

const itemSchema = z.object({
  type: z.enum(['mcq', 'short', 'long']),
  text: z.string().trim().min(1).max(10000),
  options: z.array(z.string().trim().min(1).max(1000)).max(10).optional().default([]),
  correct_option: z.number().int().min(0).max(9).nullable().optional(),
  marks: z.number().min(0).max(1000),
  rubric: z.any().optional(),
  tags: z.string().trim().max(300).optional().default(''),
});

r.post('/', ah(async (req, res) => {
  const { questions, source } = parse(z.object({ questions: z.array(itemSchema).min(1).max(300), source: z.string().max(300).optional().default('') }), req.body);
  const t = now();
  const existing = new Set((await db('question_bank').where({ teacher_id: req.user.id }).pluck('text')).map((x) => x.trim()));
  let added = 0;
  for (const q of questions) {
    if (existing.has(q.text.trim())) continue; // already banked
    await db('question_bank').insert({
      teacher_id: req.user.id,
      type: q.type,
      text: q.text,
      options: JSON.stringify(q.type === 'mcq' ? q.options : []),
      correct_option: q.type === 'mcq' ? q.correct_option ?? null : null,
      marks: q.marks,
      rubric: q.rubric ? JSON.stringify(q.rubric) : null,
      tags: q.tags,
      source,
      created_at: t,
    });
    existing.add(q.text.trim());
    added++;
  }
  res.status(201).json({ added, skipped: questions.length - added });
}));

r.put('/:id', ah(async (req, res) => {
  const row = await db('question_bank').where({ id: req.params.id, teacher_id: req.user.id }).first();
  if (!row) throw new HttpError(404, 'Not found');
  const { tags } = parse(z.object({ tags: z.string().trim().max(300) }), req.body);
  await db('question_bank').where({ id: row.id }).update({ tags });
  res.json({ question: serialize({ ...row, tags }) });
}));

r.delete('/:id', ah(async (req, res) => {
  const n = await db('question_bank').where({ id: req.params.id, teacher_id: req.user.id }).del();
  if (!n) throw new HttpError(404, 'Not found');
  res.json({ ok: true });
}));

export default r;
