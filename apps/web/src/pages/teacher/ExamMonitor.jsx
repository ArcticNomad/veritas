import { useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  Radio, MessageCircleWarning, Ban, Users, Maximize, AppWindow, WifiOff, ShieldCheck, ShieldAlert, Bell, BellOff, Search,
  Clock, PanelRightClose, PanelRightOpen, Plus, Megaphone, LifeBuoy, Video,
} from 'lucide-react';
import { api } from '../../lib/api.js';
import { emitAck } from '../../lib/socket.js';
import { useLoad, useNow, useOnConnect, useSocketEvent } from '../../lib/hooks.js';
import { useToast } from '@veritas/ui';
import { PageHeader, PageLoader, ErrorBox, Empty, StatusBadge, SeverityBadge, Modal, Field } from '@veritas/ui';
import { ago, clock, fmtTime } from '@veritas/ui';
import ExamNav from '../../components/ExamNav.jsx';
import MonitorComms from '../../components/MonitorComms.jsx';
import CameraViewer from '../../components/CameraViewer.jsx';

const OFFLINE_MS = 20000;
const store = {
  get: (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* ignore */ } },
};

/** Two short tones — only for new appeals, so it stays meaningful. */
function useChime() {
  const ctx = useRef(null);
  return () => {
    try {
      ctx.current ??= new (window.AudioContext || window.webkitAudioContext)();
      const c = ctx.current;
      [0, 0.18].forEach((d, i) => {
        const o = c.createOscillator();
        const g = c.createGain();
        o.frequency.value = i ? 880 : 660;
        g.gain.setValueAtTime(0.0001, c.currentTime + d);
        g.gain.exponentialRampToValueAtTime(0.25, c.currentTime + d + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + d + 0.16);
        o.connect(g).connect(c.destination);
        o.start(c.currentTime + d);
        o.stop(c.currentTime + d + 0.18);
      });
    } catch { /* audio blocked until the page is clicked */ }
  };
}

function Dot({ tone, title }) {
  const cls = { live: 'bg-emerald-500 pulse-ring text-emerald-500', off: 'bg-rose-500', idle: 'bg-stone-300' }[tone];
  return <span className={`relative inline-block size-2 shrink-0 rounded-full ${cls}`} title={title} />;
}

const Icon = ({ ok, icon: I, title }) => (ok == null ? <span className="inline-block size-4" /> : <I className={`size-4 ${ok ? 'text-emerald-600' : 'text-rose-600'}`} title={title} />);

