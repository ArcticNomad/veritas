import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, XCircle, Loader2, Globe, Wifi, Mic, Maximize, HardDrive, MonitorCheck, RefreshCw } from 'lucide-react';
import { api } from '../../lib/api.js';
import { getSocket } from '../../lib/socket.js';
import { PageHeader, Tabs, fmtDateTime, useToast } from '@veritas/ui';
import { SystemCheck as CameraCheck } from './ExamLobby.jsx';

function Row({ state, icon: Icon, title, detail, optional }) {
  return (
    <div className="flex items-start gap-3 py-3">
      <div className={`grid size-9 shrink-0 place-items-center rounded-xl ${state === 'ok' ? 'bg-emerald-100 text-emerald-700' : state === 'fail' ? (optional ? 'bg-amber-100 text-amber-800' : 'bg-rose-100 text-rose-700') : 'bg-brand-100 text-brand-700'}`}>
        {state === 'ok' ? <CheckCircle2 className="size-5" /> : state === 'fail' ? <XCircle className="size-5" /> : state === 'run' ? <Loader2 className="size-5 animate-spin" /> : <Icon className="size-5" />}
      </div>
      <div><div className="text-sm font-semibold">{title}{optional && <span className="ml-1 text-xs font-normal text-stone-500">(optional)</span>}</div>{detail && <div className="text-xs text-stone-600">{detail}</div>}</div>
    </div>
  );
}

async function checkBrowser() {
  const ua = navigator.userAgent;
  const m = ua.match(/(Edg|Chrome|Firefox|Version)\/(\d+)/);
  const problems = [];
  if (typeof WebAssembly !== 'object') problems.push('WebAssembly is disabled');
  if (!navigator.mediaDevices?.getUserMedia) problems.push('camera API unavailable');
  if (!document.documentElement.requestFullscreen) problems.push('full-screen not supported');
  if (/Firefox/.test(ua) && Number(m?.[2]) < 115) problems.push('Firefox is too old');
  if (/Chrome/.test(ua) && Number(m?.[2]) < 110) problems.push('Chrome is too old');
  if (/iPhone|Android.+Mobile/.test(ua)) problems.push('use a laptop or desktop, not a phone');
  const name = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'Unknown browser';
  return problems.length ? { ok: false, detail: `${name}: ${problems.join(', ')}` } : { ok: true, detail: `${name} ${m?.[2] || ''} — supported` };
}

async function checkNetwork() {
  const times = [];
  for (let i = 0; i < 4; i++) {
    const t0 = performance.now();
    try { await api.get('/health'); } catch { return { ok: false, detail: 'Could not reach the Veritas server' }; }
    times.push(performance.now() - t0);
  }
  times.sort((a, b) => a - b);
  const ms = Math.round(times[1]);
  const s = getSocket();
  const live = s.connected || await new Promise((res) => { const t = setTimeout(() => res(false), 5000); s.once('connect', () => { clearTimeout(t); res(true); }); });
  if (!live) return { ok: false, detail: `Server reachable (${ms} ms) but the live connection is blocked — try another network` };
  return ms > 1500 ? { ok: false, detail: `Very slow connection (${ms} ms). Move closer to Wi-Fi or use mobile data as backup.` } : { ok: true, detail: `${ms} ms round-trip, live connection OK` };
}

async function checkMic() {
  try {
    const s = await navigator.mediaDevices.getUserMedia({ audio: true });
    s.getTracks().forEach((t) => t.stop());
    return { ok: true, detail: 'Needed only for voice calls with your instructor during appeals' };
  } catch {
    return { ok: false, detail: 'Blocked — you can still appeal by text chat' };
  }
}

function checkStorage() {
  try {
    localStorage.setItem('veritas:probe', '1');
    localStorage.removeItem('veritas:probe');
    return { ok: true, detail: 'Answers can be kept locally if your connection drops' };
  } catch {
    return { ok: false, detail: 'Browser storage is blocked (private mode?)' };
  }
}

