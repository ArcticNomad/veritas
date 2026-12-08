import { Router } from 'express';
import { db, now } from '../db/index.js';
import { ah } from '../lib/http.js';
import { requireAuth } from '../lib/auth.js';

const r = Router();
r.use(requireAuth);

r.get('/', ah(async (req, res) => {
  const items = await db('notifications').where({ user_id: req.user.id }).orderBy('created_at', 'desc').limit(50);
  const unread = Number((await db('notifications').where({ user_id: req.user.id }).whereNull('read_at').count({ n: '*' }).first()).n);
  res.json({ notifications: items, unread });
}));

r.post('/read-all', ah(async (req, res) => {
  await db('notifications').where({ user_id: req.user.id }).whereNull('read_at').update({ read_at: now() });
  res.json({ ok: true });
}));

r.post('/:id/read', ah(async (req, res) => {
  await db('notifications').where({ id: req.params.id, user_id: req.user.id }).update({ read_at: now() });
  res.json({ ok: true });
}));

export default r;
