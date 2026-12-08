import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  Clock, Flag, Maximize, Send, ChevronLeft, ChevronRight, CloudUpload, CheckCircle2, Loader2, ShieldAlert,
  Upload, Trash2, FileText, X, MessageSquare, AlertTriangle, PenLine, Megaphone, WifiOff, LifeBuoy, StickyNote,
} from 'lucide-react';
import { api, apiUrl } from '../../lib/api.js';
import { emitAck, getSocket } from '../../lib/socket.js';
import { useNow, useOnConnect, useSocketEvent } from '../../lib/hooks.js';
import { useToast } from '@veritas/ui';
import { Logo, Modal, PageLoader, QTypeBadge, SeverityBadge, Spinner, Field } from '@veritas/ui';
import { FLAGS } from '@veritas/shared';
import FlagList from '../../components/FlagList.jsx';
import AppealThread from '../../components/AppealThread.jsx';
import RichText from '../../components/RichText.jsx';
import { Proctor, lockEscape, FULLSCREEN_GRACE_MS } from '../../proctor/engine.js';
import PdfViewer from '../../components/PdfViewer.jsx';
import { useCameraShare } from '../../lib/useCameraShare.js';
import { clock, fmtBytes, fmtTime } from '@veritas/ui';

const LABELS = Object.fromEntries(Object.entries(FLAGS).map(([k, v]) => [k, v.label]));

