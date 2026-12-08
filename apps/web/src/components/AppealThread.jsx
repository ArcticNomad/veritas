import { useEffect, useRef, useState } from 'react';
import { Phone, PhoneOff, PhoneIncoming, Mic, MicOff, Send, Check, X, Clock, Repeat } from 'lucide-react';
import { api, apiUrl } from '../lib/api.js';
import { emitAck } from '../lib/socket.js';
import { useNow, useOnConnect, useSocketEvent } from '../lib/hooks.js';
import { useVoiceCall } from '../lib/useVoiceCall.js';
import { useAuth } from '../lib/auth.jsx';
import { useToast, useConfirm } from '@veritas/ui';
import { SeverityBadge, Spinner, Modal, Field } from '@veritas/ui';
import { clock, fmtTime } from '@veritas/ui';

const STATUS = {
  open: 'bg-violet-100 text-violet-800',
  accepted: 'bg-emerald-100 text-emerald-800',
  rejected: 'bg-rose-100 text-rose-800',
};

function CallBar({ v, canCall }) {
  const now = useNow(1000);
  if (v.state === 'idle') {
    // only instructors start calls; students answer when called
    return canCall
      ? <button className="btn-outline btn-sm" onClick={v.call}><Phone className="size-3.5" /> Voice call</button>
      : <span className="text-[11px] text-stone-500">Your instructor may call you here</span>;
  }
  if (v.state === 'incoming') {
    return (
      <div className="flex items-center gap-2 rounded-xl bg-brand-50 px-3 py-1.5 ring-1 ring-brand-200">
        <PhoneIncoming className="size-4 animate-bounce text-brand-700" />
        <span className="text-xs font-semibold">{v.peer?.name} is calling…</span>
        <button className="btn-brand btn-sm" onClick={v.accept}>Answer</button>
        <button className="btn-ghost btn-sm text-rose-700" onClick={v.decline}>Decline</button>
      </div>
    );
  }
  return (
    <div className="flex items-center gap-2 rounded-xl bg-ink-900 px-3 py-1.5 text-white">
      <span className="relative size-2 rounded-full bg-brand-400 text-brand-400 pulse-ring" />
      <span className="text-xs font-semibold">
        {v.state === 'calling' && 'Ringing…'}
        {v.state === 'connecting' && 'Connecting…'}
        {v.state === 'active' && `On call · ${clock(now - v.since)}`}
      </span>
      {v.state === 'active' && (
        <button onClick={v.toggleMute} className="rounded-lg p-1 hover:bg-white/10" aria-label={v.muted ? 'Unmute' : 'Mute'}>
          {v.muted ? <MicOff className="size-4 text-rose-300" /> : <Mic className="size-4" />}
        </button>
      )}
      <button onClick={v.hangup} className="rounded-lg bg-rose-600 p-1 hover:bg-rose-700" aria-label="Hang up"><PhoneOff className="size-4" /></button>
    </div>
  );
}

