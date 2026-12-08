import { useEffect, useState } from 'react';
import { LifeBuoy, Megaphone, Flag, Send, CheckCircle2 } from 'lucide-react';
import { api } from '../lib/api.js';
import { useSocketEvent } from '../lib/hooks.js';
import { SeverityBadge, useToast, ago, fmtTime } from '@veritas/ui';
import { SavedReplies } from './SavedReplies.jsx';

const CAT = { question: 'Question unclear', technical: 'Technical', other: 'Other' };

/**
 * Side panel of the live monitor: help requests (answered by text, one at a time),
 * broadcast announcements, and the high/medium flag feed. Nothing here rings or pops up except
 * the help count — designed so 100 students don't turn into 100 interruptions.
 */
export default function MonitorComms({ examId, flags, onHelpCount }) {
  const toast = useToast();
  const [tab, setTab] = useState('help');
  const [help, setHelp] = useState([]);
  const [news, setNews] = useState([]);
  const [reply, setReply] = useState({}); // helpId -> text
  const [openId, setOpenId] = useState(null);
  const [msg, setMsg] = useState('');

  useEffect(() => {
    api.get(`/exams/${examId}/help`).then((d) => setHelp(d.help)).catch(() => {});
    api.get(`/exams/${examId}/announcements`).then((d) => setNews(d.announcements)).catch(() => {});
  }, [examId]);
  const open = help.filter((h) => h.status === 'open');
  const openKey = open.map((h) => h.id).join(',');
  useEffect(() => { onHelpCount?.(open.length, open); }, [openKey]); // eslint-disable-line react-hooks/exhaustive-deps

  useSocketEvent('monitor:help', (h) => {
    if (h.exam_id && h.exam_id !== Number(examId)) return;
    setHelp((xs) => (xs.some((x) => x.id === h.id) ? xs.map((x) => (x.id === h.id ? { ...x, ...h } : x)) : [h, ...xs]));
  });

  const send = async (h) => {
    const text = (reply[h.id] || '').trim();
    if (!text) return;
    try {
      const d = await api.post(`/exams/${examId}/help/${h.id}/reply`, { reply: text });
      setHelp((xs) => xs.map((x) => (x.id === h.id ? { ...x, ...d.help } : x)));
      setOpenId(null);
    } catch (e) {
      toast.error(e.message);
    }
  };
  const announce = async () => {
    try {
      const d = await api.post(`/exams/${examId}/announcements`, { message: msg.trim() });
      setNews((xs) => [d.announcement, ...xs]);
      setMsg('');
      toast.success('Sent to every student writing this exam');
    } catch (e) {
      toast.error(e.message);
    }
  };
  const important = flags.filter((f) => f.severity !== 'low');

  const tabs = [
    ['help', LifeBuoy, `Help${open.length ? ` ${open.length}` : ''}`],
    ['announce', Megaphone, 'Announce'],
    ['flags', Flag, 'Flags'],
  ];

  return (
    <div className="card sticky top-4 overflow-hidden">
      <div className="flex gap-1 p-2">
        {tabs.map(([v, Icon, l]) => (
          <button key={v} onClick={() => setTab(v)} className={`flex flex-1 items-center justify-center gap-1.5 rounded-full px-2 py-2 text-xs font-semibold transition ${tab === v ? 'bg-ink-900 text-white' : 'text-stone-600 hover:bg-white'}`}>
            <Icon className="size-3.5" />{l}
            {v === 'help' && open.length > 0 && tab !== 'help' && <span className="size-1.5 rounded-full bg-coral" />}
          </button>
        ))}
      </div>

      <div className="max-h-[72vh] overflow-auto px-3 pb-3">
        {tab === 'help' && (
          <>
            {help.length === 0 && <div className="p-6 text-center text-sm text-stone-500">No help requests. Students can ask by text — they can’t call you during the exam.</div>}
            <div className="space-y-2">
              {help.filter((h) => h.status !== 'closed').map((h) => (
                <div key={h.id} className={`rounded-2xl p-3 ${h.status === 'open' ? 'bg-white ring-1 ring-coral/40' : 'bg-white/60'}`}>
                  <div className="flex items-center gap-2 text-xs">
                    <span className="font-semibold">{h.student_name}</span>
                    <span className="rounded-full bg-paper-2 px-2 py-0.5 text-[10px] font-semibold">{CAT[h.category]}</span>
                    <span className="ml-auto text-stone-400">{ago(h.created_at)}</span>
                  </div>
                  <p className="mt-1.5 text-sm">{h.message}</p>
                  {h.status === 'answered' ? (
                    <div className="mt-2 flex gap-1.5 text-xs text-emerald-800"><CheckCircle2 className="mt-0.5 size-3.5 shrink-0" />{h.reply}</div>
                  ) : openId === h.id ? (
                    <div className="mt-2 space-y-2">
                      <textarea className="input min-h-16 text-sm" autoFocus value={reply[h.id] || ''} onChange={(e) => setReply((r) => ({ ...r, [h.id]: e.target.value }))}
                        onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) send(h); }} placeholder="Reply (Ctrl+Enter to send)" />
                      <SavedReplies value={reply[h.id] || ''} onPick={(t) => setReply((r) => ({ ...r, [h.id]: t }))} />
                      <div className="flex justify-end gap-2">
                        <button className="btn-ghost btn-sm" onClick={() => setOpenId(null)}>Cancel</button>
                        <button className="btn-primary btn-sm" disabled={!(reply[h.id] || '').trim()} onClick={() => send(h)}><Send className="size-3.5" /> Reply</button>
                      </div>
                    </div>
                  ) : (
                    <div className="mt-2 flex gap-2">
                      <button className="btn-primary btn-sm" onClick={() => setOpenId(h.id)}>Reply</button>
                      {h.category === 'question' && <button className="btn-outline btn-sm" title="Answer everyone at once" onClick={() => { setMsg(''); setTab('announce'); }}>Announce instead</button>}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </>
        )}

        {tab === 'announce' && (
          <>
            <div className="rounded-2xl bg-white p-3">
              <textarea className="input min-h-20 text-sm" value={msg} onChange={(e) => setMsg(e.target.value)} placeholder="e.g. Q3 typo: it should say a 4×4 matrix." />
              <div className="mt-2 flex items-center justify-between">
                <span className="text-[11px] text-stone-500">Pops up for everyone writing now, and stays in their Announcements.</span>
                <button className="btn-brand btn-sm" disabled={msg.trim().length < 2} onClick={announce}><Megaphone className="size-3.5" /> Send to all</button>
              </div>
            </div>
            <div className="mt-3 space-y-2">
              {news.map((n) => (
                <div key={n.id} className="rounded-2xl bg-brand-50 p-3 text-sm ring-1 ring-brand-200">
                  {n.message}<div className="mt-1 text-[11px] text-stone-500">{fmtTime(n.created_at)}</div>
                </div>
              ))}
            </div>
          </>
        )}

        {tab === 'flags' && (
          <div className="space-y-1.5">
            {important.length === 0 && <div className="p-6 text-center text-sm text-stone-500">Nothing important yet. Low-severity flags aren’t shown here.</div>}
            {important.map((f) => (
              <div key={f.id} className="rounded-2xl bg-white/70 p-3">
                <div className="flex items-center justify-between gap-2"><span className="truncate text-sm font-semibold">{f.student_name}</span><SeverityBadge severity={f.severity} /></div>
                <div className="mt-0.5 text-xs text-stone-700">{f.label || f.type}</div>
                <div className="mt-0.5 text-[11px] text-stone-400">{fmtTime(f.occurred_at)}{f.repeated ? ' · repeated' : ''}{f.status !== 'open' ? ` · ${f.status}` : ''}</div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
