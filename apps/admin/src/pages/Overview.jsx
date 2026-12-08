import { Link } from 'react-router-dom';
import { UserCheck, ScanFace, Radio, MessageSquareWarning } from 'lucide-react';
import { PageHeader, PageLoader, ErrorBox, Stat, useLoad, ago } from '@veritas/ui';
import { api } from '../api.js';
import { actionLabel } from './AuditLog.jsx';

export default function Overview() {
  const { data, error, loading, reload } = useLoad(() => api.get('/overview'));
  if (loading && !data) return <PageLoader />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  const d = data;
  const teachers = d.users.filter((u) => u.role === 'teacher').reduce((s, u) => s + u.n, 0);
  const maxDay = Math.max(1, ...d.flags_by_day.map((x) => x.low + x.medium + x.high));
  const idTotal = Object.values(d.identity_checks).reduce((s, n) => s + n, 0);

  return (
    <>
      <PageHeader eyebrow="Administration" title="Platform overview" />
      {(d.pending_teachers > 0 || d.pending_face_requests > 0) && (
        <div className="mb-6 grid gap-3 md:grid-cols-2">
          {d.pending_teachers > 0 && (
            <Link to="/users?status=pending" className="card flex items-center gap-3 border-amber-200 bg-amber-50 p-4 hover:bg-amber-100/60">
              <UserCheck className="size-5 text-amber-700" /><span className="font-semibold">{d.pending_teachers} instructor account(s) awaiting approval</span>
            </Link>
          )}
          {d.pending_face_requests > 0 && (
            <Link to="/face-requests" className="card flex items-center gap-3 border-violet-200 bg-violet-50 p-4 hover:bg-violet-100/60">
              <ScanFace className="size-5 text-violet-700" /><span className="font-semibold">{d.pending_face_requests} face re-enrollment request(s)</span>
            </Link>
          )}
        </div>
      )}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat label="Students" value={d.students} sub={`${d.face_enrolled} with face enrolled`} />
        <Stat label="Instructors" value={teachers} sub={`${d.pending_teachers} pending`} />
        <Stat label="Courses" value={d.courses} sub={`${d.exams.published || 0} published exams`} />
        <Stat label="Live attempts" value={d.live_attempts} tone={d.live_attempts ? 'brand' : 'default'} sub={`${d.open_appeals} open appeals`} />
      </div>

      <div className="mt-8 grid gap-6 lg:grid-cols-3">
        <div className="card p-5 lg:col-span-2">
          <div className="font-bold">Proctoring flags — last 7 days</div>
          <div className="mt-6 flex h-44 items-end gap-3">
            {d.flags_by_day.map((x) => {
              const total = x.low + x.medium + x.high;
              return (
                <div key={x.day} className="flex flex-1 flex-col items-center gap-1.5">
                  <span className="text-[11px] text-stone-500">{total || ''}</span>
                  <div className="flex w-full max-w-10 flex-col-reverse overflow-hidden rounded-md bg-paper-2" style={{ height: `${Math.max(4, (total / maxDay) * 140)}px` }}>
                    <div className="bg-sky-500" style={{ flex: x.low }} /><div className="bg-amber-500" style={{ flex: x.medium }} /><div className="bg-rose-500" style={{ flex: x.high }} />
                  </div>
                  <span className="text-[11px] text-stone-500">{new Date(x.day).toLocaleDateString(undefined, { weekday: 'short' })}</span>
                </div>
              );
            })}
          </div>
          <div className="mt-4 flex gap-4 text-xs text-stone-600">
            <span className="flex items-center gap-1"><span className="size-2 rounded-full bg-rose-500" /> high</span>
            <span className="flex items-center gap-1"><span className="size-2 rounded-full bg-amber-500" /> medium</span>
            <span className="flex items-center gap-1"><span className="size-2 rounded-full bg-sky-500" /> low</span>
          </div>
        </div>
        <div className="card p-5">
          <div className="font-bold">Identity checks — 7 days</div>
          {idTotal === 0 ? <p className="mt-3 text-sm text-stone-500">None yet.</p> : (
            <div className="mt-4 space-y-3">
              {['match', 'mismatch', 'no_face', 'multiple_faces'].map((k) => (
                <div key={k}>
                  <div className="flex justify-between text-xs"><span className="font-semibold capitalize">{k.replace('_', ' ')}</span><span>{d.identity_checks[k] || 0}</span></div>
                  <div className="mt-1 h-2 overflow-hidden rounded-full bg-paper-2"><div className={k === 'match' ? 'h-full bg-emerald-500' : 'h-full bg-rose-500'} style={{ width: `${((d.identity_checks[k] || 0) / idTotal) * 100}%` }} /></div>
                </div>
              ))}
            </div>
          )}
          <div className="mt-6 grid grid-cols-2 gap-2 text-sm">
            <Link to="/exams" className="btn-outline btn-sm"><Radio className="size-3.5" /> Exams</Link>
            <Link to="/audit" className="btn-outline btn-sm"><MessageSquareWarning className="size-3.5" /> Audit</Link>
          </div>
        </div>
      </div>

      <div className="card mt-6">
        <div className="flex items-center justify-between border-b border-line px-5 py-3"><span className="font-bold">Recent activity</span><Link to="/audit" className="text-xs font-semibold text-brand-700">View all →</Link></div>
        <div className="divide-y divide-line">
          {d.recent_audit.map((a) => (
            <div key={a.id} className="flex flex-wrap items-center gap-3 px-5 py-2.5 text-sm">
              <span className="w-40 shrink-0 font-semibold">{actionLabel(a.action)}</span>
              <span className="min-w-0 flex-1 truncate text-stone-600">{a.actor_label || a.actor_type}</span>
              <span className="text-xs text-stone-400">{ago(a.created_at)}</span>
            </div>
          ))}
        </div>
      </div>
    </>
  );
}
