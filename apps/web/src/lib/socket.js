import { io } from 'socket.io-client';
import { API_ORIGIN } from './api.js';

let socket = null;

export function getSocket() {
  if (!socket) {
    socket = io(API_ORIGIN || undefined, { withCredentials: true, transports: ['websocket', 'polling'], autoConnect: true });
  }
  return socket;
}

export function resetSocket() {
  if (socket) {
    socket.disconnect();
    socket = null;
  }
}

/** emit with ack → Promise */
export function emitAck(event, payload) {
  return new Promise((resolve, reject) => {
    getSocket().timeout(8000).emit(event, payload, (err, res) => {
      if (err) return reject(new Error('Realtime server did not respond'));
      if (!res?.ok) return reject(new Error(res?.error || 'Realtime error'));
      resolve(res);
    });
  });
}
