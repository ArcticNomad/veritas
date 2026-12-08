import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  Camera, Cpu, ScanFace, PersonStanding, Maximize, ShieldCheck, CheckCircle2, XCircle, Loader2, Laptop, FileScan, Clock, AlertTriangle, RotateCcw,
} from 'lucide-react';
import { FACE } from '@veritas/shared';
import FaceCapture from '../../components/FaceCapture.jsx';
import { api } from '../../lib/api.js';
import { useLoad } from '../../lib/hooks.js';
import { useToast } from '@veritas/ui';
import { PageHeader, PageLoader, ErrorBox, QTypeBadge } from '@veritas/ui';
import { analyzeFace, analyzePose, getFaceLandmarker, getPoseLandmarker, REQUIRED_POINTS, ts } from '../../proctor/vision.js';
import { fmtDateTime } from '@veritas/ui';
import { lockEscape } from '../../proctor/engine.js';

const Step = ({ state, icon: Icon, title, detail }) => (
  <div className="flex items-start gap-3 py-3">
    <div className={`grid size-9 shrink-0 place-items-center rounded-xl ${state === 'ok' ? 'bg-emerald-100 text-emerald-700' : state === 'fail' ? 'bg-rose-100 text-rose-700' : state === 'run' ? 'bg-brand-100 text-brand-700' : 'bg-paper-2 text-stone-400'}`}>
      {state === 'ok' ? <CheckCircle2 className="size-5" /> : state === 'fail' ? <XCircle className="size-5" /> : state === 'run' ? <Loader2 className="size-5 animate-spin" /> : <Icon className="size-5" />}
    </div>
    <div><div className="text-sm font-semibold">{title}</div>{detail && <div className="text-xs text-stone-600">{detail}</div>}</div>
  </div>
);

const POSE_EDGES = [[11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24]];

