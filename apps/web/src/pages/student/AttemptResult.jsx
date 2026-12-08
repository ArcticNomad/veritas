import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { CheckCircle2, XCircle, Hourglass } from 'lucide-react';
import { api } from '../../lib/api.js';
import { useLoad, useSocketEvent } from '../../lib/hooks.js';
import { useToast } from '@veritas/ui';
import { PageHeader, PageLoader, ErrorBox, StatusBadge, QTypeBadge, Modal, Field, SeverityBadge } from '@veritas/ui';
import FlagList from '../../components/FlagList.jsx';
import RichText from '../../components/RichText.jsx';
import { ScanGallery } from '../teacher/AttemptReview.jsx';
import { fmtDateTime } from '@veritas/ui';

export default function AttemptResult() {
  const { id } = useParams();
  const nav = useNavigate();
  const toast = useToast();
  const { data, error, loading, reload } = useLoad(() => api.get(`/attempts/${id}`), [id]);
  const [appealFor, setAppealFor] = useState(null);
  const [reason, setReason] = useState('');
  useSocketEvent('notification', (n) => ['results', 'appeal_resolved'].includes(n.type) && reload());

  if (loading && !data) return <PageLoader />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  const { attempt, exam, questions, answers, flags, appeals, scans } = data;
  const byQ = new Map(answers.map((a) => [a.question_id, a]));
  const published = exam.results_published || exam.is_practice;
  const totalMarks = questions.reduce((s, q) => s + Number(q.marks), 0);

  const fileAppeal = async () => {
    try {
      const d = await api.post(`/appeals/flags/${appealFor.id}`, { reason });
      toast.success('Appeal sent');
      nav(`/student/appeals/${d.appeal.id}`);
    } catch (e) {
      toast.error(e.message);
    }
  };

  return (
    <>
      <PageHeader back={{ to: '/student', label: 'My exams' }} eyebrow={exam.title} title="Your attempt"
        subtitle={`Started ${fmtDateTime(attempt.started_at)}${attempt.submitted_at ? ` · submitted ${fmtDateTime(attempt.submitted_at)}` : ''}`}
        actions={<StatusBadge status={attempt.status} />} />
      {attempt.end_reason && <div className="mb-6 rounded-xl bg-paper-2 px-4 py-3 text-sm text-stone-700">{attempt.end_reason}</div>}

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <div className="card flex items-center justify-between p-6">
            {published && attempt.total_score != null ? (
              <>
                <div><div className="label">Score</div><div className="font-display text-6xl">{attempt.total_score}<span className="text-2xl text-stone-400"> / {totalMarks || '—'}</span></div></div>
                {attempt.feedback && <p className="max-w-sm text-sm text-stone-700">“{attempt.feedback}”</p>}
              </>
            ) : (
              <div className="flex items-center gap-3 text-stone-600"><Hourglass className="size-6" /> Results haven’t been released yet. You’ll be notified.</div>
            )}
          </div>

          {exam.mode === 'paper' && <><h2 className="font-bold">Your uploaded pages</h2><ScanGallery attemptId={attempt.id} scans={scans} /></>}

          {exam.mode === 'online' && questions.map((q, i) => {
            const a = byQ.get(q.id);
            return (
              <div key={q.id} className="card p-5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2"><span className="font-display text-xl text-stone-400">Q{i + 1}</span><QTypeBadge type={q.type} /></div>
                  {published && a?.score != null && <span className="text-sm font-semibold">{a.score} / {q.marks}</span>}
                </div>
                <RichText text={q.text} className="mt-2 text-sm" />
                {q.type === 'mcq' ? (
                  <div className="mt-3 space-y-1">
                    {q.options.map((o, k) => {
                      const chosen = a?.selected_option === k;
                      const correct = published && q.correct_option === k;
                      return (
                        <div key={k} className={`flex items-center gap-2 rounded-lg px-3 py-1.5 text-sm ${correct ? 'bg-emerald-50' : chosen && published ? 'bg-rose-50' : chosen ? 'bg-paper-2' : ''}`}>
                          {chosen ? (published ? (correct ? <CheckCircle2 className="size-4 text-emerald-600" /> : <XCircle className="size-4 text-rose-600" />) : <CheckCircle2 className="size-4 text-stone-500" />) : <span className="size-4" />}
                          {String.fromCharCode(97 + k)}) <RichText inline text={o} />
                        </div>
                      );
                    })}
                  </div>
                ) : <div className="mt-3 whitespace-pre-wrap rounded-xl bg-paper p-3 text-sm">{a?.response || <i className="text-stone-400">No answer</i>}</div>}
                {published && a?.feedback && <div className="mt-2 text-xs text-brand-800"><b>Feedback:</b> {a.feedback}</div>}
              </div>
            );
          })}
        </div>
        <aside>
          <div className="card sticky top-20 p-4">
            <div className="mb-1 font-bold">Proctoring record</div>
            <p className="mb-3 text-xs text-stone-500">You can appeal any flag. Dismissed flags don’t count against you.</p>
            <div className="max-h-[70vh] overflow-auto pr-1">
              <FlagList flags={flags} appeals={appeals} attemptId={attempt.id} role="student" onAppeal={(f) => { setAppealFor(f); setReason(''); }} />
            </div>
          </div>
        </aside>
      </div>

      <Modal open={!!appealFor} onClose={() => setAppealFor(null)} title="Appeal this flag"
        footer={<><button className="btn-ghost" onClick={() => setAppealFor(null)}>Cancel</button><button className="btn-primary" disabled={reason.trim().length < 5} onClick={fileAppeal}>Send appeal</button></>}>
        {appealFor && <div className="mb-4 rounded-xl bg-paper p-3"><div className="flex items-center gap-2"><SeverityBadge severity={appealFor.severity} /><b className="text-sm">{appealFor.label}</b></div><p className="mt-1 text-xs text-stone-600">{appealFor.explanation}</p></div>}
        <Field label="What happened?"><textarea className="input min-h-28" value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
      </Modal>
    </>
  );
}
