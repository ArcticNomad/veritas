import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Save, CheckCircle2, XCircle, FileText, ShieldCheck, ShieldAlert, ShieldQuestion, WifiOff, ClipboardCheck } from 'lucide-react';
import { api, apiUrl } from '../../lib/api.js';
import { useLoad } from '../../lib/hooks.js';
import { useToast } from '@veritas/ui';
import { PageHeader, PageLoader, ErrorBox, StatusBadge, QTypeBadge, Field } from '@veritas/ui';
import FlagList from '../../components/FlagList.jsx';
import RichText from '../../components/RichText.jsx';
import { ReviewDialog } from '../../components/SavedReplies.jsx';
import { fmtBytes, fmtDateTime } from '@veritas/ui';

export function ScanGallery({ attemptId, scans }) {
  if (!scans.length) return <div className="rounded-xl bg-amber-50 p-4 text-sm text-amber-900">No scans were uploaded.</div>;
  return (
    <div className="space-y-4">
      {scans.map((s, i) => {
        const url = apiUrl(`/attempts/${attemptId}/scans/${s.id}/file`);
        return (
          <div key={s.id} className="card overflow-hidden">
            <div className="flex items-center justify-between border-b border-line px-4 py-2 text-xs">
              <span className="font-semibold">Page {i + 1} · {s.original_name}</span>
              <a href={url} target="_blank" rel="noreferrer" className="font-semibold text-brand-700">Open ↗</a>
            </div>
            {s.mime === 'application/pdf'
              ? <iframe title={s.original_name} src={url} className="h-[70vh] w-full" />
              : <img src={url} alt={`Answer sheet page ${i + 1}`} className="w-full" loading="lazy" />}
            <div className="px-4 py-1.5 text-[11px] text-stone-400">{fmtBytes(s.size)}</div>
          </div>
        );
      })}
    </div>
  );
}


const ID_STATUS = {
  verified: { label: 'Identity verified', cls: 'bg-emerald-50 text-emerald-800 ring-emerald-200', icon: ShieldCheck },
  unverified: { label: 'Started without a face match', cls: 'bg-rose-50 text-rose-800 ring-rose-200', icon: ShieldAlert },
  not_required: { label: 'Identity check not required', cls: 'bg-paper-2 text-stone-700 ring-line', icon: ShieldQuestion },
};
const RESULT = { match: 'text-emerald-700', mismatch: 'text-rose-700', no_face: 'text-amber-700', multiple_faces: 'text-rose-700' };