export function SystemCheck({ mode, onReady }) {
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const streamRef = useRef(null);
  const [cam, setCam] = useState('run');
  const [ai, setAi] = useState('idle');
  const [subject, setSubject] = useState('idle');
  const [detail, setDetail] = useState({});
  const [err, setErr] = useState('');
  const goodSince = useRef(null);
  const [attemptKey, setAttemptKey] = useState(0);

  useEffect(() => {
    let stop = false;
    let raf;
    (async () => {
      setErr('');
      setCam('run');
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480, facingMode: 'user' }, audio: false });
        if (stop) { stream.getTracks().forEach((t) => t.stop()); return; }
        streamRef.current = stream;
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
        setCam('ok');
      } catch {
        setCam('fail');
        setErr('Camera access was blocked. Allow camera access in your browser’s address bar, then retry.');
        return;
      }
      setAi('run');
      let face;
      let pose;
      try {
        face = await getFaceLandmarker();
        if (mode === 'paper') pose = await getPoseLandmarker();
        setAi('ok');
      } catch (e) {
        setAi('fail');
        setErr(`Could not load the on-device AI models (${e.message}). Check your connection and retry.`);
        return;
      }
      setSubject('run');
      const loop = () => {
        if (stop) return;
        const v = videoRef.current;
        if (v && v.readyState >= 2) {
          const t = performance.now();
          const c = canvasRef.current;
          const ctx = c.getContext('2d');
          c.width = v.videoWidth;
          c.height = v.videoHeight;
          ctx.clearRect(0, 0, c.width, c.height);
          let good = false;
          if (mode === 'paper') {
            const p = analyzePose(pose.detectForVideo(v, ts()));
            const f = analyzeFace(face.detectForVideo(v, ts()));
            good = p.ok && p.count === 1 && f.count <= 1;
            setDetail({ missing: p.missing, people: p.count, faces: f.count });
            if (p.landmarks) {
              ctx.strokeStyle = good ? '#5eead4' : '#fbbf24';
              ctx.lineWidth = 4;
              for (const [a, b] of POSE_EDGES) {
                const A = p.landmarks[a];
                const B = p.landmarks[b];
                if ((A.visibility ?? 1) > 0.5 && (B.visibility ?? 1) > 0.5) {
                  ctx.beginPath(); ctx.moveTo(A.x * c.width, A.y * c.height); ctx.lineTo(B.x * c.width, B.y * c.height); ctx.stroke();
                }
              }
              for (const ids of Object.values(REQUIRED_POINTS)) {
                for (const i of ids) {
                  const P = p.landmarks[i];
                  ctx.fillStyle = (P.visibility ?? 1) > 0.5 ? '#5eead4' : '#f43f5e';
                  ctx.beginPath(); ctx.arc(P.x * c.width, P.y * c.height, 7, 0, Math.PI * 2); ctx.fill();
                }
              }
            }
          } else {
            const res = face.detectForVideo(v, ts());
            const f = analyzeFace(res);
            const lm = res.faceLandmarks?.[0];
            const centered = f.count === 1 && Math.abs(f.yawRatio - 0.5) < 0.15 && f.faceWidth > 0.18;
            good = centered;
            setDetail({ faces: f.count, tooFar: f.count === 1 && f.faceWidth <= 0.18, turned: f.count === 1 && Math.abs(f.yawRatio - 0.5) >= 0.15 });
            for (const face2 of res.faceLandmarks || []) {
              const xs = face2.map((p) => p.x);
              const ys = face2.map((p) => p.y);
              const x0 = Math.min(...xs) * c.width;
              const y0 = Math.min(...ys) * c.height;
              ctx.strokeStyle = good ? '#5eead4' : '#fbbf24';
              ctx.lineWidth = 4;
              ctx.strokeRect(x0, y0, (Math.max(...xs) - Math.min(...xs)) * c.width, (Math.max(...ys) - Math.min(...ys)) * c.height);
            }
            if (lm) { /* keep lint quiet */ }
          }
          if (good) {
            goodSince.current ??= t;
            if (t - goodSince.current > 2500) {
              setSubject('ok');
              onReady?.({ ok: true });
            }
          } else {
            goodSince.current = null;
            setSubject('run');
            onReady?.(null);
          }
        }
        raf = setTimeout(loop, 150);
      };
      loop();
    })();
    return () => {
      stop = true;
      clearTimeout(raf);
      streamRef.current?.getTracks().forEach((t) => t.stop());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, attemptKey]);

  const hint = mode === 'paper'
    ? (detail.people > 1 ? 'Only one person should be in view.'
      : detail.missing?.length ? `Move the camera back or to the side until your ${detail.missing.join(', ')} ${detail.missing.length > 1 ? 'are' : 'is'} visible.`
        : 'Hold still…')
    : (detail.faces === 0 ? 'We can’t see your face — sit facing the camera in good light.'
      : detail.faces > 1 ? 'More than one face is visible.'
        : detail.tooFar ? 'Move a little closer to the camera.'
          : detail.turned ? 'Face the screen directly.' : 'Hold still…');

  return (
    <div className="grid gap-6 lg:grid-cols-5">
      <div className="lg:col-span-3">
        <div className="relative overflow-hidden rounded-2xl bg-ink-900">
          <video ref={videoRef} muted playsInline className="aspect-[4/3] w-full -scale-x-100 object-cover" />
          <canvas ref={canvasRef} className="pointer-events-none absolute inset-0 h-full w-full -scale-x-100" />
          {subject !== 'ok' && cam === 'ok' && ai === 'ok' && (
            <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 to-transparent p-4 text-sm font-semibold text-white">{hint}</div>
          )}
          {subject === 'ok' && <div className="absolute left-3 top-3 chip bg-emerald-500 text-white"><CheckCircle2 className="size-3.5" /> Ready</div>}
        </div>
        {mode === 'paper' && (
          <div className="mt-3 rounded-xl bg-amber-50 p-3 text-xs text-amber-900">
            <b>Paper exam set-up:</b> place your laptop (or webcam) so it sees you from the waist up, with your <b>head, both shoulders, elbows and hands</b> and the desk where you write. A side or slightly raised angle about 1–1.5 m away works best. Keep this posture during the exam.
          </div>
        )}
      </div>
      <div className="lg:col-span-2">
        <div className="card divide-y divide-line px-4">
          <Step state={cam} icon={Camera} title="Camera access" detail={cam === 'fail' ? 'Blocked' : 'Video stays on your device'} />
          <Step state={ai} icon={Cpu} title="On-device AI loaded" detail="Face & pose models run locally in your browser" />
          {mode === 'paper'
            ? <Step state={subject} icon={PersonStanding} title="Posture in frame" detail="Head, shoulders, elbows & hands visible" />
            : <Step state={subject} icon={ScanFace} title="Face check" detail="One face, centred, looking at the screen" />}
        </div>
        {err && (
          <div className="mt-3 rounded-xl bg-rose-50 p-3 text-sm text-rose-800">
            {err}
            <button className="mt-2 flex items-center gap-1 font-semibold underline" onClick={() => setAttemptKey((k) => k + 1)}><RotateCcw className="size-3.5" /> Retry</button>
          </div>
        )}
      </div>
    </div>
  );
}


