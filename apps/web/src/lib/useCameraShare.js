import { useCallback, useEffect, useRef, useState } from 'react';
import { getSocket } from './socket.js';
import { getIceServers } from './ice.js';
import { useSocketEvent } from './hooks.js';

/**
 * Student side of a live camera check-in. When the instructor requests a view, this sends the
 * (already running) proctoring camera track peer-to-peer — video only, never recorded — and exposes
 * `viewing` so the exam room can show "Your instructor is viewing your camera".
 */
export function useCameraShare({ attemptId, streamRef, active }) {
  const [viewing, setViewing] = useState(null); // { viewId, from, until }
  const pcRef = useRef(null);
  const viewRef = useRef(null);
  const iceQueue = useRef([]);

  const send = (kind, data) => viewRef.current && getSocket().emit('cam:signal', { viewId: viewRef.current, kind, data });

  const stop = useCallback((notify = false) => {
    if (notify && viewRef.current) getSocket().emit('cam:stop', { viewId: viewRef.current });
    pcRef.current?.close();
    pcRef.current = null;
    viewRef.current = null;
    iceQueue.current = [];
    setViewing(null);
  }, []);

  useSocketEvent('cam:request', async (r) => {
    if (r.attemptId !== attemptId) return;
    if (viewRef.current === r.viewId) return; // duplicate delivery
    stop();
    viewRef.current = r.viewId;
    setViewing({ viewId: r.viewId, from: r.from, until: Date.now() + r.seconds * 1000 });
    const track = streamRef.current?.getVideoTracks?.()[0];
    if (!active || !track || track.readyState !== 'live') { send('unavailable', { reason: 'camera not available' }); return; }
    const iceServers = await getIceServers();
    if (viewRef.current !== r.viewId) return; // a newer request (or a stop) arrived meanwhile
    const pc = new RTCPeerConnection({ iceServers });
    pcRef.current = pc;
    pc.addTrack(track, streamRef.current); // shares the proctoring stream; closing the connection does not stop the camera
    pc.onicecandidate = (e) => e.candidate && send('ice', e.candidate.toJSON());
    pc.onconnectionstatechange = () => { if (['failed', 'closed'].includes(pc.connectionState) && pcRef.current === pc) stop(true); };
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    if (pcRef.current !== pc) { pc.close(); return; }
    send('offer', { sdp: offer.sdp, type: offer.type });
  });

  useSocketEvent('cam:signal', async (s) => {
    if (s.viewId !== viewRef.current || !pcRef.current) return;
    const pc = pcRef.current;
    try {
      if (s.kind === 'answer') {
        await pc.setRemoteDescription(s.data);
        for (const c of iceQueue.current.splice(0)) await pc.addIceCandidate(c).catch(() => {});
      }
      if (s.kind === 'ice') {
        if (!pc.remoteDescription) iceQueue.current.push(s.data);
        else await pc.addIceCandidate(s.data).catch(() => {});
      }
    } catch { /* ignore late signals */ }
  });

  useSocketEvent('cam:stop', (s) => { if (s.viewId === viewRef.current) stop(); });

  // the attempt ended or proctoring stopped
  useEffect(() => { if (!active && viewRef.current) stop(true); }, [active, stop]);
  useEffect(() => () => stop(true), [stop]);

  return viewing;
}
