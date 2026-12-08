import { useCallback, useEffect, useRef, useState } from 'react';
import { getSocket } from './socket.js';
import { getIceServers } from './ice.js';


/**
 * Peer-to-peer audio call between the two parties of an appeal.
 * Signaling (ring/accept/offer/answer/ice/hangup) is relayed by the server over Socket.IO;
 * audio flows directly between browsers via WebRTC.
 */
export function useVoiceCall(appealId) {
  const [state, setState] = useState('idle'); // idle | calling | incoming | connecting | active
  const [peer, setPeer] = useState(null);
  const [muted, setMuted] = useState(false);
  const [error, setError] = useState('');
  const [since, setSince] = useState(null);
  const pcRef = useRef(null);
  const localRef = useRef(null);
  const audioRef = useRef(null);
  const pendingIce = useRef([]);
  const stateRef = useRef(state);
  stateRef.current = state;

  const send = useCallback((kind, data) => getSocket().emit('rtc:signal', { appealId, kind, data }), [appealId]);

  const cleanup = useCallback(() => {
    pcRef.current?.close();
    pcRef.current = null;
    localRef.current?.getTracks().forEach((t) => t.stop());
    localRef.current = null;
    pendingIce.current = [];
    if (audioRef.current) audioRef.current.srcObject = null;
    setState('idle');
    setMuted(false);
    setSince(null);
  }, []);

  const getMic = async () => {
    if (!localRef.current) {
      localRef.current = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true }, video: false });
    }
    return localRef.current;
  };

  const makePc = useCallback(async () => {
    const pc = new RTCPeerConnection({ iceServers: await getIceServers() });
    pcRef.current = pc;
    const stream = await getMic();
    stream.getTracks().forEach((t) => pc.addTrack(t, stream));
    pc.onicecandidate = (e) => e.candidate && send('ice', e.candidate.toJSON());
    pc.ontrack = (e) => {
      if (!audioRef.current) {
        audioRef.current = new Audio();
        audioRef.current.autoplay = true;
      }
      audioRef.current.srcObject = e.streams[0];
      audioRef.current.play().catch(() => {});
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'connected') { setState('active'); setSince(Date.now()); }
      if (['failed', 'closed'].includes(pc.connectionState)) {
        if (pc.connectionState === 'failed') setError('Call connection failed (network may block peer-to-peer audio).');
        cleanup();
      }
    };
    return pc;
  }, [send, cleanup]);

  const flushIce = async () => {
    const pc = pcRef.current;
    if (!pc?.remoteDescription) return;
    for (const c of pendingIce.current) await pc.addIceCandidate(c).catch(() => {});
    pendingIce.current = [];
  };

  useEffect(() => {
    const s = getSocket();
    const onSignal = async ({ appealId: aid, kind, data, from }) => {
      if (aid !== appealId) return;
      try {
        if (kind === 'ring') {
          if (stateRef.current !== 'idle') return send('decline', { reason: 'busy' });
          setPeer(from);
          setState('incoming');
        } else if (kind === 'accept' && stateRef.current === 'calling') {
          setPeer(from);
          setState('connecting');
          const pc = await makePc();
          const offer = await pc.createOffer();
          await pc.setLocalDescription(offer);
          send('offer', { sdp: offer.sdp, type: offer.type });
        } else if (kind === 'offer') {
          const pc = pcRef.current || (await makePc());
          await pc.setRemoteDescription(data);
          await flushIce();
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          send('answer', { sdp: answer.sdp, type: answer.type });
        } else if (kind === 'answer') {
          await pcRef.current?.setRemoteDescription(data);
          await flushIce();
        } else if (kind === 'ice') {
          if (pcRef.current?.remoteDescription) await pcRef.current.addIceCandidate(data).catch(() => {});
          else pendingIce.current.push(data);
        } else if (kind === 'decline') {
          setError(data?.reason === 'busy' ? `${from.name} is busy` : `${from.name} declined the call`);
          cleanup();
        } else if (kind === 'hangup') {
          if (stateRef.current !== 'idle') cleanup();
        }
      } catch (e) {
        setError(e.message);
        cleanup();
      }
    };
    s.on('rtc:signal', onSignal);
    return () => {
      s.off('rtc:signal', onSignal);
    };
  }, [appealId, makePc, send, cleanup]);

  // hang up when leaving the page
  useEffect(() => () => {
    if (stateRef.current !== 'idle') send('hangup', {});
    pcRef.current?.close();
    localRef.current?.getTracks().forEach((t) => t.stop());
  }, [send]);

  const call = async () => {
    setError('');
    try {
      await getMic();
      setState('calling');
      send('ring', {});
    } catch {
      setError('Microphone permission is needed for voice calls.');
      cleanup();
    }
  };
  const accept = async () => {
    setError('');
    try {
      await getMic();
      setState('connecting');
      send('accept', {});
    } catch {
      setError('Microphone permission is needed for voice calls.');
      send('decline', {});
      cleanup();
    }
  };
  const decline = () => { send('decline', {}); cleanup(); };
  const hangup = () => { send('hangup', {}); cleanup(); };
  const toggleMute = () => {
    const next = !muted;
    localRef.current?.getAudioTracks().forEach((t) => { t.enabled = !next; });
    setMuted(next);
  };

  return { state, peer, muted, error, since, call, accept, decline, hangup, toggleMute, clearError: () => setError('') };
}