export default function ExamRoom() {
  const { id: examId } = useParams();
  const nav = useNavigate();
  const toast = useToast();
  const now = useNow(500);

  const [attemptId, setAttemptId] = useState(null);
  const [data, setData] = useState(null);
  const [fatal, setFatal] = useState('');
  const [offset, setOffset] = useState(0);
  const [answers, setAnswers] = useState({});
  const [saveState, setSaveState] = useState({ state: 'idle', at: null });
  const [idx, setIdx] = useState(0);
  const [flags, setFlags] = useState([]);
  const [appeals, setAppeals] = useState([]);
  const [scans, setScans] = useState([]);
  const [fullscreen, setFullscreen] = useState(!!document.fullscreenElement);
  const [pStatus, setPStatus] = useState({});
  const [camError, setCamError] = useState('');
  const [drawer, setDrawer] = useState(null); // 'flags' | {appealId}
  const [appealFor, setAppealFor] = useState(null);
  const [appealReason, setAppealReason] = useState('');
  const [flagPrompt, setFlagPrompt] = useState(null);
  const [warning, setWarning] = useState(null);
  const [confirmSubmit, setConfirmSubmit] = useState(false);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [ended, setEnded] = useState(null);
  const [offlineSince, setOfflineSince] = useState(null); // client time the connection dropped
  const [noteFor, setNoteFor] = useState(null);
  const [noteText, setNoteText] = useState('');
  const [help, setHelp] = useState([]);
  const [helpOpen, setHelpOpen] = useState(false);
  const [helpForm, setHelpForm] = useState({ category: 'question', message: '' });
  const [news, setNews] = useState([]);
  const [newsBanner, setNewsBanner] = useState(null);

  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const proctorRef = useRef(null);
  const pendingSave = useRef(new Map());
  const saveTimer = useRef(null);
  const flagQueue = useRef([]);
  const autoActed = useRef(false);
  const fileRef = useRef(null);

  const attempt = data?.attempt;
  const exam = data?.exam;
  const settings = exam?.settings;
  const phase = attempt?.status;
  const questions = data?.questions || [];
  const serverNow = now + offset;
  const remaining = attempt ? attempt.deadline_at - serverNow : 0;
  const uploadRemaining = attempt?.upload_deadline_at ? attempt.upload_deadline_at - serverNow : 0;

  // ---------- load ----------
  const load = useCallback(async (aid) => {
    const d = await api.get(`/attempts/${aid}`);
    setOffset(d.server_time - Date.now());
    setData(d);
    setFlags(d.flags);
    setAppeals(d.appeals);
    setHelp(d.help_requests || []);
    setNews(d.announcements || []);
    setScans(d.scans);
    setAnswers((prev) => {
      const next = { ...prev };
      for (const a of d.answers) if (!pendingSave.current.has(a.question_id)) next[a.question_id] = { response: a.response, selected_option: a.selected_option };
      return next;
    });
    return d;
  }, []);

  useEffect(() => {
    (async () => {
      try {
        // The attempt is created in the lobby (after identity verification); here we only resume it.
        const info = await api.get(`/student/exams/${examId}`);
        if (!info.attempt) return nav(`/student/exams/${examId}`, { replace: true });
        setAttemptId(info.attempt.id);
        const d = await load(info.attempt.id);
        if (!['in_progress', 'uploading'].includes(d.attempt.status)) nav(`/student/attempts/${info.attempt.id}`, { replace: true });
      } catch (e) {
        setFatal(e.message);
      }
    })();
  }, [examId, load, nav]);

  // ---------- camera + proctor (only while writing) ----------
  const stopProctor = useCallback(() => {
    proctorRef.current?.stop();
    proctorRef.current = null;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
  }, []);

  const sendFlag = useCallback(async (f) => {
    try {
      const d = await api.post(`/attempts/${attemptId}/flags`, f);
      setFlags((xs) => [...xs, d.flag]);
      const urgent = d.flag.severity === 'high' || d.flag.repeated;
      setFlagPrompt({ flag: d.flag, urgent });
      if (d.terminated) await load(attemptId);
      return true;
    } catch (e) {
      if (e.status && e.status < 500 && e.status !== 429) return true; // drop invalid
      return false;
    }
  }, [attemptId, load]);

  const onFlag = useCallback(async (f) => {
    const ok = await sendFlag(f);
    if (!ok) flagQueue.current.push(f);
  }, [sendFlag]);

  // retry queued flags (offline resilience)
  useEffect(() => {
    if (!attemptId) return undefined;
    const t = setInterval(async () => {
      const q = flagQueue.current.splice(0);
      for (const f of q) if (!(await sendFlag(f))) flagQueue.current.push(f);
    }, 5000);
    return () => clearInterval(t);
  }, [attemptId, sendFlag]);

  useEffect(() => {
    if (phase !== 'in_progress' || !attemptId || proctorRef.current) return undefined;
    let cancelled = false;
    (async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480, facingMode: 'user' }, audio: false });
        if (cancelled) { stream.getTracks().forEach((t) => t.stop()); return; }
        streamRef.current = stream;
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      } catch (e) {
        setCamError(e?.name === 'NotAllowedError' ? 'Camera permission was revoked. Re-allow camera access and reload this page.' : 'No camera available. Connect a camera and reload this page.');
        onFlag({ type: 'camera_blocked', details: { reason: e?.name || 'no camera', durationMs: 0 }, confidence: 1 });
        return;
      }
      const p = new Proctor({ video: videoRef.current, settings, onFlag, onStatus: setPStatus });
      proctorRef.current = p;
      await p.start();
      setCamError('');
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, attemptId]);

  useEffect(() => () => stopProctor(), [stopProctor]);
  useEffect(() => { if (phase && phase !== 'in_progress') stopProctor(); }, [phase, stopProctor]);

  // ---------- fullscreen ----------
  useEffect(() => {
    const h = () => setFullscreen(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', h);
    return () => document.removeEventListener('fullscreenchange', h);
  }, []);
  const enterFs = () => document.documentElement.requestFullscreen?.().then(lockEscape).catch(() => toast.error('Your browser blocked full-screen. Press F11 or allow it.'));

  // ---------- realtime ----------
  useOnConnect(() => { if (attemptId) emitAck('attempt:join', { attemptId }).catch(() => {}); }, [attemptId]);
  useEffect(() => {
    if (!attemptId) return undefined;
    const beat = () => getSocket().emit('attempt:heartbeat', {
      attemptId,
      status: { ...(proctorRef.current?.status || {}), fullscreen: !!document.fullscreenElement, visible: !document.hidden, missing: undefined },
    });
    beat();
    const t = setInterval(beat, 8000);
    return () => clearInterval(t);
  }, [attemptId]);

  // connection loss (load-shedding, Wi-Fi drop): warn the student, resync when back
  useEffect(() => {
    if (!attemptId) return undefined;
    const s = getSocket();
    const down = () => setOfflineSince((x) => x ?? Date.now());
    const up = () => {
      setOfflineSince((x) => {
        if (x) load(attemptId).catch(() => {});
        return null;
      });
    };
    s.on('disconnect', down);
    s.on('connect', up);
    window.addEventListener('offline', down);
    window.addEventListener('online', up);
    if (!s.connected && !navigator.onLine) down();
    return () => {
      s.off('disconnect', down);
      s.off('connect', up);
      window.removeEventListener('offline', down);
      window.removeEventListener('online', up);
    };
  }, [attemptId, load]);

  // live camera check-in by the instructor (only if the exam allows it); the student always sees it
  const viewing = useCameraShare({ attemptId, streamRef, active: phase === 'in_progress' && !!settings?.allowCameraView });

  useSocketEvent('proctor:warning', (w) => setWarning(w));
  useSocketEvent('exam:announcement', (a) => {
    setNews((xs) => (xs.some((x) => x.id === a.id) ? xs : [a, ...xs]));
    setNewsBanner(a);
  });
  useSocketEvent('help:reply', (h) => {
    if (h.attempt_id !== attemptId) return;
    setHelp((xs) => xs.map((x) => (x.id === h.id ? { ...x, ...h } : x)));
    toast('Your instructor replied', { body: h.reply, duration: 15000 });
  });
  useSocketEvent('flag:reviewed', (r) => {
    setFlags((xs) => xs.map((f) => (r.flag_ids.includes(f.id) ? { ...f, status: r.status, review_note: r.review_note } : f)));
  });
  // flags raised by the server (identity mismatch, lost monitoring) arrive over the socket
  useSocketEvent('flag:recorded', (f) => {
    if (f.attempt_id !== attemptId) return;
    setFlags((xs) => (xs.some((x) => x.id === f.id) ? xs : [...xs, f]));
    if (['identity_mismatch', 'monitoring_lost', 'identity_unverified'].includes(f.type)) setFlagPrompt({ flag: f, urgent: f.severity === 'high' });
  });

  // optional periodic identity re-check: one still frame every N minutes, compared on the server
  useEffect(() => {
    const minutes = data?.identity?.periodic;
    if (!minutes || phase !== 'in_progress' || !attemptId) return undefined;
    const t = setInterval(async () => {
      const v = videoRef.current;
      if (!v || v.readyState < 2) return;
      const c = document.createElement('canvas');
      c.width = v.videoWidth;
      c.height = v.videoHeight;
      c.getContext('2d').drawImage(v, 0, 0);
      const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.9));
      const fd = new FormData();
      fd.append('photo', blob, 'check.jpg');
      api.upload(`/attempts/${attemptId}/identity-check`, fd).catch(() => {});
    }, minutes * 60000);
    return () => clearInterval(t);
  }, [data?.identity?.periodic, phase, attemptId]);
  useSocketEvent('attempt:extended', (e) => {
    setData((d) => d && ({ ...d, attempt: { ...d.attempt, deadline_at: e.deadline_at } }));
    toast.success(`Your instructor added ${e.minutes} minute(s)`);
  });
  useSocketEvent('attempt:status', async (s) => {
    if (s.status === 'terminated') { stopProctor(); setEnded({ status: 'terminated', reason: s.reason }); }
    if (s.status === 'submitted' && !busy) { stopProctor(); setEnded({ status: 'submitted', reason: s.reason }); }
    if (s.status === 'uploading' && attemptId) { await load(attemptId); toast.warn(s.reason || 'Writing time is over — upload your answer sheets'); }
  });
  const resolvedSeen = useRef(new Set());
  useSocketEvent('appeal:resolved', (a) => {
    // delivered via both the appeal room and the attempt room — handle once
    if (resolvedSeen.current.has(a.id)) return;
    resolvedSeen.current.add(a.id);
    setAppeals((xs) => xs.map((x) => (x.id === a.id ? { ...x, status: a.status } : x)));
    setFlags((xs) => xs.map((f) => (f.id === a.flag_id ? { ...f, status: a.status === 'accepted' ? 'dismissed' : 'upheld' } : f)));
    toast[a.status === 'accepted' ? 'success' : 'warn'](`Appeal ${a.status}: ${a.flag_label}`, { body: a.resolution_note || undefined });
  });
  useSocketEvent('call:incoming', (c) => {
    setDrawer({ appealId: c.appealId });
    toast('Your instructor is calling', { body: 'Answer in the appeal panel.', duration: 10000 });
  });

  // ---------- autosave ----------
  const flushSave = useCallback(async () => {
    clearTimeout(saveTimer.current);
    if (!pendingSave.current.size || !attemptId) return;
    const batch = [...pendingSave.current.entries()].map(([qid, v]) => ({ question_id: Number(qid), ...v }));
    pendingSave.current.clear();
    setSaveState({ state: 'saving', at: null });
    try {
      const r = await api.put(`/attempts/${attemptId}/answers`, { answers: batch });
      setSaveState({ state: 'saved', at: r.saved_at });
    } catch (e) {
      for (const b of batch) if (!pendingSave.current.has(b.question_id)) pendingSave.current.set(b.question_id, { response: b.response, selected_option: b.selected_option });
      setSaveState({ state: 'error', at: null });
      if (e.status === 409) load(attemptId);
      else saveTimer.current = setTimeout(flushSave, 4000);
    }
  }, [attemptId, load]);

  const setAnswer = (qid, patch) => {
    setAnswers((a) => {
      const next = { ...(a[qid] || {}), ...patch };
      pendingSave.current.set(qid, { response: next.response ?? null, selected_option: next.selected_option ?? null });
      return { ...a, [qid]: next };
    });
    setSaveState({ state: 'dirty', at: null });
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(flushSave, 1200);
  };
  useEffect(() => {
    const h = (e) => { if (pendingSave.current.size) { flushSave(); e.preventDefault(); } };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [flushSave]);

  // ---------- submit / finish ----------
  const leave = useCallback(async (aid) => {
    stopProctor();
    if (document.fullscreenElement) await document.exitFullscreen().catch(() => {});
    nav(`/student/attempts/${aid}`, { replace: true });
  }, [nav, stopProctor]);

  const submit = useCallback(async (auto = false) => {
    setBusy(true);
    try {
      await flushSave();
      await api.post(`/attempts/${attemptId}/submit`);
      toast.success(auto ? 'Time is up — your exam was submitted' : 'Exam submitted');
      await leave(attemptId);
    } catch (e) {
      if (e.status === 409) { await leave(attemptId); return; }
      toast.error(e.message);
    } finally {
      setBusy(false);
      setConfirmSubmit(false);
    }
  }, [attemptId, flushSave, leave, toast]);

  const finishWriting = useCallback(async (auto = false) => {
    setBusy(true);
    try {
      await api.post(`/attempts/${attemptId}/finish-writing`);
    } catch { /* server may have already moved it */ }
    await load(attemptId);
    stopProctor();
    if (document.fullscreenElement) await document.exitFullscreen().catch(() => {});
    toast[auto ? 'warn' : 'success'](auto ? 'Time is up — pens down. Upload your answer sheets now.' : 'Now photograph or scan every page and upload.');
    setBusy(false);
    setConfirmSubmit(false);
  }, [attemptId, load, stopProctor, toast]);

  useEffect(() => {
    if (!attempt || autoActed.current) return;
    if (phase === 'in_progress' && remaining <= 0 && !offlineSince) {
      autoActed.current = true;
      if (exam.mode === 'paper') finishWriting(true).then(() => { autoActed.current = false; });
      else submit(true);
    }
    if (phase === 'uploading' && uploadRemaining <= 0) {
      autoActed.current = true;
      if (scans.length) submit(true);
      else load(attemptId).then((d) => d.attempt.status !== 'uploading' && leave(attemptId));
    }
  }, [remaining, uploadRemaining, phase]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- scans ----------
  const uploadScans = async (files) => {
    if (!files?.length) return;
    setUploading(true);
    try {
      const fd = new FormData();
      [...files].forEach((f) => fd.append('files', f));
      const d = await api.upload(`/attempts/${attemptId}/scans`, fd);
      setScans(d.scans);
      toast.success(`${files.length} file(s) uploaded`);
    } catch (e) {
      toast.error(e.message);
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };
  const deleteScan = async (s) => {
    await api.del(`/attempts/${attemptId}/scans/${s.id}`).catch((e) => toast.error(e.message));
    setScans((xs) => xs.filter((x) => x.id !== s.id));
  };

  // ---------- notes & help ----------
  const saveNote = async () => {
    try {
      const d = await api.post(`/attempts/${attemptId}/flags/${noteFor.id}/note`, { note: noteText });
      setFlags((xs) => xs.map((f) => (f.id === noteFor.id ? { ...f, student_note: d.flag.student_note } : f)));
      setNoteFor(null);
      setFlagPrompt(null);
      toast.success('Note saved — your instructor will read it when reviewing');
    } catch (e) {
      toast.error(e.message);
    }
  };
  const openHelp = help.find((h) => h.status === 'open');
  const sendHelp = async () => {
    try {
      const d = await api.post(`/attempts/${attemptId}/help`, helpForm);
      setHelp((xs) => [...xs, d.help]);
      setHelpForm({ category: 'question', message: '' });
      toast.success('Sent — your instructor will reply here');
    } catch (e) {
      toast.error(e.message);
    }
  };
  const cancelHelp = async (h) => {
    await api.post(`/attempts/${attemptId}/help/${h.id}/cancel`).catch(() => {});
    setHelp((xs) => xs.map((x) => (x.id === h.id ? { ...x, status: 'closed' } : x)));
  };
  const onFlagAction = (f) => {
    const canAppeal = f.can_appeal ?? ['identity_mismatch', 'identity_unverified'].includes(f.type);
    if (canAppeal) { setAppealFor(f); setAppealReason(''); } else { setNoteFor(f); setNoteText(f.student_note || ''); }
  };

  // ---------- appeals ----------
  const fileAppeal = async () => {
    try {
      const d = await api.post(`/appeals/flags/${appealFor.id}`, { reason: appealReason });
      setAppeals((xs) => [...xs, d.appeal]);
      setFlags((xs) => xs.map((f) => (f.id === appealFor.id ? { ...f, status: 'appealed' } : f)));
      setAppealFor(null);
      setAppealReason('');
      setFlagPrompt(null);
      setDrawer({ appealId: d.appeal.id });
      toast.success('Appeal sent — your instructor has been notified');
    } catch (e) {
      toast.error(e.message);
    }
  };

  const answeredCount = useMemo(() => questions.filter((q) => {
    const a = answers[q.id];
    return a && (a.selected_option != null || (a.response && a.response.trim()));
  }).length, [answers, questions]);
  const openFlags = flags.filter((f) => f.status !== 'dismissed').length;
  const openAppeals = appeals.filter((a) => a.status === 'open');

  if (fatal) return <div className="grid min-h-screen place-items-center p-6"><div className="card max-w-md p-6 text-center"><ShieldAlert className="mx-auto size-8 text-rose-600" /><p className="mt-3">{fatal}</p><button className="btn-primary mt-4" onClick={() => nav('/student')}>Back to my exams</button></div></div>;
  if (!data) return <PageLoader />;

  if (ended) {
    return (
      <div className="grid min-h-screen place-items-center bg-paper p-6">
        <div className="card max-w-md p-8 text-center">
          {ended.status === 'terminated' ? <ShieldAlert className="mx-auto size-10 text-rose-600" /> : <CheckCircle2 className="mx-auto size-10 text-emerald-600" />}
          <h2 className="mt-3 font-display text-3xl">{ended.status === 'terminated' ? 'Your attempt was ended' : 'Exam submitted'}</h2>
          {ended.reason && <p className="mt-2 text-sm text-stone-600">{ended.reason}</p>}
          <p className="mt-2 text-xs text-stone-500">You can still review and appeal any flag from the attempt page.</p>
          <button className="btn-primary mt-6" onClick={() => leave(attemptId)}>Go to my attempt</button>
        </div>
      </div>
    );
  }

  const q = questions[idx];
  const timeTone = remaining < 60000 ? 'bg-rose-600 text-white' : remaining < 5 * 60000 ? 'bg-amber-400 text-ink-900' : 'bg-white/10 text-white';
  const needsFs = settings.requireFullscreen && !fullscreen && phase === 'in_progress';

  return (
    <div className="flex h-screen flex-col bg-paper" style={{ userSelect: settings.blockCopyPaste ? 'none' : undefined }}>
      {/* top bar */}
      <header className="grain flex h-14 shrink-0 items-center gap-3 bg-ink-900 px-4 text-white">
        <Logo dark className="scale-90" />
        <div className="hidden min-w-0 flex-1 md:block"><div className="truncate text-sm font-semibold">{exam.title}</div></div>
        <div className="ml-auto flex items-center gap-2">
          {phase === 'in_progress' && exam.mode === 'online' && (
            <span className="hidden items-center gap-1.5 text-xs text-stone-300 sm:flex">
              {saveState.state === 'saving' && <><Loader2 className="size-3.5 animate-spin" /> Saving…</>}
              {saveState.state === 'saved' && <><CloudUpload className="size-3.5 text-brand-300" /> Saved {fmtTime(saveState.at)}</>}
              {saveState.state === 'dirty' && <>Unsaved changes</>}
              {saveState.state === 'error' && <span className="text-rose-300">Offline — retrying</span>}
            </span>
          )}
          <button onClick={() => setHelpOpen(true)} className="flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1.5 text-xs font-semibold hover:bg-white/20" title="Ask your instructor (text)">
            <LifeBuoy className="size-4" /> Help{openHelp && <span className="size-1.5 rounded-full bg-brand-300" />}
          </button>
          {news.length > 0 && (
            <button onClick={() => setDrawer(drawer === 'news' ? null : 'news')} className="flex items-center gap-1.5 rounded-full px-2.5 py-1.5 text-xs font-semibold hover:bg-white/10" title="Announcements">
              <Megaphone className="size-4" /> {news.length}
            </button>
          )}
          <button onClick={() => setDrawer(drawer === 'flags' ? null : 'flags')} className="flex items-center gap-1.5 rounded-full px-2.5 py-1.5 text-xs font-semibold hover:bg-white/10">
            <Flag className="size-4" /> {openFlags} flags
            {openAppeals.length > 0 && <span className="rounded-full bg-brand-300 px-1.5 text-[10px] text-ink-900">{openAppeals.length} appeal</span>}
          </button>
          {phase === 'in_progress' && <span className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-mono text-sm font-bold ${timeTone}`}><Clock className="size-4" />{clock(remaining)}</span>}
          {phase === 'uploading' && <span className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-mono text-sm font-bold ${uploadRemaining < 120000 ? 'bg-rose-600' : 'bg-violet-600'}`}><Upload className="size-4" />{clock(uploadRemaining)}</span>}
          {phase === 'in_progress' && (exam.mode === 'online'
            ? <button className="btn bg-brand-300 py-1.5 text-ink-900 hover:bg-brand-200" onClick={() => { flushSave(); setConfirmSubmit(true); }}><Send className="size-4" /> Submit</button>
            : <button className="btn bg-brand-300 py-1.5 text-ink-900 hover:bg-brand-200" onClick={() => setConfirmSubmit(true)}><PenLine className="size-4" /> Finished writing</button>)}
        </div>
      </header>

      {viewing && phase === 'in_progress' && (
        <div className="flex items-center gap-2 bg-coral px-4 py-2 text-sm font-semibold text-white">
          <span className="size-2 animate-pulse rounded-full bg-white" />
          {viewing.from} is viewing your camera live ({clock(Math.max(0, viewing.until - now))} left). It is not recorded — just keep working.
        </div>
      )}
      {offlineSince && phase === 'in_progress' && (
        <div className="flex items-center gap-2 bg-amber-400 px-4 py-2 text-sm font-semibold text-ink-900">
          <WifiOff className="size-4 shrink-0" />
          Connection lost — keep working; your answers save automatically when you reconnect. The timer keeps running, and your instructor can see how long you were offline.
        </div>
      )}
      <div className="relative flex min-h-0 flex-1">
        {/* ===== ONLINE ===== */}
        {phase === 'in_progress' && exam.mode === 'online' && (
          <>
            <nav className="hidden w-56 shrink-0 flex-col border-r border-line bg-white p-4 md:flex">
              <div className="text-xs font-bold uppercase tracking-wider text-stone-500">Questions</div>
              <div className="mt-1 text-xs text-stone-500">{answeredCount}/{questions.length} answered</div>
              <div className="mt-3 grid grid-cols-5 gap-1.5">
                {questions.map((qq, i) => {
                  const a = answers[qq.id];
                  const done = a && (a.selected_option != null || (a.response && a.response.trim()));
                  return (
                    <button key={qq.id} onClick={() => setIdx(i)} className={`grid aspect-square place-items-center rounded-lg text-xs font-bold ${i === idx ? 'bg-ink-900 text-white' : done ? 'bg-brand-100 text-brand-800' : 'bg-paper-2 text-stone-500'}`}>{i + 1}</button>
                  );
                })}
              </div>
              {exam.has_pdf && <button type="button" className="mt-5 flex items-center gap-1.5 text-xs font-semibold text-brand-700 hover:underline" onClick={() => setDrawer('pdf')}><FileText className="size-3.5" /> View question paper</button>}
              <div className="mt-auto space-y-1.5 text-[11px] text-stone-500">
                {Object.entries({ mcq: 'Multiple choice', short: 'Short answer', long: 'Long answer' }).map(([t, l]) => <div key={t} className="flex items-center gap-1.5"><QTypeBadge type={t} /> {questions.filter((x) => x.type === t).length} {l.toLowerCase()}</div>)}
              </div>
            </nav>
            <main className="min-w-0 flex-1 overflow-auto">
              {q ? (
                <div className="mx-auto max-w-3xl px-6 py-10">
                  <div className="flex items-center gap-3">
                    <span className="font-display text-5xl text-stone-300">{idx + 1}</span>
                    <QTypeBadge type={q.type} />
                    <span className="text-sm text-stone-500">{q.marks} mark{q.marks === 1 ? '' : 's'}</span>
                  </div>
                  <RichText text={q.text} className="mt-4 text-lg leading-relaxed" />
                  <div className="mt-6">
                    {q.type === 'mcq' && (
                      <div className="space-y-2.5">
                        {q.options.map((o, k) => {
                          const sel = answers[q.id]?.selected_option === k;
                          return (
                            <button key={k} onClick={() => setAnswer(q.id, { selected_option: k })} className={`flex w-full items-center gap-3 rounded-2xl border-2 px-4 py-3.5 text-left transition ${sel ? 'border-ink-900 bg-white shadow-sm' : 'border-line bg-white hover:border-stone-300'}`}>
                              <span className={`grid size-7 shrink-0 place-items-center rounded-full text-xs font-bold ${sel ? 'bg-ink-900 text-white' : 'bg-paper-2 text-stone-600'}`}>{String.fromCharCode(65 + k)}</span>
                              <RichText inline text={o} />
                            </button>
                          );
                        })}
                        {answers[q.id]?.selected_option != null && <button className="text-xs font-semibold text-stone-500 hover:text-ink-900" onClick={() => setAnswer(q.id, { selected_option: null })}>Clear selection</button>}
                      </div>
                    )}
                    {q.type !== 'mcq' && (
                      <>
                        <textarea
                          className={`input font-normal leading-relaxed ${q.type === 'long' ? 'min-h-[22rem]' : 'min-h-36'}`}
                          placeholder={q.type === 'long' ? 'Write your detailed answer here…' : 'Write a short answer…'}
                          value={answers[q.id]?.response || ''}
                          onChange={(e) => setAnswer(q.id, { response: e.target.value })}
                          onBlur={flushSave}
                          spellCheck={false}
                          style={{ userSelect: 'text' }}
                        />
                        <div className="mt-1 text-right text-xs text-stone-400">{(answers[q.id]?.response || '').trim().split(/\s+/).filter(Boolean).length} words</div>
                      </>
                    )}
                  </div>
                  <div className="mt-10 flex justify-between">
                    <button className="btn-outline" disabled={idx === 0} onClick={() => { flushSave(); setIdx(idx - 1); }}><ChevronLeft className="size-4" /> Previous</button>
                    {idx < questions.length - 1
                      ? <button className="btn-primary" onClick={() => { flushSave(); setIdx(idx + 1); }}>Next <ChevronRight className="size-4" /></button>
                      : <button className="btn-brand" onClick={() => { flushSave(); setConfirmSubmit(true); }}>Review & submit</button>}
                  </div>
                </div>
              ) : <div className="p-10 text-center text-stone-500">This exam has no questions.</div>}
            </main>
          </>
        )}

        {/* ===== PAPER: writing ===== */}
        {phase === 'in_progress' && exam.mode === 'paper' && (
          <main className="flex min-w-0 flex-1">
            <div className="min-w-0 flex-1 bg-stone-200">
              {exam.has_pdf
                ? <PdfViewer url={apiUrl(`/files/exams/${exam.id}/paper.pdf`)} />
                : (
                  <div className="mx-auto max-w-3xl space-y-4 overflow-auto p-8">
                    {questions.map((qq, i) => <div key={qq.id} className="card p-5"><div className="flex items-center gap-2"><b>Q{i + 1}</b><QTypeBadge type={qq.type} /><span className="text-xs text-stone-500">{qq.marks} marks</span></div><RichText text={qq.text} className="mt-2" /></div>)}
                  </div>
                )}
            </div>
            <aside className="hidden w-80 shrink-0 flex-col gap-4 overflow-auto border-l border-line bg-white p-4 lg:flex">
              <div className="text-xs font-bold uppercase tracking-wider text-stone-500">Write on your answer sheets</div>
              <p className="text-sm text-stone-700">Number each answer clearly and keep yourself in view of the camera.</p>
              {questions.length > 0 && <div className="text-xs text-stone-500">{questions.length} questions · {questions.reduce((s, x) => s + Number(x.marks), 0)} marks</div>}
              <button className="btn-brand mt-auto" onClick={() => setConfirmSubmit(true)}><PenLine className="size-4" /> I’ve finished writing</button>
            </aside>
          </main>
        )}

        {/* ===== PAPER: upload ===== */}
        {phase === 'uploading' && (
          <main className="flex-1 overflow-auto">
            <div className="mx-auto max-w-3xl px-6 py-10">
              <div className="text-xs font-bold uppercase tracking-[0.2em] text-violet-700">Pens down</div>
              <h1 className="mt-1 font-display text-4xl">Upload your answer sheets</h1>
              <p className="mt-2 text-stone-600">Photograph or scan <b>every page</b> in order (JPG, PNG or PDF, up to 12 MB each). You have <b>{clock(uploadRemaining)}</b> left. Camera monitoring has stopped.</p>
              <div
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => { e.preventDefault(); uploadScans(e.dataTransfer.files); }}
                className="card mt-6 flex flex-col items-center border-2 border-dashed p-10 text-center"
              >
                {uploading ? <Spinner className="size-8" /> : <Upload className="size-8 text-stone-400" />}
                <div className="mt-3 font-semibold">Drop files here</div>
                <input ref={fileRef} type="file" multiple accept="image/jpeg,image/png,image/webp,application/pdf" capture="environment" className="hidden" onChange={(e) => uploadScans(e.target.files)} />
                <button className="btn-primary mt-4" disabled={uploading} onClick={() => fileRef.current.click()}>Choose files</button>
              </div>
              {scans.length > 0 && (
                <div className="mt-6 grid gap-3 sm:grid-cols-2">
                  {scans.map((s, i) => (
                    <div key={s.id} className="card flex items-center gap-3 p-3">
                      {s.mime === 'application/pdf'
                        ? <div className="grid size-14 place-items-center rounded-lg bg-paper-2"><FileText className="size-6 text-stone-500" /></div>
                        : <img src={apiUrl(`/attempts/${attemptId}/scans/${s.id}/file`)} alt="" className="size-14 rounded-lg object-cover" />}
                      <div className="min-w-0 flex-1"><div className="truncate text-sm font-semibold">Page {i + 1}</div><div className="truncate text-xs text-stone-500">{s.original_name} · {fmtBytes(s.size)}</div></div>
                      <button onClick={() => deleteScan(s)} className="text-stone-400 hover:text-rose-600" aria-label="Remove"><Trash2 className="size-4" /></button>
                    </div>
                  ))}
                </div>
              )}
              <button className="btn-brand mt-8 w-full py-3" disabled={!scans.length || busy || uploading} onClick={() => submit(false)}>
                {busy ? <Loader2 className="size-4 animate-spin" /> : <><Send className="size-4" /> Submit {scans.length} page{scans.length === 1 ? '' : 's'}</>}
              </button>
            </div>
          </main>
        )}

        {/* drawer: flags / appeal / pdf */}
        {drawer && (
          <aside className="absolute inset-y-0 right-0 z-30 flex w-full max-w-md flex-col border-l border-line bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-line px-4 py-3">
              <div className="flex gap-1">
                <button onClick={() => setDrawer('flags')} className={`rounded-full px-3 py-1.5 text-sm font-semibold ${drawer === 'flags' ? 'bg-ink-900 text-white' : 'hover:bg-paper'}`}>Flags ({flags.length})</button>
                {news.length > 0 && <button onClick={() => setDrawer('news')} className={`rounded-full px-3 py-1.5 text-sm font-semibold ${drawer === 'news' ? 'bg-ink-900 text-white' : 'hover:bg-paper'}`}>Announcements</button>}
                {appeals.map((a) => (
                  <button key={a.id} onClick={() => setDrawer({ appealId: a.id })} className={`rounded-lg px-3 py-1.5 text-sm font-semibold ${drawer?.appealId === a.id ? 'bg-violet-600 text-white' : 'hover:bg-paper'}`}>
                    <MessageSquare className="mr-1 inline size-3.5" />#{a.id}
                  </button>
                ))}
              </div>
              <button onClick={() => setDrawer(null)} aria-label="Close"><X className="size-5" /></button>
            </div>
            <div className="min-h-0 flex-1 overflow-auto">
              {drawer === 'flags' && (
                <div className="p-4">
                  <p className="mb-3 rounded-2xl bg-paper p-3 text-xs text-stone-700">Everything the proctoring system recorded. <b>A flag is not a penalty</b> — your instructor reviews every flag after the exam. If something was a mistake, add a short note and keep writing. You can appeal once results are released.</p>
                  <FlagList flags={[...flags].reverse()} appeals={appeals} attemptId={attemptId} role="student" onAppeal={onFlagAction} />
                </div>
              )}
              {drawer === 'news' && (
                <div className="space-y-3 p-4">
                  {news.map((n) => (
                    <div key={n.id} className="rounded-2xl bg-brand-50 p-3 ring-1 ring-brand-200">
                      <div className="text-sm text-ink-900">{n.message}</div>
                      <div className="mt-1 text-[11px] text-stone-500">{fmtTime(n.created_at)}</div>
                    </div>
                  ))}
                </div>
              )}
              {drawer === 'pdf' && <PdfViewer url={apiUrl(`/files/exams/${exam.id}/paper.pdf`)} />}
              {drawer?.appealId && <AppealThread key={drawer.appealId} appealId={drawer.appealId} compact onResolved={() => load(attemptId)} />}
            </div>
          </aside>
        )}

        {/* camera self-view */}
        {phase === 'in_progress' && (
          <div className={`absolute bottom-4 ${drawer ? 'left-4' : exam.mode === 'paper' ? 'right-4 lg:right-[21rem]' : 'right-4'} z-20 w-48 overflow-hidden rounded-2xl bg-ink-900 shadow-xl ring-1 ring-black/10`}>
            <video ref={videoRef} muted playsInline className="aspect-[4/3] w-full -scale-x-100 object-cover" />
            <div className="flex flex-wrap gap-1 p-1.5 text-[10px] font-semibold">
              <span className={`rounded px-1.5 py-0.5 ${pStatus.camera === false ? 'bg-rose-500/30 text-rose-100' : 'bg-emerald-500/20 text-emerald-200'}`}>{pStatus.camera === false ? 'camera covered' : 'camera ok'}</span>
              {viewing && <span className="flex items-center gap-1 rounded bg-coral px-1.5 py-0.5 text-white"><span className="size-1.5 animate-pulse rounded-full bg-white" /> instructor viewing</span>}
            </div>
            {camError && <div className="bg-rose-600 p-2 text-[11px] text-white">{camError}</div>}
          </div>
        )}

        {/* latest-flag prompt */}
        {flagPrompt && phase === 'in_progress' && (
          <div className={`rise absolute left-1/2 top-4 z-40 w-[28rem] max-w-[calc(100%-2rem)] -translate-x-1/2 rounded-2xl border bg-white p-4 shadow-2xl ${flagPrompt.urgent ? 'border-rose-300' : 'border-amber-200'}`}>
            <div className="flex items-start gap-3">
              <AlertTriangle className={`mt-0.5 size-5 shrink-0 ${flagPrompt.urgent ? 'text-rose-600' : 'text-amber-600'}`} />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2"><span className="text-sm font-bold">{flagPrompt.flag.label || LABELS[flagPrompt.flag.type]}</span><SeverityBadge severity={flagPrompt.flag.severity} /></div>
                <p className="mt-1 text-xs text-stone-700">{flagPrompt.flag.explanation}</p>
                <p className="mt-1 text-xs text-stone-600">{flagPrompt.flag.repeated ? 'This has happened repeatedly. ' : ''}Nothing is decided now — your instructor reviews flags after the exam. If it was a mistake, add a short note.</p>
                <div className="mt-3 flex gap-2">
                  <button className="btn-primary btn-sm" onClick={() => onFlagAction(flagPrompt.flag)}>{flagPrompt.flag.can_appeal ? 'Appeal' : 'Add a note'}</button>
                  <button className="btn-ghost btn-sm" onClick={() => setFlagPrompt(null)}>Dismiss</button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* full-screen gate */}
        {needsFs && !drawer && (
          <div className="absolute inset-0 z-[35] grid place-items-center bg-ink-950/85 p-6 backdrop-blur">
            <div className="max-w-sm text-center text-white">
              <Maximize className="mx-auto size-10 text-brand-300" />
              <h2 className="mt-3 font-display text-3xl">Return to full-screen</h2>
              <p className="mt-2 text-sm text-stone-300">This exam must be taken in full-screen. Your timer is still running.</p>
              {pStatus.fsGraceUntil && pStatus.fsGraceUntil > now
                ? <p className="mt-3 rounded-xl bg-amber-400/90 px-3 py-2 text-sm font-semibold text-ink-900">Go back within {Math.ceil((pStatus.fsGraceUntil - now) / 1000)} s and nothing is flagged.</p>
                : pStatus.fsGraceUntil ? <p className="mt-3 text-xs text-stone-400">Leaving full-screen was recorded. If it was an accident, add a note to the flag.</p> : null}
              <button className="btn mt-5 bg-brand-300 text-ink-900 hover:bg-brand-200" onClick={enterFs}>Enter full-screen</button>
              {flags.length > 0 && <button className="mt-3 block w-full text-xs text-stone-400 underline" onClick={() => setDrawer('flags')}>View flags / add a note</button>}
            </div>
          </div>
        )}
      </div>

      {/* modals */}
      <Modal open={!!appealFor} onClose={() => setAppealFor(null)} title="Appeal this flag"
        footer={<><button className="btn-ghost" onClick={() => setAppealFor(null)}>Cancel</button><button className="btn-primary" disabled={appealReason.trim().length < 5} onClick={fileAppeal}>Send appeal</button></>}>
        {appealFor && (
          <>
            <div className="mb-4 rounded-xl bg-paper p-3">
              <div className="flex items-center gap-2"><SeverityBadge severity={appealFor.severity} /><span className="text-sm font-semibold">{appealFor.label || LABELS[appealFor.type]}</span><span className="ml-auto font-mono text-[11px] text-stone-400">{fmtTime(appealFor.occurred_at)}</span></div>
              <p className="mt-1 text-xs text-stone-600">{appealFor.explanation}</p>
            </div>
            <Field label="Why should this flag be removed?" hint="Your instructor will review it and reply in the appeal thread.">
              <textarea className="input min-h-28" autoFocus value={appealReason} onChange={(e) => setAppealReason(e.target.value)} placeholder="e.g. My younger brother walked into the room for a few seconds; I asked him to leave." style={{ userSelect: 'text' }} />
            </Field>
          </>
        )}
      </Modal>

      <Modal open={!!warning} onClose={() => setWarning(null)} title={<span className="flex items-center gap-2"><Megaphone className="size-4 text-amber-600" /> Message from your instructor</span>}
        footer={<button className="btn-primary" onClick={() => setWarning(null)}>Understood</button>}>
        <p className="text-stone-800">{warning?.message}</p>
        <p className="mt-2 text-xs text-stone-500">— {warning?.from}</p>
      </Modal>

      <Modal open={confirmSubmit} onClose={() => setConfirmSubmit(false)} title={exam.mode === 'paper' ? 'Finish writing?' : 'Submit your exam?'}
        footer={<><button className="btn-ghost" onClick={() => setConfirmSubmit(false)}>Keep working</button><button className="btn-brand" disabled={busy} onClick={() => (exam.mode === 'paper' ? finishWriting(false) : submit(false))}>{busy ? <Loader2 className="size-4 animate-spin" /> : exam.mode === 'paper' ? 'Pens down — go to upload' : 'Submit now'}</button></>}>
        {exam.mode === 'paper' ? (
          <p className="text-sm text-stone-700">You won’t be able to return to the writing phase. Next you’ll have <b>{exam.upload_grace_min} minutes</b> to upload photos or a scan of every page.</p>
        ) : (
          <>
            <p className="text-sm text-stone-700">You’ve answered <b>{answeredCount}</b> of <b>{questions.length}</b> questions. You can’t change answers after submitting.</p>
            {answeredCount < questions.length && (
              <div className="mt-3 flex flex-wrap gap-1.5">
                {questions.map((qq, i) => {
                  const a = answers[qq.id];
                  const done = a && (a.selected_option != null || (a.response && a.response.trim()));
                  return !done && <button key={qq.id} className="chip bg-amber-100 text-amber-800" onClick={() => { setIdx(i); setConfirmSubmit(false); }}>Q{i + 1} unanswered</button>;
                })}
              </div>
            )}
          </>
        )}
      </Modal>

      {newsBanner && (
        <div className="rise fixed left-1/2 top-16 z-[45] w-[32rem] max-w-[calc(100%-2rem)] -translate-x-1/2 rounded-3xl bg-brand-300 p-4 text-ink-900 shadow-2xl">
          <div className="flex items-start gap-3">
            <Megaphone className="mt-0.5 size-5 shrink-0" />
            <div className="min-w-0 flex-1"><div className="text-xs font-semibold uppercase tracking-wider opacity-70">Announcement to everyone</div><div className="mt-0.5 text-sm font-semibold">{newsBanner.message}</div></div>
            <button className="grid size-8 place-items-center rounded-full bg-ink-900/10 hover:bg-ink-900/20" onClick={() => setNewsBanner(null)} aria-label="Close"><X className="size-4" /></button>
          </div>
        </div>
      )}

      {/* note on a flag (instead of a live appeal) */}
      <Modal open={!!noteFor} onClose={() => setNoteFor(null)} title="Add a note to this flag"
        footer={<><button className="btn-ghost" onClick={() => setNoteFor(null)}>Cancel</button><button className="btn-primary" disabled={noteText.trim().length < 3} onClick={saveNote}><StickyNote className="size-4" /> Save note</button></>}>
        {noteFor && (
          <>
            <div className="mb-4 rounded-2xl bg-white p-3">
              <div className="flex items-center gap-2"><SeverityBadge severity={noteFor.severity} /><span className="text-sm font-semibold">{noteFor.label || LABELS[noteFor.type]}</span><span className="ml-auto font-mono text-[11px] text-stone-400">{fmtTime(noteFor.occurred_at)}</span></div>
              <p className="mt-1 text-xs text-stone-600">{noteFor.explanation}</p>
            </div>
            <Field label="What happened?" hint="Your instructor reads notes when reviewing flags after the exam — no need to wait for a reply. Keep writing!">
              <textarea className="input min-h-24" autoFocus value={noteText} onChange={(e) => setNoteText(e.target.value)} placeholder="e.g. The power went out for a minute." style={{ userSelect: 'text' }} />
            </Field>
          </>
        )}
      </Modal>

      {/* help: the one way to reach the instructor during the exam */}
      <Modal open={helpOpen} onClose={() => setHelpOpen(false)} title="Ask for help"
        footer={openHelp
          ? <><button className="btn-ghost" onClick={() => cancelHelp(openHelp)}>Withdraw request</button><button className="btn-primary" onClick={() => setHelpOpen(false)}>Back to exam</button></>
          : <><button className="btn-ghost" onClick={() => setHelpOpen(false)}>Cancel</button><button className="btn-primary" disabled={helpForm.message.trim().length < 3} onClick={sendHelp}><Send className="size-4" /> Send</button></>}>
        {openHelp ? (
          <div className="rounded-2xl bg-white p-4 text-sm">
            <div className="flex items-center gap-2 font-semibold"><Loader2 className="size-4 animate-spin text-stone-400" /> Waiting for your instructor</div>
            <p className="mt-2 text-stone-700">“{openHelp.message}”</p>
            <p className="mt-2 text-xs text-stone-500">Their reply will pop up on your screen. Keep working meanwhile — check announcements too, your question may already be answered.</p>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-2">
              {[['question', 'Question unclear'], ['technical', 'Technical problem'], ['other', 'Something else']].map(([v, l]) => (
                <button key={v} type="button" onClick={() => setHelpForm((f) => ({ ...f, category: v }))} className={`pill ${helpForm.category === v ? 'bg-ink-900 text-white' : 'bg-white text-stone-700 hover:bg-paper-2'}`}>{l}</button>
              ))}
            </div>
            <Field label="Your message"><textarea className="input min-h-24" value={helpForm.message} onChange={(e) => setHelpForm((f) => ({ ...f, message: e.target.value }))} placeholder="e.g. Q3 says 4×3 but the table is 4×4" style={{ userSelect: 'text' }} /></Field>
            {news.length > 0 && <p className="text-xs text-stone-500">Tip: read the {news.length} announcement{news.length > 1 ? 's' : ''} first — it may already be answered.</p>}
          </div>
        )}
        {help.filter((h) => h.status === 'answered').slice(-3).reverse().map((h) => (
          <div key={h.id} className="mt-3 rounded-2xl bg-brand-50 p-3 text-sm ring-1 ring-brand-200">
            <div className="text-xs text-stone-500">You asked: “{h.message}”</div>
            <div className="mt-1 font-semibold">{h.reply}</div>
          </div>
        ))}
      </Modal>
    </div>
  );
}
