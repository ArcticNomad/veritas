import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Plus, FileText, Radio, BarChart3, Laptop, FileScan, ChevronRight, GraduationCap, Search } from 'lucide-react';
import { api } from '../../lib/api.js';
import { useLoad } from '../../lib/hooks.js';
import { PageHeader, PageLoader, ErrorBox, Empty, ExamStatusBadge } from '@veritas/ui';
import { fmtDateTime } from '@veritas/ui';

const FILTERS = [['all', 'All'], ['live', 'Live now'], ['published', 'Published'], ['draft', 'Drafts'], ['closed', 'Closed']];

export default function TeacherExams() {
  const nav = useNavigate();
  const [filter, setFilter] = useState('all');
  const [q, setQ] = useState('');
  const { data, error, loading, reload } = useLoad(() => api.get('/exams').then((d) => d.exams));
  if (loading && !data) return <PageLoader />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  const term = q.trim().toLowerCase();
  const shown = data
    .filter((e) => (filter === 'all' ? true : filter === 'live' ? e.live_count > 0 : e.status === filter))
    .filter((e) => !term || e.title.toLowerCase().includes(term) || e.course_title.toLowerCase().includes(term));
  return (
    <>
      <PageHeader eyebrow="Instructor" title="Exams" subtitle="Click an exam to set it up, watch it live, grade it or see results."
        actions={<Link to="/teacher/exams/new" className="btn-primary"><Plus className="size-4" /> New exam</Link>} />
      {data.length === 0 ? <Empty icon={FileText} title="No exams yet" action={<Link to="/teacher/exams/new" className="btn-primary">Create exam</Link>} /> : (
        <>
          <div className="mb-3 flex flex-wrap items-center gap-2">
            {FILTERS.map(([v, l]) => (
              <button key={v} onClick={() => setFilter(v)} className={`rounded-full px-3 py-1 text-xs font-semibold transition ${filter === v ? 'bg-ink-900 text-white' : 'bg-white text-stone-600 ring-1 ring-line hover:ring-stone-300'}`}>{l}</button>
            ))}
            <div className="relative ml-auto">
              <Search className="absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-stone-400" />
              <input className="input w-60 py-1.5 pl-8 text-sm" placeholder="Search exams or courses" value={q} onChange={(e) => setQ(e.target.value)} />
            </div>
          </div>
          <div className="card divide-y divide-line overflow-hidden">
            {shown.length === 0 && <div className="p-6 text-center text-sm text-stone-500">No exams match.</div>}
            {shown.map((e) => (
              <div key={e.id} role="link" tabIndex={0} onClick={() => nav(`/teacher/exams/${e.id}`)} onKeyDown={(ev) => ev.key === 'Enter' && nav(`/teacher/exams/${e.id}`)}
                className="group flex cursor-pointer flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3.5 transition hover:bg-paper">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold group-hover:text-brand-700">{e.title}</span>
                    {e.is_practice && <span className="chip bg-sky-50 text-sky-800"><GraduationCap className="size-3" />Practice</span>}
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-x-3 text-xs text-stone-500">
                    <span>{e.course_title}</span>
                    <span className="flex items-center gap-1">{e.mode === 'paper' ? <><FileScan className="size-3" /> Paper</> : <><Laptop className="size-3" /> Online</>}</span>
                    <span>{e.question_count} questions</span>
                    {e.start_at && <span>opens {fmtDateTime(e.start_at)}</span>}
                  </div>
                </div>
                <div className="flex items-center gap-2 text-xs">
                  {e.live_count > 0 && <span className="chip bg-brand-100 text-brand-800">{e.live_count} live</span>}
                  {e.open_appeals > 0 && <span className="chip bg-amber-100 text-amber-800">{e.open_appeals} appeal{e.open_appeals > 1 ? 's' : ''}</span>}
                  <span className="text-stone-500">{e.attempt_count} attempt{e.attempt_count === 1 ? '' : 's'}</span>
                  <ExamStatusBadge status={e.status} />
                </div>
                <div className="flex items-center gap-1" onClick={(ev) => ev.stopPropagation()}>
                  {e.status !== 'draft' && <Link to={`/teacher/exams/${e.id}/monitor`} className="btn-ghost btn-sm" title="Live monitor"><Radio className="size-3.5" /></Link>}
                  {e.attempt_count > 0 && <Link to={`/teacher/exams/${e.id}/results`} className="btn-ghost btn-sm" title="Results"><BarChart3 className="size-3.5" /></Link>}
                  <ChevronRight className="size-4 text-stone-300 transition group-hover:translate-x-0.5 group-hover:text-stone-500" />
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </>
  );
}
