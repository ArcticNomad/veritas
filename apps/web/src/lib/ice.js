import { api } from './api.js';

let cached = null;
let at = 0;

/** STUN + short-lived TURN credentials from the API (cached 10 min); falls back to VITE_ICE_SERVERS / public STUN. */
export async function getIceServers() {
  if (cached && Date.now() - at < 10 * 60000) return cached;
  try {
    const d = await api.get('/rtc/ice');
    if (Array.isArray(d.iceServers) && d.iceServers.length) {
      cached = d.iceServers;
      at = Date.now();
      return cached;
    }
  } catch { /* fall back */ }
  try {
    if (import.meta.env.VITE_ICE_SERVERS) return JSON.parse(import.meta.env.VITE_ICE_SERVERS);
  } catch { /* ignore */ }
  return [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }];
}