/** Students can run this days before an exam; the result is shown to their instructors. */
export default function SystemCheckPage() {
  const toast = useToast();
  const [mode, setMode] = useState('online');
  const [res, setRes] = useState({});
  const [face, setFace] = useState(null);
  const [last, setLast] = useState(null);
  const [saved, setSaved] = useState(null);
  const [run, setRun] = useState(0);
  const sent = useRef(false);

  useEffect(() => { api.get('/student/system-check').then((d) => setLast(d.last)).catch(() => {}); }, []);
  useEffect(() => {
    let cancelled = false;
    setRes({});
    setSaved(null);
    sent.current = false;
    (async () => {
      const set = (k, v) => !cancelled && setRes((r) => ({ ...r, [k]: v }));
      set('browser', await checkBrowser());
      set('storage', checkStorage());
      set('fullscreen', { ok: !!document.documentElement.requestFullscreen, detail: document.documentElement.requestFullscreen ? 'Supported — you will be asked to go full-screen' : 'Not supported in this browser' });
      set('network', await checkNetwork());
      set('microphone', await checkMic());
    })();
    return () => { cancelled = true; };
  }, [run]);

  const faceOk = face?.ok === true;
  const all = { ...res, camera: { ok: faceOk || face != null, detail: '' }, face: { ok: faceOk } };
  const required = ['browser', 'network'];
  const done = required.every((k) => res[k]) && res.microphone;

  // save once the automatic checks are done and the camera/face step has passed (or after 25 s without a face)
  useEffect(() => {
    if (!done || sent.current) return undefined;
    const send = async () => {
      if (sent.current) return;
      sent.current = true;
      const results = Object.fromEntries(Object.entries(all).map(([k, v]) => [k, { ok: !!v?.ok, detail: (v?.detail || '').slice(0, 300) }]));
      try {
        const d = await api.post('/student/system-check', { results });
        setSaved(d);
        setLast({ passed: d.passed, at: d.at });
      } catch (e) {
        toast.error(e.message);
      }
    };
    if (faceOk) { send(); return undefined; }
    const t = setTimeout(send, 25000);
    return () => clearTimeout(t);
  }, [done, faceOk]); // eslint-disable-line react-hooks/exhaustive-deps

  const st = (k) => (res[k] ? (res[k].ok ? 'ok' : 'fail') : 'run');

  return (
    <>
      <PageHeader eyebrow="Before your exam" title="System check"
        subtitle="Run this a few days before an exam on the same laptop, browser and internet you’ll use. Your instructor can see whether you passed." />
      {last && (
        <div className={`mb-5 flex items-center gap-2 rounded-xl px-4 py-3 text-sm ${last.passed ? 'bg-emerald-50 text-emerald-900' : 'bg-amber-50 text-amber-900'}`}>
          {last.passed ? <CheckCircle2 className="size-4" /> : <XCircle className="size-4" />}
          Last check {fmtDateTime(last.at)}: <b>{last.passed ? 'passed' : 'needs attention'}</b>
          {saved && <span className="ml-auto text-xs">Saved just now</span>}
        </div>
      )}
      <div className="grid gap-6 lg:grid-cols-2">
        <div>
          <Tabs tabs={[{ value: 'online', label: 'Online exam' }, { value: 'paper', label: 'Paper exam' }]} value={mode} onChange={(v) => { setMode(v); setFace(null); }} />
          <CameraCheck key={mode} mode={mode} onReady={(r) => setFace(r ? { ok: true } : { ok: false })} />
        </div>
        <div className="card divide-y divide-line px-5">
          <Row state={st('browser')} icon={Globe} title="Browser" detail={res.browser?.detail} />
          <Row state={st('network')} icon={Wifi} title="Internet connection" detail={res.network?.detail} />
          <Row state={st('fullscreen')} icon={Maximize} title="Full-screen" detail={res.fullscreen?.detail} />
          <Row state={st('storage')} icon={HardDrive} title="Browser storage" detail={res.storage?.detail} />
          <Row state={st('microphone')} icon={Mic} title="Microphone" detail={res.microphone?.detail} optional />
          <Row state={faceOk ? 'ok' : 'run'} icon={MonitorCheck} title={mode === 'paper' ? 'Camera & posture' : 'Camera & face'} detail={faceOk ? 'Seen clearly' : 'Follow the instructions on the camera preview'} />
          <div className="flex items-center justify-between py-3">
            <button className="btn-ghost btn-sm" onClick={() => setRun((x) => x + 1)}><RefreshCw className="size-3.5" /> Run again</button>
            {saved && (saved.passed
              ? <span className="text-sm font-semibold text-emerald-700">All set for exam day ✓</span>
              : <span className="text-sm font-semibold text-amber-700">Fix: {saved.failed.join(', ')}</span>)}
          </div>
        </div>
      </div>
      <p className="mt-6 text-sm text-stone-600">Want a full rehearsal? If your instructor published a <b>practice exam</b>, you’ll find it on <Link to="/student" className="font-semibold text-brand-700">My exams</Link>.</p>
    </>
  );
}
