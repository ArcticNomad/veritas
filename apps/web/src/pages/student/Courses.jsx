import { useState } from 'react';
import { GraduationCap, LogOut } from 'lucide-react';
import { api } from '../../lib/api.js';
import { useLoad } from '../../lib/hooks.js';
import { useToast, useConfirm } from '@veritas/ui';
import { PageHeader, PageLoader, ErrorBox, Empty } from '@veritas/ui';
import { fmtDate } from '@veritas/ui';

export default function StudentCourses() {
  const toast = useToast();
  const confirm = useConfirm();
  const { data, error, loading, reload } = useLoad(() => api.get('/student/courses').then((d) => d.courses));
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);

  const join = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const d = await api.post('/student/courses/join', { code });
      toast.success(`Joined ${d.course.title}`);
      setCode('');
      reload();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  };
  const leave = async (c) => {
    if (!(await confirm({ title: `Leave ${c.title}?`, confirmLabel: 'Leave', danger: true }))) return;
    await api.del(`/student/courses/${c.id}`);
    reload();
  };

  if (loading && !data) return <PageLoader />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  return (
    <>
      <PageHeader eyebrow="Student" title="Courses" />
      <form onSubmit={join} className="card mb-8 flex max-w-xl flex-wrap items-end gap-3 p-5">
        <label className="min-w-48 flex-1">
          <span className="label">Join a course</span>
          <input className="input font-mono uppercase tracking-[0.3em]" placeholder="CODE" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} minLength={4} maxLength={16} required />
        </label>
        <button className="btn-primary" disabled={busy}>Join</button>
      </form>
      {data.length === 0 ? <Empty icon={GraduationCap} title="Not enrolled anywhere yet" body="Ask your instructor for the course join code." /> : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {data.map((c) => (
            <div key={c.id} className="card p-5">
              <div className="text-xs font-bold uppercase tracking-wider text-stone-500">{c.code || 'Course'}</div>
              <div className="mt-1 font-display text-2xl">{c.title}</div>
              <div className="mt-1 text-sm text-stone-600">{c.teacher_name}</div>
              <div className="mt-4 flex items-center justify-between text-xs text-stone-500">
                Joined {fmtDate(c.enrolled_at)}
                <button className="flex items-center gap-1 hover:text-rose-600" onClick={() => leave(c)}><LogOut className="size-3.5" /> Leave</button>
              </div>
            </div>
          ))}
        </div>
      )}
    </>
  );
}
