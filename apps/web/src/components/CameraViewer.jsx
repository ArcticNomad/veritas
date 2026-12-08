import { useEffect, useRef, useState } from 'react';
import { Video, VideoOff, Loader2, X, EyeOff } from 'lucide-react';
import { emitAck, getSocket } from '../lib/socket.js';
import { getIceServers } from '../lib/ice.js';
import { useNow, useSocketEvent } from '../lib/hooks.js';
import { clock } from '@veritas/ui';

const REASONS = {
  time_limit: 'The 2-minute check-in ended.',
  attempt_ended: 'The student’s attempt ended.',
  student_offline: 'The student went offline.',
  student_left: 'The student’s camera stopped.',
  expired: 'The check-in expired.',
};

/**
 * Teacher side of a live camera check-in for ONE student. Peer-to-peer, video only, never recorded,
 * time-limited, and the student sees a "being viewed" badge the whole time. Every view is logged.
 */
export default function CameraViewer({ attempt, onClose }) {
  const now = useNow(500);
  const videoRef = useRef(null);
  const pcRef = useRef(null);
  const viewRef = useRef(null);
  const early = useRef([]); // signals that arrive before our request is acknowledged
  const iceQueue = useRef([]); // candidates that arrive before the remote description is set
  const chain = useRef(Promise.resolve()); // handle signals strictly in order
  const [state, setState] = useState('requesting'); // requesting | connecting | live | ended | failed
  const [until, setUntil] = useState(null);
  const [msg, setMsg] = useState('');

  const finish = (reason, failed = false) => {
    pcRef.current?.close();
    pcRef.current = null;
    setState(failed ? 'failed' : 'ended');
    setMsg(reason);
  };

  const started = useRef(false);
  const alive = useRef(true);
  const stopNow = () => {
    if (viewRef.current) getSocket().emit('cam:stop', { viewId: viewRef.current });
    viewRef.current = null;
    pcRef.current?.close();
    pcRef.current = null;
  };
  useEffect(() => {
    alive.current = true;
    // request exactly once, even when React (dev StrictMode) runs effects twice
    if (!started.current) {
      started.current = true;
      emitAck('cam:request', { attemptId: attempt.id })
      .then((r) => {
        viewRef.current = r.viewId;
        if (!alive.current) { stopNow(); return; }
        setUntil(Date.now() + r.seconds * 1000);
        setState('connecting');
        const pending = early.current.filter((s) => s.viewId === r.viewId);
        early.current = [];
        pending.forEach((s) => { chain.current = chain.current.then(() => handle(s)); });
      })
      .catch((e) => alive.current && finish(e.message, true));
    }
    return () => {
      alive.current = false;
      // only a real unmount stops the view (a StrictMode re-run remounts immediately)
      setTimeout(() => { if (!alive.current) stopNow(); }, 0);
    };
  }, [attempt.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // no video within 20 s: most likely a network that blocks peer-to-peer (needs the TURN relay)
  useEffect(() => {
    if (state !== 'connecting') return undefined;
    const t = setTimeout(() => {
      if (viewRef.current) getSocket().emit('cam:stop', { viewId: viewRef.current });
      finish('Could not connect to the student’s camera. Their network may block direct connections — ask your administrator to set up the TURN relay.', true);
    }, 20000);
    return () => clearTimeout(t);
  }, [state]);

  async function handle(s) {
    if (s.kind === 'unavailable') { finish('The student’s camera is not available right now.', true); return; }
    try {
      if (s.kind === 'offer') {
        if (pcRef.current) return; // one offer per view
        const pc = new RTCPeerConnection({ iceServers: await getIceServers() });
        pcRef.current = pc;
        pc.ontrack = (e) => {
          const v = videoRef.current;
          if (!v) return;
          v.srcObject = e.streams[0] || new MediaStream([e.track]);
          v.onplaying = () => setState('live'); // only "live" once frames actually arrive
          v.play().catch(() => {});
        };
        pc.onicecandidate = (e) => e.candidate && getSocket().emit('cam:signal', { viewId: viewRef.current, kind: 'ice', data: e.candidate.toJSON() });
        pc.onconnectionstatechange = () => { if (pc.connectionState === 'failed') finish('The connection dropped.', true); };
        await pc.setRemoteDescription(s.data);
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        getSocket().emit('cam:signal', { viewId: viewRef.current, kind: 'answer', data: { sdp: answer.sdp, type: answer.type } });
        for (const c of iceQueue.current.splice(0)) await pc.addIceCandidate(c).catch(() => {});
      }
      if (s.kind === 'ice') {
        const pc = pcRef.current;
        if (!pc || !pc.remoteDescription) iceQueue.current.push(s.data);
        else await pc.addIceCandidate(s.data).catch(() => {});
      }
    } catch {
      finish('Could not start the video.', true);
    }
  }

  useSocketEvent('cam:signal', (s) => {
    if (!viewRef.current) { early.current.push(s); return; }
    if (s.viewId !== viewRef.current) return;
    chain.current = chain.current.then(() => handle(s));
  });

  useSocketEvent('cam:stop', (s) => {
    if (s.viewId !== viewRef.current) return;
    viewRef.current = null;
    finish(REASONS[s.reason] || 'The check-in ended.');
  });

  const stop = () => {
    stopNow();
    onClose();
  };
  const left = until ? until - now : 0;

  return (
    <div className="fixed inset-0 z-[90] grid place-items-center bg-ink-950/60 p-4 backdrop-blur-sm" onMouseDown={(e) => e.target === e.currentTarget && stop()}>
      <div className="rise w-full max-w-xl overflow-hidden rounded-[1.75rem] bg-ink-900 text-white shadow-2xl" role="dialog" aria-modal="true">
        <div className="flex items-center gap-3 px-5 py-4">
          <span className={`grid size-9 place-items-center rounded-full ${state === 'live' ? 'bg-coral' : 'bg-white/10'}`}><Video className="size-4" /></span>
          <div className="min-w-0 flex-1">
            <div className="truncate font-display text-xl font-light">{attempt.student_name}</div>
            <div className="text-xs text-stone-400">{attempt.reg_no || 'Live camera check-in'} · not recorded · the student can see you’re viewing</div>
          </div>
          {state === 'live' && <span className="rounded-full bg-white/10 px-3 py-1 font-mono text-sm">{clock(Math.max(0, left))}</span>}
          <button onClick={stop} className="grid size-9 place-items-center rounded-full bg-white/10 hover:bg-white/20" aria-label="Stop viewing" title="Stop viewing"><X className="size-4" /></button>
        </div>
        <div className="relative aspect-[4/3] bg-black">
          <video ref={videoRef} muted playsInline className={`size-full object-cover ${state === 'live' ? '' : 'opacity-0'}`} />
          {state !== 'live' && (
            <div className="absolute inset-0 grid place-items-center p-8 text-center text-sm text-stone-300">
              {['requesting', 'connecting'].includes(state)
                ? <div><Loader2 className="mx-auto size-7 animate-spin text-brand-300" /><div className="mt-3">Connecting to the student’s camera…</div></div>
                : <div>{state === 'failed' ? <VideoOff className="mx-auto size-7 text-coral" /> : <EyeOff className="mx-auto size-7 text-stone-400" />}<div className="mt-3 max-w-sm">{msg}</div></div>}
            </div>
          )}
          {state === 'live' && <span className="absolute left-3 top-3 flex items-center gap-1.5 rounded-full bg-coral px-2.5 py-1 text-xs font-semibold"><span className="size-1.5 rounded-full bg-white" /> LIVE</span>}
        </div>
        <div className="flex items-center justify-between px-5 py-3 text-xs text-stone-400">
          <span>Logged in the attempt timeline and audit log.</span>
          <button onClick={stop} className="btn-brand btn-sm">{state === 'live' ? 'Stop viewing' : 'Close'}</button>
        </div>
      </div>
    </div>
  );
}
