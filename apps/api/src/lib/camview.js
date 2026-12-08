/**
 * Live camera check-in: a teacher views ONE student's webcam during an exam.
 *  - only for attempts in progress, only if the exam allows it (setting shown to students in the lobby)
 *  - the student's screen shows that they are being viewed, the whole time
 *  - peer-to-peer WebRTC, video only; nothing passes through or is stored on the server
 *  - auto-stops after CAMERA_VIEW_SEC; every view is logged (attempt timeline + audit log)
 * Signalling: the student's browser makes the offer; the teacher's browser answers.
 */
import { db, insertId, now, parseJson } from '../db/index.js';
import { audit } from './audit.js';
import { config } from '../config.js';
import { rooms } from './realtime.js';

export const viewRoom = (id) => `camview:${id}`;
const timers = new Map(); // viewId -> timeout (best effort on the node that started it)

async function activeView(viewId) {
  return db('attempt_events').where({ id: viewId, kind: 'camera_view' }).whereNull('ended_at').first();
}

export async function endView(io, viewId, reason = 'stopped') {
  clearTimeout(timers.get(viewId));
  timers.delete(viewId);
  const v = await activeView(viewId);
  if (!v) return;
  const t = now();
  await db('attempt_events').where({ id: v.id }).whereNull('ended_at').update({ ended_at: t, duration_ms: t - v.started_at, details: JSON.stringify({ ...parseJson(v.details, {}), reason }) });
  const payload = { viewId: v.id, reason };
  io.to(viewRoom(v.id)).emit('cam:stop', payload);
  io.to(rooms.attempt(v.attempt_id)).emit('cam:stop', payload);
}

export function registerCameraView(io, socket, safe) {
  const user = socket.data.user;

  // teacher starts a check-in
  socket.on('cam:request', safe(async ({ attemptId }) => {
    if (user.role !== 'teacher') throw new Error('forbidden');
    const a = await db('attempts as a').join('exams as e', 'e.id', 'a.exam_id').join('courses as c', 'c.id', 'e.course_id')
      .join('users as u', 'u.id', 'a.student_id')
      .where('a.id', attemptId).select('a.*', 'e.settings', 'c.teacher_id', 'u.name as student_name').first();
    if (!a || a.teacher_id !== user.id) throw new Error('Attempt not found');
    if (a.status !== 'in_progress') throw new Error('Camera check-ins are only possible while the student is writing');
    if (!parseJson(a.settings, {}).allowCameraView) throw new Error('Camera check-ins are turned off for this exam (Proctoring settings)');
    // one viewer at a time per attempt
    const busy = await db('attempt_events').where({ attempt_id: a.id, kind: 'camera_view' }).whereNull('ended_at').first();
    if (busy) {
      if (now() - busy.started_at < config.cameraViewSec * 1000 + 10000) throw new Error('Someone is already viewing this camera');
      await endView(io, busy.id, 'expired');
    }
    // exactly one of the student's tabs answers (the most recently joined one)
    const sockets = (await io.in(rooms.attempt(a.id)).fetchSockets()).filter((s) => s.data.user?.role === 'student');
    if (!sockets.length) throw new Error('The student is not connected right now');
    const target = sockets[sockets.length - 1];
    const startedAt = now();
    const viewId = await insertId('attempt_events', {
      attempt_id: a.id, kind: 'camera_view', started_at: startedAt, credited_ms: 0,
      details: JSON.stringify({ teacher_id: user.id, teacher_name: user.name, student_socket: target.id }),
    });
    // two requests racing: the older view wins, the newer one backs out
    const active = await db('attempt_events').where({ attempt_id: a.id, kind: 'camera_view' }).whereNull('ended_at').orderBy('id');
    if (active.length > 1 && active[0].id !== viewId) {
      await db('attempt_events').where({ id: viewId }).update({ ended_at: startedAt, duration_ms: 0, details: JSON.stringify({ teacher_id: user.id, reason: 'duplicate' }) });
      throw new Error('Someone is already viewing this camera');
    }
    socket.join(viewRoom(viewId));
    io.to(target.id).emit('cam:request', { viewId, attemptId: a.id, from: user.name, seconds: config.cameraViewSec });
    timers.set(viewId, setTimeout(() => endView(io, viewId, 'time_limit').catch(() => {}), config.cameraViewSec * 1000));
    await audit({ actor: user, action: 'camera.viewed', targetType: 'attempt', targetId: a.id, meta: { viewId, student: a.student_name } });
    return { viewId, seconds: config.cameraViewSec };
  }));

  // relay offer/answer/ICE between the two browsers
  socket.on('cam:signal', safe(async ({ viewId, kind, data }) => {
    if (!['offer', 'answer', 'ice', 'unavailable'].includes(kind)) throw new Error('bad signal');
    if (JSON.stringify(data || {}).length > 32 * 1024) throw new Error('signal too large');
    const v = await activeView(viewId);
    if (!v) throw new Error('This camera check-in has ended');
    const studentSocket = parseJson(v.details, {}).student_socket;
    if (user.role === 'student') {
      if (socket.data.attemptId !== v.attempt_id || (studentSocket && socket.id !== studentSocket)) throw new Error('forbidden');
      io.to(viewRoom(v.id)).emit('cam:signal', { viewId: v.id, kind, data });
    } else {
      if (!socket.rooms.has(viewRoom(v.id))) throw new Error('forbidden');
      io.to(studentSocket || rooms.attempt(v.attempt_id)).emit('cam:signal', { viewId: v.id, kind, data });
    }
  }));

  socket.on('cam:stop', safe(async ({ viewId }) => {
    const v = await activeView(viewId);
    if (!v) return;
    const mine = user.role === 'student' ? socket.data.attemptId === v.attempt_id : socket.rooms.has(viewRoom(v.id));
    if (!mine) throw new Error('forbidden');
    await endView(io, v.id, user.role === 'student' ? 'student_left' : 'stopped');
  }));

  // a viewer closing the tab ends their check-ins; a student disconnecting ends views of their attempt
  socket.on('disconnecting', () => {
    for (const room of socket.rooms) {
      if (room.startsWith('camview:')) endView(io, Number(room.slice(8)), 'viewer_left').catch(() => {});
    }
    if (socket.data.attemptId) {
      db('attempt_events').where({ attempt_id: socket.data.attemptId, kind: 'camera_view' }).whereNull('ended_at').pluck('id')
        .then((ids) => ids.forEach((id) => endView(io, id, 'student_offline').catch(() => {}))).catch(() => {});
    }
  });
}