export default function AppealThread({ appealId, compact = false, onResolved }) {
  const { user } = useAuth();
  const toast = useToast();
  const confirm = useConfirm();
  const [data, setData] = useState(null);
  const [msgs, setMsgs] = useState([]);
  const [text, setText] = useState('');
  const [typing, setTyping] = useState(null);
  const [peerOnline, setPeerOnline] = useState(false);
  const [resolve, setResolve] = useState(null);
  const [note, setNote] = useState('');
  const endRef = useRef(null);
  const typingTimer = useRef(null);
  const lastTyping = useRef(0);
  const v = useVoiceCall(Number(appealId));

  useEffect(() => {
    setData(null);
    api.get(`/appeals/${appealId}`).then((d) => { setData(d.appeal); setMsgs(d.messages); }).catch((e) => toast.error(e.message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [appealId]);

  useOnConnect(() => {
    emitAck('appeal:join', { appealId: Number(appealId) })
      .then((r) => setPeerOnline((r.peers || []).some((p) => p.id !== user.id)))
      .catch(() => {});
  }, [appealId]);
  useEffect(() => () => { emitAck('appeal:leave', { appealId: Number(appealId) }).catch(() => {}); }, [appealId]);

  useSocketEvent('appeal:message', (m) => {
    if (m.appeal_id !== Number(appealId)) return;
    setMsgs((xs) => (xs.some((x) => x.id === m.id) ? xs : [...xs, m]));
    setTyping(null);
  });
  useSocketEvent('appeal:typing', (t) => {
    if (t.appealId !== Number(appealId)) return;
    setTyping(t.name);
    clearTimeout(typingTimer.current);
    typingTimer.current = setTimeout(() => setTyping(null), 2500);
  });
  useSocketEvent('appeal:presence', (p) => { if (p.appealId === Number(appealId) && p.user.id !== user.id) setPeerOnline(p.online); });
  useSocketEvent('appeal:resolved', (d) => { if (d.id === Number(appealId)) { setData(d); onResolved?.(d); } });

  useEffect(() => { endRef.current?.scrollIntoView({ block: 'end' }); }, [msgs.length, typing]);
  useEffect(() => { if (v.error) { toast.warn(v.error); v.clearError(); } }, [v.error]); // eslint-disable-line

  if (!data) return <div className="grid h-40 place-items-center"><Spinner /></div>;

  const send = async (e) => {
    e?.preventDefault();
    const body = text.trim();
    if (!body) return;
    setText('');
    try {
      const d = await api.post(`/appeals/${appealId}/messages`, { body });
      setMsgs((xs) => (xs.some((x) => x.id === d.message.id) ? xs : [...xs, d.message]));
    } catch (err) {
      toast.error(err.message);
      setText(body);
    }
  };
  const onType = (val) => {
    setText(val);
    if (Date.now() - lastTyping.current > 1500) {
      lastTyping.current = Date.now();
      emitAck('appeal:typing', { appealId: Number(appealId) }).catch(() => {});
    }
  };
  const doResolve = async () => {
    try {
      const d = await api.post(`/appeals/${appealId}/resolve`, { decision: resolve, note });
      setData(d.appeal);
      setResolve(null);
      onResolved?.(d.appeal);
      toast.success(`Appeal ${resolve}`);
    } catch (err) {
      toast.error(err.message);
    }
  };
  const extend = async () => {
    const m = Number(await confirm({ title: 'Give extra time', input: { label: 'Extra minutes', type: 'number', min: 1, max: 240, defaultValue: '5', required: true }, confirmLabel: 'Add time' }));
    if (!m) return;
    try {
      await api.post(`/attempts/${data.attempt_id}/extend`, { minutes: m });
      toast.success(`+${m} min granted`);
      await api.post(`/appeals/${appealId}/messages`, { body: `I've added ${m} extra minute(s) to your exam time.` });
    } catch (err) {
      toast.error(err.message);
    }
  };

  const otherName = user.role === 'teacher' ? data.student_name : 'your instructor';
  const examLive = ['in_progress', 'uploading'].includes(data.attempt_status);

  return (
    <div className={`flex min-h-0 flex-col ${compact ? 'h-full' : 'card h-[78vh] overflow-hidden'}`}>
      <div className="border-b border-line p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className={`chip capitalize ${STATUS[data.status]}`}>{data.status}</span>
            <span className="flex items-center gap-1.5 text-xs text-stone-500">
              <span className={`size-2 rounded-full ${peerOnline ? 'bg-emerald-500' : 'bg-stone-300'}`} />
              {peerOnline ? `${user.role === 'teacher' ? data.student_name : 'Instructor'} is here` : `${user.role === 'teacher' ? data.student_name : 'Instructor'} is away`}
            </span>
          </div>
          {data.status === 'open' && <CallBar v={v} canCall={user.role === 'teacher'} />}
        </div>
        <div className="mt-3 rounded-xl bg-paper p-3">
          <div className="flex flex-wrap items-center gap-2">
            <SeverityBadge severity={data.flag_severity} />
            <span className="text-sm font-semibold">{data.flag_label}</span>
            {data.flag_repeated && <span className="chip bg-rose-100 text-rose-700"><Repeat className="size-3" /> ×{data.flag_occurrence}</span>}
            <span className="ml-auto font-mono text-[11px] text-stone-400">{fmtTime(data.flag_occurred_at)}</span>
          </div>
          {!compact && <p className="mt-1 text-xs text-stone-600">{data.flag_explanation}</p>}
          {user.role === 'teacher' && data.has_snapshot && <a className="mt-1 inline-block text-xs font-semibold text-brand-700" target="_blank" rel="noreferrer" href={apiUrl(`/attempts/${data.attempt_id}/flags/${data.flag_id}/snapshot`)}>View evidence snapshot ↗</a>}
        </div>
        {user.role === 'teacher' && data.status === 'open' && (
          <div className="mt-3 flex flex-wrap gap-2">
            <button className="btn-brand btn-sm" onClick={() => { setResolve('accepted'); setNote(''); }}><Check className="size-3.5" /> Accept — dismiss flag</button>
            <button className="btn-outline btn-sm text-rose-700" onClick={() => { setResolve('rejected'); setNote(''); }}><X className="size-3.5" /> Reject — keep flag</button>
            {examLive && <button className="btn-ghost btn-sm" onClick={extend}><Clock className="size-3.5" /> Extra time</button>}
          </div>
        )}
        {data.status !== 'open' && data.resolution_note && <div className="mt-3 text-xs text-stone-600"><b>Decision note:</b> {data.resolution_note}</div>}
      </div>

      <div className="min-h-0 flex-1 space-y-3 overflow-auto bg-paper/40 p-4">
        {msgs.map((m) => {
          if (m.kind === 'system') return <div key={m.id} className="text-center text-[11px] font-semibold text-stone-400">{m.body}</div>;
          const mine = m.sender_id === user.id;
          return (
            <div key={m.id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
              <div className={`max-w-[80%] rounded-2xl px-3.5 py-2 text-sm ${mine ? 'rounded-br-md bg-ink-900 text-white' : 'rounded-bl-md bg-white ring-1 ring-line'}`}>
                {!mine && <div className="mb-0.5 text-[11px] font-bold text-brand-700">{m.sender_name}</div>}
                <div className="whitespace-pre-wrap break-words">{m.body}</div>
                <div className={`mt-0.5 text-right text-[10px] ${mine ? 'text-stone-400' : 'text-stone-400'}`}>{fmtTime(m.created_at)}</div>
              </div>
            </div>
          );
        })}
        {typing && <div className="text-xs italic text-stone-500">{typing} is typing…</div>}
        <div ref={endRef} />
      </div>

      {data.status === 'open' ? (
        <form onSubmit={send} className="flex gap-2 border-t border-line bg-white p-3">
          <input className="input" placeholder={`Message ${otherName}…`} value={text} onChange={(e) => onType(e.target.value)} maxLength={2000} />
          <button className="btn-primary px-3" aria-label="Send" disabled={!text.trim()}><Send className="size-4" /></button>
        </form>
      ) : (
        <div className="border-t border-line bg-white p-3 text-center text-xs text-stone-500">This appeal is closed.</div>
      )}

      <Modal open={!!resolve} onClose={() => setResolve(null)} title={resolve === 'accepted' ? 'Accept appeal' : 'Reject appeal'}
        footer={<><button className="btn-ghost" onClick={() => setResolve(null)}>Cancel</button><button className={resolve === 'accepted' ? 'btn-brand' : 'btn-danger'} onClick={doResolve}>Confirm</button></>}>
        <p className="mb-4 text-sm text-stone-600">{resolve === 'accepted' ? 'The flag will be dismissed and no longer count against the student’s integrity score.' : 'The flag will stand on the student’s record.'}</p>
        <Field label="Note to the student (optional)"><textarea className="input min-h-20" value={note} onChange={(e) => setNote(e.target.value)} /></Field>
      </Modal>
    </div>
  );
}