export default function ExamMonitor() {
  const { id } = useParams();
  const toast = useToast();
  const now = useNow(1000);
  const chime = useChime();
  const { data, error, loading, reload, setData } = useLoad(() => api.get(`/exams/${id}/monitor`), [id]);
  const [live, setLive] = useState({}); // attemptId -> {status, at, answered}
  const [action, setAction] = useState(null); // {type, attempt}
  const [text, setText] = useState('');
  const [sound, setSound] = useState(() => store.get('veritas:monitor:sound', true));
  const [feed, setFeed] = useState(() => store.get('veritas:monitor:feed', true));
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState('all'); // all | attention | active | done
  const [helpCount, setHelpCount] = useState(0);
  const [helpBy, setHelpBy] = useState(new Set());
  const [cam, setCam] = useState(null); // attempt being viewed

  useOnConnect(() => { emitAck('monitor:join', { examId: Number(id) }).catch((e) => toast.error(e.message)); }, [id]);

  const patchAttempt = (aid, fn) => setData((d) => d && ({ ...d, attempts: d.attempts.map((a) => (a.id === aid ? fn(a) : a)) }));

  useSocketEvent('monitor:flag', (f) => {
    if (f.exam_id !== Number(id)) return;
    setData((d) => d && ({ ...d, recent_flags: [f, ...d.recent_flags].slice(0, 100) }));
    patchAttempt(f.attempt_id, (a) => ({ ...a, flag_total: a.flag_total + 1, [`flag_${f.severity}`]: a[`flag_${f.severity}`] + 1 }));
  });
  useSocketEvent('monitor:attempt', (m) => {
    if (m.new) { reload(); return; }
    patchAttempt(m.id, (a) => ({ ...a, status: m.status ?? a.status, scan_count: m.scans ?? a.scan_count }));
  });
  useSocketEvent('monitor:heartbeat', (h) => {
    setLive((l) => ({ ...l, [h.id]: { ...(l[h.id] || {}), status: h.status, at: h.at } }));
    patchAttempt(h.id, (a) => ({ ...a, online: true, last_seen_at: h.at }));
  });
  useSocketEvent('monitor:reconnect', (r) => {
    patchAttempt(r.id, (a) => ({ ...a, deadline_at: r.deadline_at, disconnects: (a.disconnects || 0) + 1 }));
  });
  useSocketEvent('monitor:presence', (p) => patchAttempt(p.id, (a) => ({ ...a, online: p.online })));
  useSocketEvent('monitor:progress', (p) => setLive((l) => ({ ...l, [p.id]: { ...(l[p.id] || {}), answered: p.answered } })));
  useSocketEvent('monitor:appeal', (p) => {
    patchAttempt(p.attempt_id, (a) => ({ ...a, appeal_open: Math.max(0, a.appeal_open + (p.status === 'open' ? 1 : -1)) }));
    setData((d) => d && ({ ...d, recent_flags: d.recent_flags.map((f) => (f.id === p.flag_id ? { ...f, status: p.status === 'open' ? 'appealed' : p.status === 'accepted' ? 'dismissed' : 'upheld', appeal_id: p.id } : f)) }));
    if (p.status === 'open') {
      if (sound) chime();
      toast.warn(`New appeal from ${p.student_name || 'a student'}`, { body: 'Open the student row to respond.' });
    }
  });

  const rows = useMemo(() => {
    if (!data) return [];
    return data.attempts.map((a) => {
      const isActive = ['in_progress', 'uploading'].includes(a.status);
      const offline = isActive && (!a.online || (a.last_seen_at && now - a.last_seen_at > OFFLINE_MS));
      const reasons = [];
      if (a.appeal_open) reasons.push('appeal');
      if (helpBy.has(a.id)) reasons.push('help');
      if (a.flag_high) reasons.push('high flag');
      if (a.identity_status === 'unverified') reasons.push('ID');
      if (offline) reasons.push('offline');
      const st = live[a.id]?.status || {};
      if (isActive && st.fullscreen === false) reasons.push('windowed');
      const attention = isActive ? reasons.length > 0 : a.appeal_open > 0;
      const rank = (a.appeal_open ? 100 : 0) + a.flag_high * 10 + (a.identity_status === 'unverified' ? 20 : 0) + (offline ? 5 : 0) + a.flag_medium;
      return { ...a, isActive, offline, reasons, attention, rank };
    });
  }, [data, live, now, helpBy]);

  if (loading && !data) return <PageLoader />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  const { exam, not_started: notStarted, recent_flags: flags } = data;
  const active = rows.filter((a) => a.isActive);
  const attention = rows.filter((a) => a.attention);
  const term = q.trim().toLowerCase();
  const shown = rows
    .filter((a) => (filter === 'attention' ? a.attention : filter === 'active' ? a.isActive : filter === 'done' ? !a.isActive : true))
    .filter((a) => !term || a.student_name.toLowerCase().includes(term) || (a.reg_no || '').toLowerCase().includes(term))
    .sort((x, y) => (y.attention - x.attention) || (y.rank - x.rank) || (y.isActive - x.isActive) || x.student_name.localeCompare(y.student_name));

  const doAction = async () => {
    try {
      if (action.type === 'warn') await api.post(`/attempts/${action.attempt.id}/warn`, { message: text });
      if (action.type === 'end') await api.post(`/attempts/${action.attempt.id}/terminate`, { reason: text });
      if (action.type === 'extend') await api.post(`/attempts/${action.attempt.id}/extend`, { minutes: Number(text) });
      toast.success(action.type === 'warn' ? 'Warning sent' : action.type === 'end' ? 'Attempt ended' : 'Time extended');
      setAction(null);
      setText('');
      reload();
    } catch (e) {
      toast.error(e.message);
    }
  };
  const toggle = (setter, key) => setter((v) => { store.set(key, !v); return !v; });

  return (
    <>
      <PageHeader back={{ to: '/teacher/exams', label: 'Exams' }} eyebrow={<span className="flex items-center gap-2"><Radio className="size-3.5" /> {exam.course_title || 'Live monitor'}</span>} title={exam.title}
        subtitle={`${active.length} writing · ${rows.length - active.length} finished · ${notStarted.length} not started`}
        actions={<>
          <button className="btn-ghost" onClick={() => { if (!sound) chime(); toggle(setSound, 'veritas:monitor:sound'); }} title="Sound for new appeals only">{sound ? <><Bell className="size-4" /> Sound on</> : <><BellOff className="size-4" /> Muted</>}</button>
          <button className="btn-ghost" onClick={() => toggle(setFeed, 'veritas:monitor:feed')} title={feed ? 'Hide the flag feed' : 'Show the flag feed'}>{feed ? <PanelRightClose className="size-4" /> : <PanelRightOpen className="size-4" />} Help & announcements{helpCount > 0 && <span className="grid min-w-5 place-items-center rounded-full bg-coral px-1 text-[10px] font-bold text-white">{helpCount}</span>}</button>
        </>} />
      <ExamNav exam={exam} live={active.length} />

      <div className="mb-3 flex flex-wrap items-center gap-2">
        {[['all', `All ${rows.length}`], ['attention', `Needs attention ${attention.length}`], ['active', `Writing ${active.length}`], ['done', `Finished ${rows.length - active.length}`]].map(([v, l]) => (
          <button key={v} onClick={() => setFilter(v)} className={`rounded-full px-3 py-1 text-xs font-semibold ${filter === v ? 'bg-ink-900 text-white' : v === 'attention' && attention.length ? 'bg-rose-50 text-rose-700' : 'bg-white text-stone-600 ring-1 ring-line'}`}>{l}</button>
        ))}
        <div className="relative ml-auto">
          <Search className="absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-stone-400" />
          <input className="input w-56 py-1.5 pl-8 text-sm" placeholder="Find student or reg no" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
      </div>

      <div className={`grid gap-6 ${feed ? 'xl:grid-cols-[1fr_20rem]' : ''}`}>
        <div className="min-w-0">
          {rows.length === 0 ? <Empty icon={Users} title="Waiting for students" body="Students appear here the moment they start." /> : (
            <div className="card overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="border-b border-line bg-paper/60 text-left text-[11px] uppercase tracking-wider text-stone-500">
                  <tr>
                    <th className="px-3 py-2">Student</th>
                    <th className="px-2 py-2">Status</th>
                    <th className="px-2 py-2">Time left</th>
                    <th className="px-2 py-2" title="Full-screen · on the exam tab · identity">Checks</th>
                    <th className="px-2 py-2">{exam.mode === 'paper' ? 'Scans' : 'Done'}</th>
                    <th className="px-2 py-2">Flags H·M·L</th>
                    <th className="px-2 py-2" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {shown.map((a) => {
                    const l = live[a.id] || {};
                    const st = l.status || {};
                    return (
                      <tr key={a.id} className={a.appeal_open ? 'bg-violet-50/70' : a.attention && a.isActive ? 'bg-rose-50/50' : ''}>
                        <td className="px-3 py-2">
                          <div className="flex items-center gap-2">
                            <Dot tone={!a.isActive ? 'idle' : a.offline ? 'off' : 'live'} title={a.offline ? `Offline ${a.last_seen_at ? ago(a.last_seen_at) : ''}` : 'Connected'} />
                            <Link to={`/teacher/attempts/${a.id}`} className="truncate font-semibold hover:underline">{a.student_name}</Link>
                            {a.appeal_open > 0 && <span className="chip bg-violet-600 text-white"><MessageCircleWarning className="size-3" />{a.appeal_open}</span>}
                            {helpBy.has(a.id) && <span className="chip bg-coral text-white" title="Waiting for your reply in the Help tab"><LifeBuoy className="size-3" />help</span>}
                          </div>
                          <div className="pl-4 text-[11px] text-stone-500">{a.reg_no || a.student_email}{a.offline && <span className="ml-1 font-semibold text-rose-600"><WifiOff className="inline size-3" /> offline {a.last_seen_at ? ago(a.last_seen_at) : ''}</span>}</div>
                        </td>
                        <td className="px-2 py-2"><StatusBadge status={a.status} /></td>
                        <td className="px-2 py-2 font-mono text-xs">{a.status === 'in_progress' ? <span className={a.deadline_at - now < 5 * 60000 ? 'font-bold text-rose-600' : ''}>{clock(a.deadline_at - now)}</span> : a.status === 'uploading' ? 'uploading' : '—'}</td>
                        <td className="px-2 py-2">
                          {a.isActive ? (
                            <div className="flex items-center gap-1.5">
                              <Icon ok={st.fullscreen} icon={Maximize} title={st.fullscreen ? 'Full-screen' : 'Not full-screen'} />
                              <Icon ok={st.visible} icon={AppWindow} title={st.visible ? 'On the exam tab' : 'Tab hidden'} />
                              {a.identity_status === 'verified' && <ShieldCheck className="size-4 text-emerald-600" title="Identity verified" />}
                              {a.identity_status === 'unverified' && <ShieldAlert className="size-4 text-rose-600" title="Started without a face match" />}
                            </div>
                          ) : a.identity_status === 'unverified' ? <ShieldAlert className="size-4 text-rose-600" title="Started without a face match" /> : null}
                        </td>
                        <td className="px-2 py-2 text-xs text-stone-600">{exam.mode === 'paper' ? a.scan_count : l.answered ?? '—'}</td>
                        <td className="px-2 py-2 text-xs tabular-nums">
                          <span className={a.flag_high ? 'font-bold text-rose-600' : 'text-stone-400'}>{a.flag_high}</span>
                          <span className="text-stone-300"> · </span>
                          <span className={a.flag_medium ? 'font-semibold text-amber-600' : 'text-stone-400'}>{a.flag_medium}</span>
                          <span className="text-stone-300"> · </span>
                          <span className="text-stone-400">{a.flag_low}</span>
                        </td>
                        <td className="whitespace-nowrap px-2 py-2 text-right">
                          {a.status === 'in_progress' && exam.settings?.allowCameraView && (
                            <button className="btn-ghost btn-sm" title={a.offline ? 'Student is offline' : 'View camera live (2 min, student is told, not recorded)'} disabled={a.offline || !!cam} onClick={() => setCam(a)}><Video className="size-3.5" /></button>
                          )}
                          {a.isActive && <>
                            <button className="btn-ghost btn-sm" title="Send a warning" onClick={() => { setAction({ type: 'warn', attempt: a }); setText('Please stay on the exam tab and keep your face visible.'); }}><Megaphone className="size-3.5" /></button>
                            {a.status === 'in_progress' && <button className="btn-ghost btn-sm" title="Add time" onClick={() => { setAction({ type: 'extend', attempt: a }); setText('5'); }}><Plus className="size-3.5" /><Clock className="size-3.5" /></button>}
                            <button className="btn-ghost btn-sm text-rose-700" title="End attempt" onClick={() => { setAction({ type: 'end', attempt: a }); setText(''); }}><Ban className="size-3.5" /></button>
                          </>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {shown.length === 0 && <div className="p-6 text-center text-sm text-stone-500">No students match.</div>}
            </div>
          )}
          {notStarted.length > 0 && (
            <details className="mt-4">
              <summary className="cursor-pointer text-xs font-bold uppercase tracking-wider text-stone-500">Not started ({notStarted.length})</summary>
              <div className="mt-2 flex flex-wrap gap-1.5">{notStarted.map((s) => <span key={s.id} className="chip bg-white text-stone-600 ring-1 ring-line">{s.name}</span>)}</div>
            </details>
          )}
        </div>

        {feed && (
          <aside>
            <MonitorComms examId={id} flags={flags} onHelpCount={(n, list) => { setHelpCount(n); setHelpBy(new Set(list.map((h) => h.attempt_id))); }} />
          </aside>
        )}
      </div>

      {cam && <CameraViewer attempt={cam} onClose={() => setCam(null)} />}

      <Modal open={!!action} onClose={() => setAction(null)}
        title={action?.type === 'warn' ? `Warn ${action?.attempt.student_name}` : action?.type === 'end' ? `End ${action?.attempt.student_name}'s attempt` : `Extend time for ${action?.attempt.student_name}`}
        footer={<><button className="btn-ghost" onClick={() => setAction(null)}>Cancel</button><button className={action?.type === 'end' ? 'btn-danger' : 'btn-primary'} disabled={!text.trim() || (action?.type === 'end' && text.trim().length < 3)} onClick={doAction}>{action?.type === 'warn' ? 'Send warning' : action?.type === 'end' ? 'End attempt' : 'Extend'}</button></>}>
        {action?.type === 'extend' ? (
          <Field label="Extra minutes"><input type="number" min={1} max={240} className="input" value={text} onChange={(e) => setText(e.target.value)} /></Field>
        ) : (
          <Field label={action?.type === 'warn' ? 'Message shown on the student’s screen' : 'Reason (shown to the student)'}>
            <textarea className="input min-h-24" value={text} onChange={(e) => setText(e.target.value)} />
          </Field>
        )}
        {action?.type === 'end' && <p className="mt-3 text-xs text-stone-500">The student’s answers so far are submitted. They can still appeal their flags.</p>}
      </Modal>
    </>
  );
}
