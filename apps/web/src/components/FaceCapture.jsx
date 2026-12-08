import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Eye, MoveHorizontal, ScanFace, Loader2, RotateCcw, Camera } from 'lucide-react';
import { analyzeFace, getFaceLandmarker, ts } from '../proctor/vision.js';

/**
 * Live face capture with an active liveness challenge (blink + head turn), all on-device.
 * Captures `shots` clear frontal JPEG frames at different moments of the challenge.
 * The server then does the actual identity work on those images.
 *
 * Liveness here is a deterrent against holding up a printed photo/phone; it runs in the browser,
 * so it is recorded as a signal, not trusted as proof. The server-side match is the real check.
 */
const bs = (cats, name) => cats?.find((c) => c.categoryName === name)?.score ?? 0;

function frameToJpeg(video) {
  const c = document.createElement('canvas');
  c.width = video.videoWidth;
  c.height = video.videoHeight;
  c.getContext('2d').drawImage(video, 0, 0);
  return new Promise((res) => c.toBlob((b) => res(b), 'image/jpeg', 0.92));
}

const STEPS = {
  center: { icon: ScanFace, text: 'Look straight at the camera' },
  blink: { icon: Eye, text: 'Blink slowly' },
  turn: { icon: MoveHorizontal, text: 'Turn your head slowly to one side, then back' },
  done: { icon: CheckCircle2, text: 'Done' },
};

export default function FaceCapture({ shots = 1, onCaptured, busy, label = 'Capture' }) {
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const [phase, setPhase] = useState('idle'); // idle | starting | running | captured | error
  const [step, setStep] = useState('center');
  const [hint, setHint] = useState('');
  const [error, setError] = useState('');
  const [previews, setPreviews] = useState([]);
  const [run, setRun] = useState(0);

  useEffect(() => {
    if (run === 0) return undefined;
    let stop = false;
    let timer;
    const captured = [];
    setPreviews([]);
    (async () => {
      setPhase('starting');
      setError('');
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480, facingMode: 'user' }, audio: false });
        if (stop) { stream.getTracks().forEach((t) => t.stop()); return; }
        streamRef.current = stream;
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      } catch {
        setPhase('error');
        setError('Camera access was blocked. Allow the camera in your browser and try again.');
        return;
      }
      let face;
      try {
        face = await getFaceLandmarker();
      } catch (e) {
        setPhase('error');
        setError(`Could not load the face model (${e.message}). Check your connection and retry.`);
        return;
      }
      setPhase('running');

      // challenge state machine
      const order = Math.random() < 0.5 ? ['center', 'blink', 'turn'] : ['center', 'turn', 'blink'];
      let i = 0;
      let stableSince = null;
      let blinkClosed = false;
      let turned = false;
      let baseYaw = null;
      setStep(order[0]);

      const want = Math.max(1, shots);
      const shotAt = new Set(want === 1 ? [order.length] : want === 2 ? [1, order.length] : [1, 2, order.length]);

      const grab = async () => {
        const blob = await frameToJpeg(videoRef.current);
        captured.push(blob);
        setPreviews((p) => [...p, URL.createObjectURL(blob)]);
      };

      const tick = async () => {
        if (stop) return;
        const v = videoRef.current;
        if (v?.readyState >= 2) {
          const res = face.detectForVideo(v, ts());
          const f = analyzeFace(res);
          const cats = res.faceBlendshapes?.[0]?.categories;
          const now = performance.now();
          if (f.count === 0) setHint('No face detected');
          else if (f.count > 1) setHint('Only you should be in view');
          else if (f.faceWidth < 0.2) setHint('Move a little closer');
          else {
            setHint('');
            const dev = f.yawRatio - 0.5;
            const frontal = Math.abs(dev) < 0.08;
            const cur = order[i];
            let advance = false;
            if (cur === 'center') {
              if (frontal) { stableSince ??= now; if (now - stableSince > 900) { baseYaw = f.yawRatio; advance = true; } } else stableSince = null;
            } else if (cur === 'blink') {
              const blink = (bs(cats, 'eyeBlinkLeft') + bs(cats, 'eyeBlinkRight')) / 2;
              if (blink > 0.55) blinkClosed = true;
              if (blinkClosed && blink < 0.25 && frontal) advance = true;
            } else if (cur === 'turn') {
              if (Math.abs(f.yawRatio - (baseYaw ?? 0.5)) > 0.13) turned = true;
              if (turned && frontal) advance = true;
            }
            if (advance) {
              i++;
              stableSince = null;
              if (shotAt.has(i)) await grab();
              if (i >= order.length) {
                setStep('done');
                setPhase('captured');
                streamRef.current?.getTracks().forEach((t) => t.stop());
                onCaptured?.(captured.slice(0, want), true);
                return;
              }
              setStep(order[i]);
            }
          }
        }
        timer = setTimeout(tick, 80);
      };
      tick();
    })();
    return () => {
      stop = true;
      clearTimeout(timer);
      streamRef.current?.getTracks().forEach((t) => t.stop());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [run]);

  const S = STEPS[step];
  return (
    <div>
      <div className="relative mx-auto aspect-[4/3] max-w-md overflow-hidden rounded-2xl bg-ink-900">
        <video ref={videoRef} muted playsInline className={`h-full w-full -scale-x-100 object-cover ${phase === 'running' || phase === 'starting' ? '' : 'opacity-30'}`} />
        <div className="pointer-events-none absolute left-1/2 top-[12%] h-[70%] w-[46%] -translate-x-1/2 rounded-[50%] border-4 border-dashed border-white/50" />
        {phase === 'idle' && (
          <div className="absolute inset-0 grid place-items-center">
            <button className="btn bg-brand-300 text-ink-900 hover:bg-brand-200" onClick={() => setRun((r) => r + 1)}><Camera className="size-4" /> {label}</button>
          </div>
        )}
        {phase === 'starting' && <div className="absolute inset-0 grid place-items-center"><Loader2 className="size-8 animate-spin text-white" /></div>}
        {phase === 'running' && (
          <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 to-transparent p-4 text-white">
            <div className="flex items-center gap-2 text-base font-bold"><S.icon className="size-5 text-brand-300" /> {S.text}</div>
            {hint && <div className="mt-1 text-xs text-amber-200">{hint}</div>}
          </div>
        )}
        {phase === 'captured' && (
          <div className="absolute inset-0 grid place-items-center text-white">
            {busy ? <Loader2 className="size-8 animate-spin" /> : <CheckCircle2 className="size-10 text-brand-300" />}
          </div>
        )}
      </div>
      {previews.length > 0 && (
        <div className="mt-3 flex justify-center gap-2">
          {previews.map((p) => <img key={p} src={p} alt="" className="h-16 w-20 -scale-x-100 rounded-lg object-cover ring-1 ring-line" />)}
        </div>
      )}
      {error && <div className="mt-3 rounded-xl bg-rose-50 p-3 text-sm text-rose-800">{error}</div>}
      {(phase === 'error' || (phase === 'captured' && !busy)) && (
        <div className="mt-3 text-center">
          <button className="btn-outline btn-sm" onClick={() => setRun((r) => r + 1)}><RotateCcw className="size-3.5" /> Try again</button>
        </div>
      )}
    </div>
  );
}
