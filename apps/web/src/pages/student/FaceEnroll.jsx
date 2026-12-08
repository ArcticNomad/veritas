import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ShieldCheck, Lock, Sun, User, Glasses } from 'lucide-react';
import { PageHeader, PageLoader, ErrorBox, Field, useLoad, useToast, fmtDateTime } from '@veritas/ui';
import { FACE } from '@veritas/shared';
import { api, apiUrl } from '../../lib/api.js';
import { useAuth } from '../../lib/auth.jsx';
import FaceCapture from '../../components/FaceCapture.jsx';

export function FaceStatusCard({ face, onRequest }) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const req = face.reenroll_request;
  const send = async () => {
    setBusy(true);
    try {
      await api.post('/me/face/reenroll-request', { reason });
      toast.success('Request sent to the administrator');
      setReason('');
      onRequest?.();
    } catch (e) {
      toast.error(e.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="card p-5">
      <div className="flex items-center gap-2 font-bold"><ShieldCheck className="size-4 text-brand-700" /> Face enrolled</div>
      <p className="mt-1 text-sm text-stone-600">Enrolled {fmtDateTime(face.enrolled_at)}. These photos are encrypted and only used to confirm it’s you at the start of an exam.</p>
      <div className="mt-4 flex gap-3">
        {[...Array(face.photos)].map((_, i) => <img key={i} src={apiUrl(`/me/face/photo/${i}`)} alt={`Enrolled face ${i + 1}`} className="h-24 w-24 rounded-xl object-cover ring-1 ring-line" />)}
      </div>
      <div className="mt-5 border-t border-line pt-4">
        <div className="text-sm font-semibold">Need to update your photos?</div>
        {req?.status === 'pending' ? (
          <p className="mt-1 text-sm text-violet-700">Re-enrollment request pending since {fmtDateTime(req.created_at)}.</p>
        ) : (
          <>
            <p className="mt-1 text-xs text-stone-500">To prevent impersonation, re-enrollment must be approved by an administrator.{req?.status === 'rejected' && ` Your last request was rejected${req.decision_note ? `: ${req.decision_note}` : '.'}`}</p>
            <div className="mt-3 flex gap-2">
              <input className="input" placeholder="Reason (e.g. new glasses, photos were blurry)" value={reason} onChange={(e) => setReason(e.target.value)} />
              <button className="btn-outline" disabled={reason.trim().length < 5 || busy} onClick={send}>Request</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export default function FaceEnroll() {
  const nav = useNavigate();
  const toast = useToast();
  const { refresh } = useAuth();
  const { data: face, error, loading, reload } = useLoad(() => api.get('/me/face'));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [consent, setConsent] = useState(false);

  if (loading && !face) return <PageLoader />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;

  const submit = async (blobs) => {
    setBusy(true);
    setErr('');
    try {
      const fd = new FormData();
      blobs.forEach((b, i) => fd.append('shots', b, `shot-${i}.jpg`));
      await api.upload('/me/face/enroll', fd);
      await refresh();
      toast.success('Face enrolled — you’re all set');
      nav('/student', { replace: true });
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };

  if (!face.can_enroll) {
    return (
      <>
        <PageHeader eyebrow="Identity" title="Your face enrollment" />
        <div className="max-w-2xl"><FaceStatusCard face={face} onRequest={reload} /></div>
      </>
    );
  }

  return (
    <>
      <PageHeader eyebrow="One-time setup" title={face.enrolled ? 'Re-enroll your face' : 'Enroll your face'}
        subtitle="Before each exam we compare a live photo with these, so nobody else can sit your exam." />
      <div className="grid gap-6 lg:grid-cols-5">
        <div className="card p-6 lg:col-span-3">
          {consent ? (
            <>
              <FaceCapture shots={FACE.ENROLL_SHOTS} onCaptured={submit} busy={busy} label="Start camera" />
              {err && <div className="mt-4 rounded-xl bg-rose-50 p-3 text-sm text-rose-800">{err}</div>}
            </>
          ) : (
            <div>
              <div className="font-bold">Before you start</div>
              <ul className="mt-3 space-y-2.5 text-sm text-stone-700">
                <li className="flex gap-2"><Sun className="mt-0.5 size-4 shrink-0 text-amber-600" /> Sit facing a light source — avoid a bright window behind you.</li>
                <li className="flex gap-2"><User className="mt-0.5 size-4 shrink-0 text-brand-700" /> Only you in view; face the camera at about arm’s length.</li>
                <li className="flex gap-2"><Glasses className="mt-0.5 size-4 shrink-0 text-stone-500" /> Remove sunglasses, masks or anything covering your face.</li>
              </ul>
              <p className="mt-4 text-sm text-stone-700">You’ll be asked to <b>look at the camera</b>, <b>blink</b> and <b>turn your head</b> — this shows a real person is present. {FACE.ENROLL_SHOTS} photos are taken automatically.</p>
              <label className="mt-5 flex items-start gap-3 text-sm">
                <input type="checkbox" className="mt-1 size-4 accent-brand-700" onChange={(e) => e.target.checked && setConsent(true)} />
                <span>I consent to Veritas storing encrypted photos of my face and a numeric face template, used only to verify my identity for exams at my institution. I can ask an administrator to delete them.</span>
              </label>
            </div>
          )}
        </div>
        <div className="space-y-4 lg:col-span-2">
          <div className="card p-5">
            <div className="flex items-center gap-2 font-bold"><Lock className="size-4 text-brand-700" /> How your face data is protected</div>
            <ul className="mt-3 space-y-2 text-sm text-stone-700">
              <li>• Photos are encrypted (AES-256) before they are stored.</li>
              <li>• Only your course instructors and administrators can view them, to review identity checks.</li>
              <li>• Matching uses a 128-number face template, not the photo itself.</li>
              <li>• Changing your enrolled face requires administrator approval.</li>
            </ul>
          </div>
        </div>
      </div>
    </>
  );
}
