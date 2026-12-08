import { Server } from 'socket.io';
import * as cookieLib from 'cookie';
const parseCookie = cookieLib.parse || cookieLib.parseCookie || cookieLib.default?.parse;
import { createAdapter } from '@socket.io/redis-adapter';
import { createClient } from 'redis';
import { config } from './config.js';
import { db, now } from './db/index.js';
import { COOKIE, userFromToken } from './lib/auth.js';
import { appealForUser, attemptForUser, ownExam } from './lib/access.js';
import { rt, rooms } from './lib/realtime.js';
import { noteReconnect, OFFLINE_AFTER_MS } from './lib/attemptLogic.js';
import { registerCameraView } from './lib/camview.js';

/** A student's client was heard from: log the gap if they were offline, then mark seen. */
async function touchAttempt(attemptId, t) {
  const a = await db('attempts').where({ id: attemptId }).first();
  if (!a) return;
  if (a.status === 'in_progress' && a.last_seen_at && t - a.last_seen_at > OFFLINE_AFTER_MS) {
    await noteReconnect(a, t);
  } else {
    await db('attempts').where({ id: attemptId }).update({ last_seen_at: t });
  }
}

export async function attachSocket(httpServer) {
  const io = new Server(httpServer, {
    cors: { origin: [config.webOrigin, ...config.extraOrigins], credentials: true },
    maxHttpBufferSize: 64 * 1024,
    pingInterval: 20000,
    pingTimeout: 25000,
  });

  if (config.redisUrl) {
    // Horizontal scaling: every API node shares rooms/events through Redis pub/sub.
    const pub = createClient({ url: config.redisUrl });
    const sub = pub.duplicate();
    await Promise.all([pub.connect(), sub.connect()]);
    io.adapter(createAdapter(pub, sub));
    console.log('Socket.IO using Redis adapter');
  }

  io.use(async (socket, next) => {
    const cookies = parseCookie(socket.handshake.headers.cookie || '');
    const user = await userFromToken(cookies[COOKIE]).catch(() => null);
    if (!user) return next(new Error('unauthorized'));
    socket.data.user = user;
    next();
  });

  const safe = (fn) => async (payload, ack) => {
    try {
      const out = await fn(payload || {});
      if (typeof ack === 'function') ack({ ok: true, ...(out || {}) });
    } catch (e) {
      if (typeof ack === 'function') ack({ ok: false, error: e.message || 'error' });
    }
  };

  io.on('connection', (socket) => {
    const user = socket.data.user;
    socket.join(rooms.user(user.id));

    // teacher: watch an exam live
    socket.on('monitor:join', safe(async ({ examId }) => {
      if (user.role !== 'teacher') throw new Error('forbidden');
      await ownExam(user.id, examId);
      socket.join(rooms.monitor(examId));
    }));
    socket.on('monitor:leave', safe(async ({ examId }) => { socket.leave(rooms.monitor(examId)); }));

    // student (taking) or teacher (reviewing) joins an attempt room
    socket.on('attempt:join', safe(async ({ attemptId }) => {
      const a = await attemptForUser(user, attemptId);
      socket.join(rooms.attempt(a.id));
      if (user.role === 'student') {
        socket.data.attemptId = a.id;
        socket.data.examId = a.exam_id;
        socket.join(rooms.exam(a.exam_id)); // announcements
        await touchAttempt(a.id, now());
        io.to(rooms.monitor(a.exam_id)).emit('monitor:presence', { id: a.id, online: true, at: now() });
      }
    }));

    socket.on('attempt:heartbeat', safe(async ({ attemptId, status }) => {
      if (user.role !== 'student' || socket.data.attemptId !== Number(attemptId)) throw new Error('forbidden');
      const t = now();
      await touchAttempt(Number(attemptId), t);
      io.to(rooms.monitor(socket.data.examId)).emit('monitor:heartbeat', {
        id: Number(attemptId), at: t,
        // lightweight live status: face count, posture ok, fullscreen, etc. (no video leaves the browser)
        status: status && typeof status === 'object' ? Object.fromEntries(Object.entries(status).slice(0, 10)) : null,
      });
    }));

    // appeal thread (chat + voice signaling)
    socket.on('appeal:join', safe(async ({ appealId }) => {
      const ap = await appealForUser(user, appealId);
      socket.join(rooms.appeal(ap.id));
      socket.to(rooms.appeal(ap.id)).emit('appeal:presence', { appealId: ap.id, user: { id: user.id, name: user.name, role: user.role }, online: true });
      const peers = await io.in(rooms.appeal(ap.id)).fetchSockets();
      return { peers: peers.filter((s) => s.id !== socket.id).map((s) => ({ id: s.data.user.id, name: s.data.user.name, role: s.data.user.role })) };
    }));
    socket.on('appeal:leave', safe(async ({ appealId }) => {
      socket.leave(rooms.appeal(appealId));
      socket.to(rooms.appeal(appealId)).emit('appeal:presence', { appealId, user: { id: user.id, name: user.name, role: user.role }, online: false });
    }));
    socket.on('appeal:typing', safe(async ({ appealId }) => {
      if (!socket.rooms.has(rooms.appeal(appealId))) throw new Error('join first');
      socket.to(rooms.appeal(appealId)).emit('appeal:typing', { appealId, name: user.name });
    }));

    // WebRTC voice: relay offer/answer/ICE/hangup between the two parties of an appeal
    socket.on('rtc:signal', safe(async ({ appealId, kind, data }) => {
      if (!socket.rooms.has(rooms.appeal(appealId))) throw new Error('join first');
      if (!['ring', 'accept', 'decline', 'offer', 'answer', 'ice', 'hangup'].includes(kind)) throw new Error('bad signal');
      // only instructors start calls — students reach the teacher by text, so a busy exam doesn't become a call queue
      if (kind === 'ring' && user.role !== 'teacher') throw new Error('Only your instructor can start a call');
      const size = JSON.stringify(data || {}).length;
      if (size > 32 * 1024) throw new Error('signal too large');
      socket.to(rooms.appeal(appealId)).emit('rtc:signal', { appealId, kind, data, from: { id: user.id, name: user.name, role: user.role } });
      if (kind === 'ring') {
        // also alert the other party wherever they are in the app
        const ap = await appealForUser(user, appealId);
        const other = user.role === 'teacher' ? ap.student_id : ap.teacher_id;
        io.to(rooms.user(other)).emit('call:incoming', { appealId: ap.id, from: { id: user.id, name: user.name, role: user.role } });
      }
    }));

    registerCameraView(io, socket, safe);

    socket.on('disconnecting', () => {
      for (const room of socket.rooms) {
        if (room.startsWith('appeal:')) {
          socket.to(room).emit('appeal:presence', { appealId: Number(room.split(':')[1]), user: { id: user.id, name: user.name, role: user.role }, online: false });
          socket.to(room).emit('rtc:signal', { appealId: Number(room.split(':')[1]), kind: 'hangup', data: { reason: 'disconnected' }, from: { id: user.id, name: user.name, role: user.role } });
        }
      }
      if (socket.data.attemptId) {
        io.to(rooms.monitor(socket.data.examId)).emit('monitor:presence', { id: socket.data.attemptId, online: false, at: now() });
      }
    });
  });

  rt.io = io;
  return io;
}
