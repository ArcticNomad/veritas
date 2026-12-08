import { useState } from 'react';
import { Search } from 'lucide-react';
import { PageHeader, PageLoader, ErrorBox, ExamStatusBadge, useLoad, fmtDate, fmtDateTime } from '@veritas/ui';
import { api } from '../api.js';

function Filter({ q, setQ, placeholder }) {
  return (
    <label className="relative mb-4 block max-w-md">
      <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-stone-400" />
      <input className="input pl-9" placeholder={placeholder} value={q} onChange={(e) => setQ(e.target.value)} />
    </label>
  );
}
const match = (q, ...fields) => !q || fields.some((f) => String(f || '').toLowerCase().includes(q.toLowerCase()));

export function CoursesPage() {
  const [q, setQ] = useState('');
  const { data, error, loading, reload } = useLoad(() => api.get('/courses').then((d) => d.courses));
  if (loading && !data) return <PageLoader />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  const rows = data.filter((c) => match(q, c.title, c.code, c.teacher_name));
  return (
    <>
      <PageHeader eyebrow="Oversight" title="Courses" subtitle={`${data.length} courses`} />
      <Filter q={q} setQ={setQ} placeholder="Search course or instructor" />
      <div className="card overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="border-b border-line text-left text-xs uppercase tracking-wider text-stone-500"><tr><th className="px-4 py-3">Course</th><th className="px-4 py-3">Instructor</th><th className="px-4 py-3">Students</th><th className="px-4 py-3">Exams</th><th className="px-4 py-3">Created</th></tr></thead>
          <tbody className="divide-y divide-line">
            {rows.map((c) => (
              <tr key={c.id}><td className="px-4 py-3"><b>{c.title}</b> <span className="text-xs text-stone-500">{c.code}</span></td><td className="px-4 py-3">{c.teacher_name}<div className="text-xs text-stone-500">{c.teacher_email}</div></td><td className="px-4 py-3">{c.students}</td><td className="px-4 py-3">{c.exams}</td><td className="px-4 py-3 text-xs text-stone-600">{fmtDate(c.created_at)}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

export function ExamsPage() {
  const [q, setQ] = useState('');
  const { data, error, loading, reload } = useLoad(() => api.get('/exams').then((d) => d.exams));
  if (loading && !data) return <PageLoader />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  const rows = data.filter((e) => match(q, e.title, e.course_title, e.teacher_name));
  return (
    <>
      <PageHeader eyebrow="Oversight" title="Exams" subtitle="Integrity signals across every course." />
      <Filter q={q} setQ={setQ} placeholder="Search exam, course or instructor" />
      <div className="card overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="border-b border-line text-left text-xs uppercase tracking-wider text-stone-500"><tr><th className="px-4 py-3">Exam</th><th className="px-4 py-3">Type</th><th className="px-4 py-3">Window</th><th className="px-4 py-3">Attempts</th><th className="px-4 py-3">High flags</th><th className="px-4 py-3">ID failures</th><th className="px-4 py-3">Status</th></tr></thead>
          <tbody className="divide-y divide-line">
            {rows.map((e) => (
              <tr key={e.id}>
                <td className="px-4 py-3"><b>{e.title}</b><div className="text-xs text-stone-500">{e.course_title} · {e.teacher_name}</div></td>
                <td className="px-4 py-3 capitalize">{e.mode}</td>
                <td className="px-4 py-3 text-xs text-stone-600">{fmtDateTime(e.start_at)}<br />→ {fmtDateTime(e.end_at)}</td>
                <td className="px-4 py-3">{e.attempts}</td>
                <td className={`px-4 py-3 ${e.high_flags ? 'font-semibold text-rose-700' : ''}`}>{e.high_flags}</td>
                <td className={`px-4 py-3 ${e.id_failures ? 'font-semibold text-rose-700' : ''}`}>{e.id_failures}</td>
                <td className="px-4 py-3"><ExamStatusBadge status={e.status} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
