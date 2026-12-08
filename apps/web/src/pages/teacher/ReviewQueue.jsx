import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Inbox, ShieldAlert, MessageCircleWarning, WifiOff, Flag, ChevronRight, StickyNote, Users2, Check, X } from 'lucide-react';
import { ReviewDialog } from '../../components/SavedReplies.jsx';
import { api } from '../../lib/api.js';
import { useLoad } from '../../lib/hooks.js';
import { PageHeader, PageLoader, ErrorBox, Empty, StatusBadge, fmtDateTime, fmtTime, useToast } from '@veritas/ui';

const KIND = {
  appeal: { icon: MessageCircleWarning, cls: 'bg-violet-100 text-violet-800' },
  identity: { icon: ShieldAlert, cls: 'bg-rose-100 text-rose-800' },
  connection: { icon: WifiOff, cls: 'bg-amber-100 text-amber-900' },
  note: { icon: StickyNote, cls: 'bg-white text-stone-700 ring-1 ring-line' },
  flag: { icon: Flag, cls: 'bg-paper-2 text-stone-700' },
};
const SEV = { high: 'bg-rose-100 text-rose-800', medium: 'bg-amber-100 text-amber-900', low: 'bg-sky-100 text-sky-800' };

function RiskBadge({ risk }) {
  const tone = risk >= 25 ? 'bg-rose-600 text-white' : risk >= 10 ? 'bg-amber-400 text-ink-900' : 'bg-paper-2 text-stone-700';
  return <span className={`grid h-10 w-12 shrink-0 place-items-center rounded-xl text-sm font-bold ${tone}`} title="Risk score: high flag 10, medium 3, open appeal 8, identity issue 12, low flags ≤5, disconnects ≤3">{risk}</span>;
}

/**
 * Only attempts that need a human: open appeals, high-severity flags, identity problems, or 3+ medium flags.
 * Low-severity flags never queue an attempt on their own — they are summarised in one line.
 */