function IdentityStep({ examId, status, onChange }) {
  const [busy, setBusy] = useState(false);
  const [last, setLast] = useState(null);
  const [key, setKey] = useState(0);
  const verify = async (blobs, liveness) => {
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append('photo', blobs[0], 'verify.jpg');
      fd.append('liveness', String(liveness));
      const d = await api.upload(`/student/exams/${examId}/verify-identity`, fd);
      setLast(d);
      onChange(d);
    } catch (e) {
      setLast({ error: e.message });
    } finally {
      setBusy(false);
    }
  };
  if (status.verified) {
    return (
      <div className="card flex items-center gap-4 p-5">
        <div className="grid size-11 place-items-center rounded-xl bg-emerald-100"><ShieldCheck className="size-6 text-emerald-700" /></div>
        <div><div className="font-bold">Identity verified</div><div className="text-sm text-stone-600">Your live photo matches your enrolled face{last?.similarity != null ? ` (${last.similarity}% similarity)` : ''}.</div></div>
      </div>
    );
  }
  const exhausted = status.tries_left <= 0;
  return (
    <div className="card grid gap-6 p-5 lg:grid-cols-5">
      <div className="lg:col-span-3">
        {!exhausted && <FaceCapture key={key} shots={1} onCaptured={verify} busy={busy} label="Verify my identity" />}
        {exhausted && <div className="grid aspect-[4/3] place-items-center rounded-2xl bg-paper-2 p-6 text-center text-sm text-stone-600">No verification attempts left for this exam.</div>}
      </div>
      <div className="lg:col-span-2">
        <div className="flex items-center gap-2 font-bold"><ScanFace className="size-4 text-brand-700" /> Step 1 · Verify it’s you</div>
        <p className="mt-1 text-sm text-stone-600">Look at the camera, blink and turn your head. We compare one photo with your enrolled face on the server.</p>
        {last?.result === 'mismatch' && <div className="mt-3 rounded-xl bg-rose-50 p-3 text-sm text-rose-800">That didn’t match your enrolled face ({last.similarity}% similarity). Improve the lighting, face the camera and try again.</div>}
        {last?.result === 'no_face' && <div className="mt-3 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">No clear face was found in the photo. Try again.</div>}
        {last?.result === 'multiple_faces' && <div className="mt-3 rounded-xl bg-rose-50 p-3 text-sm text-rose-800">More than one face was in the photo. Only you should be visible.</div>}
        {last?.error && <div className="mt-3 rounded-xl bg-rose-50 p-3 text-sm text-rose-800">{last.error}</div>}
        <div className="mt-3 text-xs text-stone-500">{status.tries_left} of {FACE.MAX_VERIFY_TRIES} attempts left</div>
        {!exhausted && last && !last.verified && <button className="btn-outline btn-sm mt-3" onClick={() => { setKey((k) => k + 1); setLast(null); }}><RotateCcw className="size-3.5" /> Retry</button>}
        {exhausted && status.can_continue_unverified && (
          <div className="mt-4 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
            You can still take the exam, but it will start with a <b>high-severity “identity not verified” flag</b> and your instructor will review your photos. You can appeal the flag.
          </div>
        )}
        {exhausted && status.strict && <div className="mt-4 rounded-xl bg-rose-50 p-3 text-sm text-rose-800">This exam requires a verified identity. Contact your instructor.</div>}
      </div>
    </div>
  );
}

