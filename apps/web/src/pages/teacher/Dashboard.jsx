import { Link } from 'react-router-dom';
import { Plus, Radio, MessageSquareWarning, FileText, Inbox, LifeBuoy, Library, BookOpen } from 'lucide-react';
import { api } from '../../lib/api.js';
import { useLoad, useSocketEvent } from '../../lib/hooks.js';
import { useAuth } from '../../lib/auth.jsx';
import { PageLoader, ErrorBox, ExamStatusBadge, ago, fmtDateTime } from '@veritas/ui';
import { Ring, BarRows, CornerArrow } from '../../components/Viz.jsx';

function Kpi({ label, value, unit, to }) {
  const body = (
    <>
      <div className="text-xs font-medium text-stone-500">{label}</div>
      <div className="mt-2 flex items-baseline gap-1.5"><span className="metric">{value}</span>{unit && <span className="text-sm text-stone-500">{unit}</span>}</div>
    </>
  );
  return to
    ? <Link to={to} className="block border-line px-5 py-1 transition first:pl-0 hover:opacity-70 sm:border-l sm:first:border-l-0">{body}</Link>
    : <div className="border-line px-5 py-1 first:pl-0 sm:border-l sm:first:border-l-0">{body}</div>;
}

export default function TeacherDashboard() {
  const { user } = useAuth();
  const { data, error, loading, reload } = useLoad(async () => {
    const [c, e, a, q] = await Promise.all([api.get('/courses'), api.get('/exams'), api.get('/appeals?status=open'), api.get('/exams/review-queue')]);
    return { courses: c.courses, exams: e.exams, appeals: a.appeals, queue: q };
  });
  useSocketEvent('appeal:new', reload);

  if (loading && !data) return <PageLoader />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  const { courses, exams, appeals, queue } = data;
  const live = exams.filter((e) => e.live_count > 0);
  const liveStudents = live.reduce((s, e) => s + e.live_count, 0);
  const help = exams.reduce((s, e) => s + (e.open_help || 0), 0);
  const students = courses.reduce((s, c) => s + c.student_count, 0);
  const finished = exams.reduce((s, e) => s + (e.finished_count || 0), 0);
  const graded = exams.reduce((s, e) => s + (e.graded_count || 0), 0);
  const kinds = queue.items.reduce((acc, it) => {
    for (const r of it.reasons) acc[r.kind] = (acc[r.kind] || 0) + 1;
    if (it.flags.high) acc.high = (acc.high || 0) + 1;
    return acc;
  }, {});
  const calm = queue.total === 0 && help === 0;

  return (
    <>
      {/* hero: who + KPIs */}
      <div className="grid gap-5 xl:grid-cols-[minmax(0,24rem)_1fr]">
        <div className="card flex items-center gap-4 p-5">
          <span className="grid size-16 shrink-0 place-items-center rounded-full bg-ink-900"><img src="/logo-dark.png" alt="" className="size-11 object-contain" /></span>
          <div className="min-w-0">
            <div className="truncate font-display text-2xl font-normal">{user.name}</div>
            <div className="truncate text-xs text-stone-500">{courses.length} course{courses.length === 1 ? '' : 's'} · {students} students · {exams.length} exams</div>
            <span className={`mt-2 inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${calm ? 'bg-brand-300 text-ink-900' : 'bg-coral text-white'}`}>
              <span className={`size-1.5 rounded-full ${calm ? 'bg-ink-900' : 'bg-white'}`} />
              {calm ? 'All calm' : `${queue.total + help} thing${queue.total + help === 1 ? '' : 's'} need you`}
            </span>
          </div>
        </div>
        <div className="flex flex-col justify-between gap-4">
          <div className="grid grid-cols-2 gap-y-4 sm:flex">
            <Kpi label="Exams live" value={live.length} unit={`/ ${exams.filter((e) => e.status === 'published').length}`} />
            <Kpi label="Students writing" value={liveStudents} />
            <Kpi label="Needs attention" value={queue.total} unit="attempts" to="/teacher/review" />
            <Kpi label="Help requests" value={help} unit="open" />
            <Kpi label="Open appeals" value={appeals.length} to="/teacher/appeals" />
          </div>
          <div className="flex flex-wrap gap-2">
            <Link to="/teacher/exams/new" className="btn-primary"><Plus className="size-4" /> New exam</Link>
            <Link to="/teacher/courses" className="btn-outline"><BookOpen className="size-4" /> Courses</Link>
            <Link to="/teacher/bank" className="btn-outline"><Library className="size-4" /> Question bank</Link>
            <Link to="/teacher/review" className="btn-outline"><Inbox className="size-4" /> Review queue</Link>
          </div>
        </div>
      </div>

      {/* feature cards */}
      <div className="mt-7 grid gap-5 lg:grid-cols-3">
        <Link to="/teacher/review" className="group panel-coral flex min-h-64 flex-col p-6 transition hover:brightness-105">
          <div className="flex items-start justify-between"><span className="font-display text-2xl font-normal">Needs attention</span><CornerArrow /></div>
          <div className="mt-3 flex items-baseline gap-2"><span className="font-display text-7xl font-light leading-none">{queue.total}</span><span className="text-sm opacity-90">attempts to review</span></div>
          <div className="mt-auto pt-6">
            <BarRows rows={[
              { label: 'Open appeals', value: kinds.appeal || 0 },
              { label: 'High flags', value: kinds.high || 0, accent: 'bg-brand-300' },
              { label: 'Identity', value: kinds.identity || 0 },
              { label: 'Student notes', value: kinds.note || 0 },
            ]} />
          </div>
        </Link>

        <div className="panel-lime flex min-h-64 flex-col p-6">
          <div className="flex items-start justify-between"><span className="font-display text-2xl font-normal">Live now</span><Radio className="size-5" /></div>
          {live.length === 0 ? (
            <p className="mt-4 text-sm text-ink-900/70">No exams are running. When students start, each live exam shows here with its help requests.</p>
          ) : (
            <div className="mt-3 divide-y divide-ink-900/10">
              {live.slice(0, 4).map((e, i) => (
                <Link key={e.id} to={`/teacher/exams/${e.id}/monitor`} className="group flex items-center gap-3 py-3 transition hover:opacity-80">
                  <span className="grid size-9 shrink-0 place-items-center rounded-full border border-ink-900/30 text-sm transition group-hover:bg-ink-900 group-hover:text-brand-300">›</span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[11px] opacity-60">/{String(i + 1).padStart(2, '0')} · {e.course_title}</span>
                    <span className="block truncate font-semibold">{e.title}</span>
                  </span>
                  <span className="text-right">
                    <span className="block font-display text-3xl font-light leading-none">{e.live_count}</span>
                    {e.open_help > 0 && <span className="text-[11px] font-semibold"><LifeBuoy className="mr-0.5 inline size-3" />{e.open_help} help</span>}
                  </span>
                </Link>
              ))}
            </div>
          )}
        </div>

        <div className="panel-dark flex min-h-64 flex-col p-6">
          <div className="flex items-start justify-between">
            <div><div className="font-display text-2xl font-normal">Marking progress</div><div className="text-xs text-stone-400">Across all submitted attempts</div></div>
          </div>
          <div className="my-auto py-3"><Ring value={graded} max={finished || 1} size={170} label={finished ? `${Math.round((graded / finished) * 100)}%` : '—'} sub={`${graded} of ${finished} graded`} /></div>
          {finished > graded && (
            <div className="flex flex-wrap gap-1.5">
              {exams.filter((e) => e.finished_count > e.graded_count).slice(0, 3).map((e) => (
                <Link key={e.id} to={`/teacher/exams/${e.id}/grade`} className="rounded-full bg-white/10 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-brand-300 hover:text-ink-900">
                  {e.title} · {e.finished_count - e.graded_count} left
                </Link>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* lists */}
      <div className="mt-5 grid gap-5 lg:grid-cols-5">
        <section className="card p-6 lg:col-span-3">
          <div className="mb-4 flex items-center justify-between">
            <div><div className="font-display text-2xl font-normal">Exams</div><div className="text-xs text-stone-500">Most recent first</div></div>
            <Link to="/teacher/exams" className="btn-outline btn-sm">All exams</Link>
          </div>
          {exams.length === 0 ? (
            <div className="rounded-2xl bg-white/70 p-6 text-center text-sm text-stone-500">No exams yet. <Link to="/teacher/courses" className="font-semibold text-brand-700 hover:underline">Create a course</Link>, then add an exam.</div>
          ) : (
            <div className="space-y-2">
              {exams.slice(0, 6).map((e) => (
                <Link key={e.id} to={`/teacher/exams/${e.id}`} className="flex items-center gap-4 rounded-2xl bg-white/70 px-4 py-3 transition hover:bg-white hover:shadow-sm">
                  <FileText className="size-4 shrink-0 text-stone-400" />
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-semibold">{e.title}</div>
                    <div className="truncate text-xs text-stone-500">{e.course_title} · {e.question_count} questions{e.start_at ? ` · opens ${fmtDateTime(e.start_at)}` : ''}</div>
                  </div>
                  {e.live_count > 0 && <span className="chip bg-brand-300 text-ink-900">{e.live_count} live</span>}
                  <ExamStatusBadge status={e.status} />
                </Link>
              ))}
            </div>
          )}
        </section>

        <section className="card p-6 lg:col-span-2">
          <div className="mb-4 flex items-center justify-between">
            <div><div className="font-display text-2xl font-normal">Appeals</div><div className="text-xs text-stone-500">Open after results are released</div></div>
            <Link to="/teacher/appeals" className="btn-outline btn-sm">All</Link>
          </div>
          {appeals.length === 0 ? (
            <div className="rounded-2xl bg-white/70 p-6 text-center text-sm text-stone-500"><MessageSquareWarning className="mx-auto mb-2 size-5 text-stone-400" />No open appeals.</div>
          ) : (
            <div className="space-y-2">
              {appeals.slice(0, 6).map((a) => (
                <Link key={a.id} to={`/teacher/appeals/${a.id}`} className="flex items-center gap-3 rounded-2xl bg-white/70 px-4 py-3 transition hover:bg-white hover:shadow-sm">
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-semibold">{a.student_name}</div>
                    <div className="truncate text-xs text-stone-500">{a.flag_label} · {a.exam_title}</div>
                  </div>
                  <span className="text-[11px] text-stone-400">{ago(a.created_at)}</span>
                </Link>
              ))}
            </div>
          )}
        </section>
      </div>
    </>
  );
}