export default function ReviewQueue() {
  const [params, setParams] = useSearchParams();
  const examId = params.get('exam') || '';
  const [all, setAll] = useState(false);
  const [bulk, setBulk] = useState(null); // { cluster, status }
  const toast = useToast();
  const { data, error, loading, reload } = useLoad(async () => {
    const [q, ex] = await Promise.all([
      api.get(`/exams/review-queue?${examId ? `examId=${examId}&` : ''}${all ? 'all=1' : ''}`),
      api.get('/exams'),
    ]);
    const exams = ex.exams.filter((e) => e.attempt_count > 0);
    // shared-cause clusters for the selected exam, or the most recent exams with attempts
    const targets = examId ? exams.filter((e) => String(e.id) === String(examId)) : exams.slice(0, 8);
    const cl = await Promise.all(targets.map((e) => api.get(`/exams/${e.id}/flag-clusters`).then((d) => d.clusters.map((c) => ({ ...c, exam_id: e.id, exam_title: e.title }))).catch(() => [])));
    return { ...q, exams, clusters: cl.flat() };
  }, [examId, all]);

  if (loading && !data) return <PageLoader />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  const { items, exams, clusters } = data;

  return (
    <>
      <PageHeader eyebrow="Review queue" title="Needs your attention"
        subtitle="Attempts with open appeals, high-severity flags or identity problems, most urgent first. Low-severity flags are summarised, not listed." />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <select className="input w-auto" value={examId} onChange={(e) => setParams(e.target.value ? { exam: e.target.value } : {})}>
          <option value="">All exams</option>
          {exams.map((e) => <option key={e.id} value={e.id}>{e.title} — {e.course_title}</option>)}
        </select>
        <label className="flex items-center gap-2 text-sm text-stone-600"><input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} /> Include attempts that look fine</label>
        <span className="ml-auto text-sm text-stone-500">{items.length} attempt{items.length === 1 ? '' : 's'}</span>
      </div>

      {clusters.length > 0 && (
        <section className="mb-6">
          <h2 className="mb-1 flex items-center gap-2 font-display text-2xl font-normal"><Users2 className="size-5" /> Shared causes</h2>
          <p className="mb-3 text-sm text-stone-600">Many students got the same flag within a couple of minutes — usually a pop-up, a power cut or a room problem, not cheating. Decide once for the whole group.</p>
          <div className="grid gap-3 md:grid-cols-2">
            {clusters.map((c) => (
              <div key={`${c.exam_id}-${c.type}-${c.from}`} className="panel-lime p-5">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="text-xs font-semibold opacity-70">{c.exam_title} · {fmtTime(c.from)}–{fmtTime(c.to)}</div>
                    <div className="mt-1 font-display text-2xl font-normal">{c.label}</div>
                  </div>
                  <div className="text-right"><div className="font-display text-5xl font-light leading-none">{c.students}</div><div className="text-xs">students</div></div>
                </div>
                <div className="mt-2 text-xs opacity-80">{c.sample.join(', ')}{c.students > c.sample.length ? ` and ${c.students - c.sample.length} more` : ''} · {c.flags} flags</div>
                <div className="mt-4 flex gap-2">
                  <button className="btn bg-ink-900 text-white hover:bg-ink-700 btn-sm" onClick={() => setBulk({ cluster: c, status: 'dismissed' })}><Check className="size-3.5" /> Dismiss all</button>
                  <button className="btn bg-white/60 text-ink-900 hover:bg-white btn-sm" onClick={() => setBulk({ cluster: c, status: 'upheld' })}><X className="size-3.5" /> Uphold all</button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      <ReviewDialog open={!!bulk} onClose={() => setBulk(null)} status={bulk?.status} count={bulk?.cluster.flags}
        subject={bulk && <><b>{bulk.cluster.label}</b> — {bulk.cluster.students} students in {bulk.cluster.exam_title}, {fmtTime(bulk.cluster.from)}–{fmtTime(bulk.cluster.to)}</>}
        onSubmit={async (note) => {
          try {
            const d = await api.post(`/exams/${bulk.cluster.exam_id}/flags/bulk`, { flag_ids: bulk.cluster.flag_ids, status: bulk.status, note });
            toast.success(`${d.updated} flag(s) ${bulk.status === 'dismissed' ? 'dismissed' : 'upheld'}${d.skipped ? ` · ${d.skipped} have open appeals` : ''}`);
            setBulk(null);
            reload();
          } catch (e) {
            toast.error(e.message);
          }
        }} />

      {items.length === 0 ? (
        <Empty icon={Inbox} title="Nothing needs your attention" body="No open appeals, high-severity flags or identity issues. 🎉" />
      ) : (
        <div className="card divide-y divide-line">
          {items.map((a) => (
            <Link key={a.id} to={`/teacher/attempts/${a.id}`} className={`flex gap-4 p-4 hover:bg-paper ${a.needs_attention ? '' : 'opacity-70'}`}>
              <RiskBadge risk={a.risk} />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold">{a.student_name}</span>
                  {a.reg_no && <span className="font-mono text-xs text-stone-500">{a.reg_no}</span>}
                  <StatusBadge status={a.status} />
                  <span className="truncate text-xs text-stone-500">{a.exam_title} · {fmtDateTime(a.started_at)}</span>
                </div>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {a.reasons.map((r, i) => {
                    const K = KIND[r.kind] || KIND.flag;
                    return <span key={i} className={`chip ${r.severity ? SEV[r.severity] : K.cls}`}><K.icon className="size-3" />{r.text}</span>;
                  })}
                </div>
                {a.low_summary.length > 0 && (
                  <div className="mt-1.5 text-xs text-stone-500">
                    Also {a.low_summary.reduce((s, x) => s + x.n, 0)} low-severity: {a.low_summary.map((x) => `${x.n}× ${x.label.toLowerCase()}`).join(', ')}
                  </div>
                )}
              </div>
              <div className="hidden shrink-0 flex-col items-end justify-center gap-1 text-xs sm:flex">
                <span><b className="text-rose-600">{a.flags.high}</b> high · <b className="text-amber-600">{a.flags.medium}</b> med</span>
                <ChevronRight className="size-4 text-stone-400" />
              </div>
            </Link>
          ))}
        </div>
      )}
    </>
  );
}