export function IdentityPanel({ attempt, identity, released }) {
  if (!identity) return null;
  const st = ID_STATUS[identity.status] || ID_STATUS.not_required;
  if (released) {
    return (
      <div className="card p-5">
        <div className={`flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-semibold ring-1 ${st.cls}`}><st.icon className="size-4" /> {st.label}</div>
        <p className="mt-3 text-sm text-stone-600">Results are released, so this student’s photos (identity checks and evidence snapshots) have been permanently deleted. The check outcomes below are kept as text.</p>
        {identity.checks.length > 0 && <p className="mt-2 text-xs text-stone-500">{identity.checks.length} check(s): {identity.checks.filter((c) => c.result === 'match').length} match, {identity.checks.filter((c) => c.result !== 'match').length} not matched.</p>}
      </div>
    );
  }
  const shown = identity.checks.filter((c) => c.has_photo).slice(-4);
  return (
    <div className="card p-5">
      <div className={`flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-semibold ring-1 ${st.cls}`}><st.icon className="size-4" /> {st.label}</div>
      {identity.enrolled ? (
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <div>
            <div className="label">Enrolled face</div>
            <div className="flex gap-2">
              {[...Array(Math.min(identity.enrolled_photos, 3))].map((_, i) => (
                <img key={i} src={apiUrl(`/review/students/${attempt.student_id}/face/${i}`)} alt="Enrolled" className="h-24 w-20 rounded-lg object-cover ring-1 ring-line" />
              ))}
            </div>
          </div>
          <div>
            <div className="label">Captured during this exam</div>
            {shown.length === 0 ? <div className="text-xs text-stone-500">No photos stored.</div> : (
              <div className="flex flex-wrap gap-2">
                {shown.map((c) => (
                  <figure key={c.id} className="text-center">
                    <img src={apiUrl(`/review/identity-checks/${c.id}/photo`)} alt="Identity check" className={`h-24 w-20 rounded-lg object-cover ring-2 ${c.result === 'match' ? 'ring-emerald-400' : 'ring-rose-400'}`} />
                    <figcaption className={`mt-0.5 text-[10px] font-semibold ${RESULT[c.result]}`}>{c.kind} · {c.result}{c.distance != null ? ` · ${c.distance.toFixed(2)}` : ''}</figcaption>
                  </figure>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : <div className="mt-3 text-sm text-stone-500">Student has no enrolled face.</div>}
      {identity.checks.length > 0 && (
        <div className="mt-4 text-xs text-stone-600">
          {identity.checks.length} check(s): {identity.checks.filter((c) => c.result === 'match').length} match, {identity.checks.filter((c) => c.result !== 'match').length} not matched.
          {' '}Distance ≤ {identity.checks[0].threshold} counts as the same person (lower = more similar).
          {identity.checks.some((c) => c.liveness_passed === false) && <span className="font-semibold text-amber-700"> Liveness challenge failed on at least one try.</span>}
        </div>
      )}
    </div>
  );
}

const mins = (ms) => (ms >= 60000 ? `${Math.floor(ms / 60000)}m ${Math.round((ms % 60000) / 1000)}s` : `${Math.round(ms / 1000)}s`);

/** Disconnections the server noticed, and how much time was given back (reconnect grace). */
export function ConnectionLog({ log }) {
  if (!log?.length) return null;
  const offline = log.reduce((s, e) => s + (e.duration_ms || 0), 0);
  return (
    <div className="card p-5">
      <div className="flex items-center gap-2 font-bold"><WifiOff className="size-4 text-amber-600" /> Connection log</div>
      <p className="mt-1 text-xs text-stone-600">
        {log.length} disconnection{log.length > 1 ? 's' : ''}, {mins(offline)} offline in total. The timer kept running — if this was load-shedding, you can add time from the live monitor.
      </p>
      <table className="mt-3 w-full text-xs">
        <thead className="text-left text-stone-500"><tr><th className="py-1">Lost</th><th>Back</th><th>Offline for</th></tr></thead>
        <tbody className="divide-y divide-line">
          {log.map((e) => (
            <tr key={e.id}><td className="py-1.5 font-mono">{fmtDateTime(e.started_at)}</td><td className="font-mono">{e.ended_at ? fmtDateTime(e.ended_at) : '—'}</td><td className="font-semibold">{mins(e.duration_ms || 0)}</td></tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function AttemptReview() {
  const { id } = useParams();
  const toast = useToast();
  const { data, error, loading, reload } = useLoad(() => api.get(`/attempts/${id}`), [id]);
  const [scores, setScores] = useState({});
  const [total, setTotal] = useState('');
  const [feedback, setFeedback] = useState('');
  const [busy, setBusy] = useState(false);
  const [reviewing, setReviewing] = useState(null); // { flag, status }

  useEffect(() => {
    if (!data) return;
    setScores(Object.fromEntries(data.answers.map((a) => [a.question_id, { score: a.score ?? '', feedback: a.feedback || '' }])));
    setTotal(data.attempt.total_score ?? '');
    setFeedback(data.attempt.feedback || '');
  }, [data]);

  if (loading && !data) return <PageLoader />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  const { attempt, exam, questions, answers, flags, appeals, scans, identity, connection_log: connectionLog, camera_views: cameraViews = [] } = data;
  const byQ = new Map(answers.map((a) => [a.question_id, a]));
  const totalMarks = questions.reduce((s, q) => s + Number(q.marks), 0);
  const running = questions.reduce((s, q) => s + (Number(scores[q.id]?.score) || 0), 0);
  const active = ['in_progress', 'uploading'].includes(attempt.status);

  const save = async () => {
    setBusy(true);
    try {
      const payload = {
        scores: questions.map((q) => ({ question_id: q.id, score: scores[q.id]?.score === '' || scores[q.id]?.score == null ? null : Number(scores[q.id].score), feedback: scores[q.id]?.feedback || '' })),
        feedback,
        total_score: questions.length === 0 ? (total === '' ? null : Number(total)) : undefined,
      };
      const d = await api.put(`/attempts/${id}/grade`, payload);
      toast.success(d.attempt.graded ? `Graded: ${d.attempt.total_score}` : 'Saved (some questions still ungraded)');
      reload();
    } catch (e) {
      toast.error(e.message);
    } finally {
      setBusy(false);
    }
  };
  const setQ = (qid, patch) => setScores((s) => ({ ...s, [qid]: { ...(s[qid] || {}), ...patch } }));

  return (
    <>
      <PageHeader back={{ to: `/teacher/exams/${exam.id}/results`, label: 'Results' }} eyebrow={exam.title} title={attempt.student_name}
        subtitle={`${attempt.student_email} · started ${fmtDateTime(attempt.started_at)}${attempt.submitted_at ? ` · submitted ${fmtDateTime(attempt.submitted_at)}` : ''}`}
        actions={<><StatusBadge status={attempt.status} />{!active && questions.length > 1 && <Link to={`/teacher/exams/${exam.id}/grade`} className="btn-outline"><ClipboardCheck className="size-4" /> Grade by question</Link>}{!active && <button className="btn-primary" onClick={save} disabled={busy}><Save className="size-4" /> Save grades</button>}</>} />
      {attempt.end_reason && <div className="mb-6 rounded-xl bg-paper-2 px-4 py-3 text-sm text-stone-700">{attempt.end_reason}</div>}

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <IdentityPanel attempt={attempt} identity={identity} released={exam.results_published} />
          <ConnectionLog log={connectionLog} />
          {cameraViews.length > 0 && (
            <div className="card p-5">
              <div className="font-display text-xl font-normal">Live camera check-ins</div>
              <p className="mt-1 text-xs text-stone-500">Viewed live during the exam (not recorded). The student saw a banner each time.</p>
              <div className="mt-3 space-y-1.5 text-sm">
                {cameraViews.map((v) => (
                  <div key={v.id} className="flex justify-between rounded-2xl bg-white/70 px-3 py-2"><span>{v.by} · {fmtDateTime(v.started_at)}</span><span className="text-stone-500">{v.duration_ms != null ? `${Math.round(v.duration_ms / 1000)} s` : 'in progress'}</span></div>
                ))}
              </div>
            </div>
          )}
          {exam.mode === 'paper' && (
            <>
              <h2 className="flex items-center gap-2 font-bold"><FileText className="size-4" /> Answer sheets</h2>
              <ScanGallery attemptId={attempt.id} scans={scans} />
            </>
          )}
          {questions.length > 0 && <h2 className="pt-2 font-bold">{exam.mode === 'paper' ? 'Marks per question' : 'Answers'}</h2>}
          {questions.map((q, i) => {
            const a = byQ.get(q.id);
            const s = scores[q.id] || {};
            return (
              <div key={q.id} className="card p-5">
                <div className="flex items-start justify-between gap-4">
                  <div className="flex items-center gap-2"><span className="font-display text-xl text-stone-400">Q{i + 1}</span><QTypeBadge type={q.type} /></div>
                  {!active && (
                    <label className="flex items-center gap-2 text-sm">
                      <input type="number" min={0} max={q.marks} step={0.5} className="input w-20 py-1.5 text-right" value={s.score ?? ''} onChange={(e) => setQ(q.id, { score: e.target.value })} />
                      <span className="text-stone-500">/ {q.marks}</span>
                    </label>
                  )}
                </div>
                <RichText text={q.text} className="mt-2 text-sm text-stone-800" />
                {exam.mode === 'online' && (q.type === 'mcq' ? (
                  <div className="mt-3 space-y-1.5">
                    {q.options.map((o, k) => {
                      const chosen = a?.selected_option === k;
                      const correct = q.correct_option === k;
                      return (
                        <div key={k} className={`flex items-center gap-2 rounded-lg px-3 py-1.5 text-sm ${correct ? 'bg-emerald-50 text-emerald-900' : chosen ? 'bg-rose-50 text-rose-900' : ''}`}>
                          {chosen ? (correct ? <CheckCircle2 className="size-4 text-emerald-600" /> : <XCircle className="size-4 text-rose-600" />) : <span className="size-4" />}
                          <span className="font-mono text-xs text-stone-400">{String.fromCharCode(97 + k)})</span> <RichText inline text={o} />
                          {correct && <span className="ml-auto text-[11px] font-bold">key</span>}
                        </div>
                      );
                    })}
                    {a?.selected_option == null && <div className="text-xs italic text-stone-500">Not answered</div>}
                  </div>
                ) : (
                  <div className="mt-3 whitespace-pre-wrap rounded-xl bg-paper p-3 text-sm">{a?.response || <span className="italic text-stone-400">Not answered</span>}</div>
                ))}
                {!active && <input className="input mt-3 py-2 text-xs" placeholder="Feedback for this answer (optional)" value={s.feedback || ''} onChange={(e) => setQ(q.id, { feedback: e.target.value })} />}
              </div>
            );
          })}
          {!active && (
            <div className="card space-y-4 p-5">
              {questions.length === 0 ? (
                <Field label="Total score"><input type="number" min={0} className="input w-40" value={total} onChange={(e) => setTotal(e.target.value)} /></Field>
              ) : (
                <div className="text-sm">Running total: <b className="font-display text-2xl">{running}</b> / {totalMarks}</div>
              )}
              <Field label="Overall feedback"><textarea className="input min-h-24" value={feedback} onChange={(e) => setFeedback(e.target.value)} /></Field>
              <div className="flex justify-end"><button className="btn-primary" onClick={save} disabled={busy}><Save className="size-4" /> Save grades</button></div>
            </div>
          )}
        </div>
        <aside>
          <div className="card sticky top-20 p-4">
            <div className="mb-3 flex items-center justify-between"><span className="font-bold">Proctoring timeline</span><span className="text-xs text-stone-500">{flags.length} flags</span></div>
            <div className="max-h-[75vh] overflow-auto pr-1"><FlagList flags={flags} appeals={appeals} attemptId={attempt.id} role="teacher" collapseLow onReview={(flag, status) => setReviewing({ flag, status })} /></div>
          </div>
        </aside>
      </div>
      <ReviewDialog open={!!reviewing} onClose={() => setReviewing(null)} status={reviewing?.status}
        subject={reviewing && <><b>{reviewing.flag.label}</b> · {reviewing.flag.explanation}{reviewing.flag.student_note && <div className="mt-2 text-xs text-stone-600">Student’s note: “{reviewing.flag.student_note}”</div>}</>}
        onSubmit={async (note) => {
          try {
            await api.put(`/attempts/${id}/flags/${reviewing.flag.id}`, { status: reviewing.status, note });
            toast.success(reviewing.status === 'dismissed' ? 'Flag dismissed' : 'Flag upheld');
            setReviewing(null);
            reload();
          } catch (e) {
            toast.error(e.message);
          }
        }} />
    </>
  );
}
