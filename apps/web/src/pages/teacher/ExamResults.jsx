import { Link, useParams } from 'react-router-dom';
import { Download, Megaphone, EyeOff } from 'lucide-react';
import ExportTools from '../../components/ExportTools.jsx';
import ExamNav from '../../components/ExamNav.jsx';
import { FLAGS } from '@veritas/shared';
import { api, apiUrl } from '../../lib/api.js';
import { useLoad } from '../../lib/hooks.js';
import { useToast, useConfirm } from '@veritas/ui';
import { PageHeader, PageLoader, ErrorBox, Stat, StatusBadge, Empty } from '@veritas/ui';
import { fmtDateTime } from '@veritas/ui';

const LABELS = Object.fromEntries(Object.entries(FLAGS).map(([k, v]) => [k, v.label]));

export default function ExamResults() {
  const { id } = useParams();
  const toast = useToast();
  const confirm = useConfirm();
  const { data, error, loading, reload, setData } = useLoad(() => api.get(`/exams/${id}/report`), [id]);
  if (loading && !data) return <PageLoader />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  const { exam, stats, attempts, total_marks: totalMarks, flags_by_type: byType, appeals_by_status: appeals } = data;

  const flagTotals = Object.entries(byType.reduce((acc, f) => {
    acc[f.type] = acc[f.type] || { low: 0, medium: 0, high: 0 };
    acc[f.type][f.severity] += f.n;
    return acc;
  }, {})).map(([type, s]) => ({ type, ...s, total: s.low + s.medium + s.high })).sort((a, b) => b.total - a.total);
  const maxFlag = Math.max(1, ...flagTotals.map((f) => f.total));

  const togglePublish = async () => {
    const publish = !exam.results_published;
    if (publish && !(await confirm({
      title: 'Release results?',
      body: `${stats.graded < stats.submitted + stats.terminated ? 'Some attempts are not fully graded yet. ' : ''}Students will see their marks and feedback. All student photos and evidence snapshots for this exam will be permanently deleted — review any identity issues first. Answer-sheet scans are kept.`,
      confirmLabel: 'Release & delete photos',
    }))) return;
    const d = await api.post(`/exams/${id}/publish-results`, { publish });
    setData((x) => ({ ...x, exam: d.exam }));
    toast.success(publish ? 'Results released — students can see marks and feedback' : 'Results hidden');
  };

  return (
    <>
      <PageHeader back={{ to: '/teacher/exams', label: 'Exams' }} eyebrow={exam.course_title} title={exam.title}
        actions={<>
          <ExportTools exam={exam} />
          <a href={apiUrl(`/exams/${id}/report.csv`)} className="btn-ghost" title="Integrity report (flags, appeals) as CSV"><Download className="size-4" /> Report</a>
          <button className={exam.results_published ? 'btn-outline' : 'btn-brand'} onClick={togglePublish}>
            {exam.results_published ? <><EyeOff className="size-4" /> Hide results</> : <><Megaphone className="size-4" /> Release results</>}
          </button>
        </>} />
      <ExamNav exam={exam} />

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
        <Stat label="Attempts" value={stats.attempts} sub={`${stats.submitted} submitted · ${stats.terminated} ended`} />
        <Stat label="Graded" value={`${stats.graded}/${stats.attempts}`} tone={stats.graded === stats.attempts ? 'brand' : 'warn'} />
        <Stat label="Average" value={stats.average != null ? stats.average.toFixed(1) : '—'} sub={`out of ${totalMarks}`} />
        <Stat label="Flagged students" value={stats.flagged_students} tone={stats.flagged_students ? 'warn' : 'default'} />
        <Stat label="Appeals" value={(appeals.open || 0) + (appeals.accepted || 0) + (appeals.rejected || 0)} sub={`${appeals.accepted || 0} accepted · ${appeals.rejected || 0} rejected · ${appeals.open || 0} open`} />
      </div>

      <div className="mt-8 grid gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2">
          {attempts.length === 0 ? <Empty title="No attempts yet" /> : (
            <div className="card overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="border-b border-line text-left text-xs uppercase tracking-wider text-stone-500">
                  <tr><th className="px-4 py-3">Student</th><th className="px-4 py-3">Status</th><th className="px-4 py-3">Score</th><th className="px-4 py-3">Flags</th><th className="px-4 py-3">Integrity</th><th className="px-4 py-3" /></tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {attempts.map((a) => (
                    <tr key={a.id} className="hover:bg-paper">
                      <td className="px-4 py-3"><div className="font-semibold">{a.student_name}</div><div className="text-xs text-stone-500">{a.submitted_at ? fmtDateTime(a.submitted_at) : 'not submitted'}</div></td>
                      <td className="px-4 py-3"><StatusBadge status={a.status} /></td>
                      <td className="px-4 py-3">{a.total_score != null ? <b>{a.total_score}</b> : '—'}<span className="text-stone-400"> / {totalMarks}</span>{!a.graded && a.status !== 'in_progress' && <div className="text-[11px] font-semibold text-amber-700">needs grading</div>}</td>
                      <td className="px-4 py-3 text-xs"><span className="text-rose-600">{a.flag_high}H</span> · <span className="text-amber-600">{a.flag_medium}M</span> · <span className="text-sky-600">{a.flag_low}L</span>{a.appeal_open > 0 && <div className="font-semibold text-violet-700">{a.appeal_open} open appeal</div>}</td>
                      <td className="px-4 py-3"><div className="h-1.5 w-20 overflow-hidden rounded-full bg-paper-2"><div className={`h-full ${a.integrity >= 80 ? 'bg-emerald-500' : a.integrity >= 50 ? 'bg-amber-500' : 'bg-rose-500'}`} style={{ width: `${a.integrity}%` }} /></div><div className="text-[11px] text-stone-500">{a.integrity}/100</div></td>
                      <td className="px-4 py-3 text-right"><Link to={`/teacher/attempts/${a.id}`} className="btn-outline btn-sm">{a.graded ? 'Review' : 'Grade'}</Link></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
        <div className="card p-5">
          <div className="font-bold">Flags by behaviour</div>
          <p className="mb-4 text-xs text-stone-500">Dismissed flags are excluded from integrity scores.</p>
          {flagTotals.length === 0 && <div className="text-sm text-stone-500">No flags raised.</div>}
          <div className="space-y-3">
            {flagTotals.map((f) => (
              <div key={f.type}>
                <div className="flex justify-between text-xs"><span className="font-semibold">{LABELS[f.type] || f.type}</span><span>{f.total}</span></div>
                <div className="mt-1 flex h-2 overflow-hidden rounded-full bg-paper-2" style={{ width: `${(f.total / maxFlag) * 100}%` }}>
                  <div className="bg-rose-500" style={{ flex: f.high }} /><div className="bg-amber-500" style={{ flex: f.medium }} /><div className="bg-sky-500" style={{ flex: f.low }} />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </>
  );
}