export default function ExamLobby() {
  const { id } = useParams();
  const nav = useNavigate();
  const toast = useToast();
  const { data, error, loading, reload, setData } = useLoad(async () => {
    const [d, identity] = await Promise.all([api.get(`/student/exams/${id}`), api.get(`/student/exams/${id}/identity`)]);
    return { ...d, identity };
  }, [id]);
  const [ready, setReady] = useState(null);
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState(false);

  if (loading && !data) return <PageLoader />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  const { exam, attempt, identity } = data;
  const resuming = attempt && ['in_progress', 'uploading'].includes(attempt.status);
  const finished = attempt && !resuming;
  const s = exam.settings;

  const start = async () => {
    setBusy(true);
    try {
      if (s.requireFullscreen && document.documentElement.requestFullscreen) {
        await document.documentElement.requestFullscreen().then(lockEscape).catch(() => {});
      }
      const d = await api.post(`/student/exams/${id}/start`, identityOk || resuming ? {} : { continue_unverified: true });
      nav(`/student/exams/${id}/take`);
    } catch (e) {
      toast.error(e.message);
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    } finally {
      setBusy(false);
    }
  };

  if (finished) {
    return (
      <>
        <PageHeader back={{ to: '/student', label: 'My exams' }} title={exam.title} />
        <div className="card p-8 text-center"><p>You have already submitted this exam.</p><button className="btn-primary mt-4" onClick={() => nav(`/student/attempts/${attempt.id}`)}>View attempt</button></div>
      </>
    );
  }

  const identityOk = !identity.required || identity.verified;
  const identityBypass = identity.required && !identity.verified && identity.can_continue_unverified;
  const canStart = (exam.window === 'open' || resuming) && ready && agree && (resuming || identityOk || identityBypass);

  return (
    <>
      <PageHeader back={{ to: '/student', label: 'My exams' }} eyebrow={exam.course_title} title={exam.title}
        subtitle={resuming ? 'Your attempt is in progress — complete the check to resume. The timer kept running.' : 'Complete the system check, then start when you’re ready.'} />

      <div className="mb-6 grid gap-4 md:grid-cols-4">
        <div className="card p-4"><div className="label">Type</div><div className="flex items-center gap-2 font-semibold">{exam.mode === 'paper' ? <><FileScan className="size-4 text-amber-700" /> On paper + scan</> : <><Laptop className="size-4 text-brand-700" /> Answer online</>}</div></div>
        <div className="card p-4"><div className="label">Duration</div><div className="flex items-center gap-2 font-semibold"><Clock className="size-4" /> {exam.duration_min} minutes</div>{exam.mode === 'paper' && <div className="text-xs text-stone-500">+ {exam.upload_grace_min} min to upload scans</div>}</div>
        <div className="card p-4"><div className="label">Marks</div><div className="font-semibold">{exam.total_marks || '—'}</div><div className="mt-1 flex gap-1">{Object.entries(exam.question_summary).filter(([, n]) => n).map(([t, n]) => <span key={t} className="flex items-center gap-1 text-xs"><QTypeBadge type={t} />×{n}</span>)}</div></div>
        <div className="card p-4"><div className="label">Window</div><div className="text-xs">{exam.start_at ? fmtDateTime(exam.start_at) : 'Open now'}<br />→ {exam.end_at ? fmtDateTime(exam.end_at) : 'no deadline'}</div></div>
      </div>

      {exam.window !== 'open' && !resuming ? (
        <div className="card p-8 text-center text-stone-600">{exam.window === 'upcoming' ? `This exam opens ${fmtDateTime(exam.start_at)}.` : 'This exam is closed.'}</div>
      ) : (
        <>
          {identity.required && !resuming && (
            <div className="mb-6">
              <IdentityStep examId={id} status={identity} onChange={(st) => setData((x) => ({ ...x, identity: { ...x.identity, ...st } }))} />
            </div>
          )}
          {(identityOk || identityBypass || resuming) ? (
            <>
              <div className="mb-3 font-bold">{identity.required && !resuming ? 'Step 2 · ' : ''}System check</div>
              <SystemCheck mode={exam.mode} onReady={setReady} />
            </>
          ) : <div className="card p-6 text-center text-sm text-stone-500">The system check opens after your identity is verified.</div>}

          <div className="mt-6 grid gap-6 lg:grid-cols-2">
            <div className="card p-5">
              <div className="mb-2 flex items-center gap-2 font-bold"><ShieldCheck className="size-4 text-brand-700" /> What is monitored</div>
              <ul className="space-y-1.5 text-sm text-stone-700">
                {s.requireFullscreen && <li className="flex gap-2"><Maximize className="mt-0.5 size-4 shrink-0 text-stone-400" /> The exam runs in full-screen; leaving it is flagged.</li>}
                {s.detectTabSwitch && <li>• Switching tabs or windows is flagged.</li>}
                <li>• Covering or disconnecting the camera is flagged.</li>
                {s.allowCameraView && <li className="font-semibold text-ink-900">• Your instructor may view your camera live for up to 2 minutes at a time. You’ll see a banner whenever this happens. It is never recorded.</li>}
                {s.blockCopyPaste && <li>• Copy, paste and right-click are disabled.</li>}
                <li>• The same behaviour {s.repeatThreshold} times becomes high severity.</li>
              </ul>
              <div className={`mt-4 rounded-xl p-3 text-xs ${s.evidenceSnapshots ? 'bg-amber-50 text-amber-900' : 'bg-emerald-50 text-emerald-900'}`}>
                {s.evidenceSnapshots
                  ? <><AlertTriangle className="mr-1 inline size-3.5" /> Your instructor has enabled <b>evidence snapshots</b>: a single small still image is saved when certain flags fire. No continuous video is recorded.</>
                  : <>Nothing is recorded. Only short event records (e.g. “left the tab for 4 s”) are sent{s.allowCameraView ? ', plus live check-ins you can see happening' : ''}.</>}
              </div>
            </div>
            <div className="card flex flex-col p-5">
              <div className="mb-2 font-bold">Your rights</div>
              <p className="text-sm text-stone-700">Every flag is shown to you with the reason. You can appeal any flag immediately — your instructor is notified and can talk with you by text or voice while the exam continues.</p>
              {exam.instructions && <><div className="mb-1 mt-4 font-bold">Instructions</div><p className="whitespace-pre-wrap text-sm text-stone-700">{exam.instructions}</p></>}
              <label className="mt-auto flex items-start gap-3 pt-5 text-sm">
                <input type="checkbox" className="mt-1 size-4 accent-brand-700" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
                <span>I understand how this exam is monitored and agree to take it honestly.</span>
              </label>
              <button className="btn-brand mt-4 py-3" disabled={!canStart || busy} onClick={start}>
                {busy ? <Loader2 className="size-4 animate-spin" /> : resuming ? 'Resume exam' : identityBypass && !identityOk ? 'Start without verification' : 'Start exam'}
              </button>
              {!ready && <p className="mt-2 text-center text-xs text-stone-500">Finish the system check above to continue.</p>}
            </div>
          </div>
        </>
      )}
    </>
  );
}
