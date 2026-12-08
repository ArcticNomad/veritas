import { db, insertId, now } from '../db/index.js';

/** Holder for the Socket.IO server so routes can emit without circular imports. */
export const rt = { io: null };

export const rooms = {
  user: (id) => `user:${id}`,
  monitor: (examId) => `monitor:${examId}`,
  attempt: (id) => `attempt:${id}`,
  exam: (id) => `exam:${id}`, // every student currently writing this exam
  appeal: (id) => `appeal:${id}`,
};

export function emit(room, event, payload) {
  rt.io?.to(room).emit(event, payload);
}

export async function notify(userId, { type, title, body = '', link = '' }) {
  const row = { user_id: userId, type, title, body, link, created_at: now() };
  const id = await insertId('notifications', row);
  emit(rooms.user(userId), 'notification', { id, ...row, read_at: null });
  return id;
}
