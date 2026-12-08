import { Link } from 'react-router-dom';
import { CalendarClock, PlayCircle, CheckCircle2, Laptop, FileScan, Clock, GraduationCap, MonitorCheck, AlertTriangle } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../../lib/api.js';
import { useLoad, useSocketEvent } from '../../lib/hooks.js';
import { useAuth } from '../../lib/auth.jsx';
import { PageHeader, PageLoader, ErrorBox, Empty, StatusBadge } from '@veritas/ui';
import { fmtDateTime } from '@veritas/ui';

function ExamCard({ e }) {
  const live = e.attempt && ['in_progress', 'uploading'].includes(e.attempt.status);
  const done = e.attempt && !live;
  return (
    <div className="card flex flex-col p-5">
      <div className="flex items-center justify-between">
        <span className="text-xs font-bold uppercase tracking-wider text-stone-500">{e.course_title}</span>
        {e.mode === 'paper' ? <span className="chip bg-amber-100 text-amber-800"><FileScan className="size-3" /> Paper</span> : <span className="chip bg-brand-100 text-brand-800"><Laptop className="size-3" /> Online</span>}
      </div>
      <div className="mt-2 font-display text-2xl leading-tight">{e.title}</div>
      {e.is_practice && <div className="mt-1 text-xs font-semibold text-sky-700"><GraduationCap className="mr-1 inline size-3.5" />Practice — doesn’t count; try the exam room before the real thing</div>}
      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-stone-600">
        <span className="flex items-center gap-1"><Clock className="size-3.5" />{e.duration_min} min</span>
        {e.total_marks > 0 && <span>{e.total_marks} marks</span>}
        {e.end_at && <span>closes {fmtDateTime(e.end_at)}</span>}
      </div>
      <div className="mt-auto pt-5">
        {live && <Link to={`/student/exams/${e.id}`} className="btn-brand w-full"><PlayCircle className="size-4" /> Resume exam</Link>}
        {done && (
          <div className="flex items-center justify-between gap-2">
            <StatusBadge status={e.attempt.status} />
            {(e.results_published || e.is_practice) && e.attempt.total_score != null && <span className="text-sm">Score <b>{e.attempt.total_score}</b>/{e.total_marks}</span>}
            <Link to={`/student/attempts/${e.attempt.id}`} className="btn-outline btn-sm">View</Link>
          </div>
        )}
        {!e.attempt && e.window === 'open' && <Link to={`/student/exams/${e.id}`} className="btn-primary w-full">Start exam →</Link>}
        {!e.attempt && e.window === 'upcoming' && <div className="rounded-xl bg-paper px-3 py-2 text-center text-xs font-semibold text-stone-600">Opens {fmtDateTime(e.start_at)}</div>}
        {!e.attempt && ['ended', 'closed'].includes(e.window) && <div className="rounded-xl bg-paper px-3 py-2 text-center text-xs font-semibold text-stone-500">Closed — not attempted</div>}
      </div>
    </div>
  );
}

export default function StudentDashboard() {
  const { user } = useAuth();
  const { data, error, loading, reload } = useLoad(() => api.get('/student/exams').then((d) => d.exams));
  const [check, setCheck] = useState(undefined);
  useEffect(() => { api.get('/student/system-check').then((d) => setCheck(d.last)).catch(() => setCheck(null)); }, []);
  useSocketEvent('notification', (n) => ['exam_published', 'results', 'terminated'].includes(n.type) && reload());
  if (loading && !data) return <PageLoader />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;

  const active = data.filter((e) => (e.attempt && ['in_progress', 'uploading'].includes(e.attempt.status)) || (!e.attempt && e.window === 'open'));
  const upcoming = data.filter((e) => !e.attempt && e.window === 'upcoming');
  const done = data.filter((e) => (e.attempt && !['in_progress', 'uploading'].includes(e.attempt.status)) || (!e.attempt && ['ended', 'closed'].includes(e.window)));

  const Section = ({ icon: Icon, title, items }) => items.length > 0 && (
    <section className="mb-10">
      <h2 className="mb-3 flex items-center gap-2 font-bold"><Icon className="size-4 text-brand-700" /> {title}</h2>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{items.map((e) => <ExamCard key={e.id} e={e} />)}</div>
    </section>
  );

  return (
    <>
      <PageHeader eyebrow="Student" title={`Hi, ${user.name.split(' ')[0]}.`} subtitle="Your exams across all enrolled courses." actions={<Link to="/student/courses" className="btn-outline"><GraduationCap className="size-4" /> Join a course</Link>} />
      {check !== undefined && (!check || !check.passed) && (
        <Link to="/student/system-check" className={`mb-6 flex items-center gap-3 rounded-2xl p-4 text-sm ${check ? 'bg-amber-50 text-amber-900' : 'bg-brand-50 text-brand-900'}`}>
          {check ? <AlertTriangle className="size-5 shrink-0" /> : <MonitorCheck className="size-5 shrink-0" />}
          <span><b>{check ? 'Your last system check had problems.' : 'Run a system check before exam day.'}</b> It takes a minute and tests your camera, browser and connection — so there are no surprises when the timer starts.</span>
          <span className="ml-auto shrink-0 font-semibold">Run it →</span>
        </Link>
      )}
      {data.length === 0 ? (
        <Empty icon={GraduationCap} title="No exams yet" body="Join a course with the code your instructor gave you. Published exams appear here." action={<Link to="/student/courses" className="btn-primary">Join a course</Link>} />
      ) : (
        <>
          <Section icon={PlayCircle} title="Available now" items={active} />
          <Section icon={CalendarClock} title="Upcoming" items={upcoming} />
          <Section icon={CheckCircle2} title="Completed" items={done} />
        </>
      )}
    </>
  );
}
