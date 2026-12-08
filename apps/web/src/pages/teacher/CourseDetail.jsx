import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Plus, Copy, RefreshCw, Trash2, Users, FileText, Pencil, CheckCircle2, XCircle, MinusCircle, GraduationCap } from 'lucide-react';
import { api } from '../../lib/api.js';
import { useLoad } from '../../lib/hooks.js';
import { useToast, useConfirm } from '@veritas/ui';
import { PageHeader, PageLoader, ErrorBox, Empty, ExamStatusBadge } from '@veritas/ui';
import { fmtDate, fmtDateTime } from '@veritas/ui';
import { CourseForm } from './Courses.jsx';

export default function CourseDetail() {
  const { id } = useParams();
  const nav = useNavigate();
  const toast = useToast();
  const confirm = useConfirm();
  const { data, error, loading, reload } = useLoad(() => api.get(`/courses/${id}`), [id]);
  const [editing, setEditing] = useState(false);

  if (loading && !data) return <PageLoader />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  const { course, students, exams, practice_exams: practiceExams } = data;
  const ready = students.filter((s) => s.face_enrolled && s.system_check?.passed).length;

  const regen = async () => {
    if (!(await confirm({ title: 'Generate a new join code?', body: 'The old code will stop working immediately.', confirmLabel: 'New code' }))) return;
    await api.post(`/courses/${id}/regenerate-code`);
    reload();
  };
  const removeStudent = async (s) => {
    if (!(await confirm({ title: `Remove ${s.name}?`, body: 'They will lose access to this course and its exams.', confirmLabel: 'Remove', danger: true }))) return;
    await api.del(`/courses/${id}/students/${s.id}`);
    reload();
  };
  const del = async () => {
    if (!(await confirm({ title: 'Delete this course?', body: 'All its exams, attempts and appeals will be permanently deleted.', confirmLabel: 'Delete course', danger: true }))) return;
    await api.del(`/courses/${id}`);
    toast.success('Course deleted');
    nav('/teacher/courses');
  };

  return (
    <>
      <PageHeader back={{ to: '/teacher/courses', label: 'Courses' }} eyebrow={course.code || 'Course'} title={course.title}
        actions={<>
          <button className="btn-outline" onClick={() => setEditing(true)}><Pencil className="size-4" /> Edit</button>
          <button className="btn-ghost text-rose-700" onClick={del}><Trash2 className="size-4" /></button>
          <Link to={`/teacher/exams/new?course=${course.id}`} className="btn-primary"><Plus className="size-4" /> New exam</Link>
        </>} />

      <div className="card mb-6 flex flex-wrap items-center justify-between gap-4 p-5">
        <div>
          <div className="text-xs font-semibold uppercase tracking-wider text-stone-500">Student join code</div>
          <div className="mt-1 font-mono text-3xl font-bold tracking-[0.3em]">{course.join_code}</div>
          <div className="text-xs text-stone-500">Students enter this under <b>Courses → Join a course</b>.</div>
        </div>
        <div className="flex gap-2">
          <button className="btn-outline" onClick={() => { navigator.clipboard?.writeText(course.join_code); toast.success('Copied'); }}><Copy className="size-4" /> Copy</button>
          <button className="btn-ghost" onClick={regen}><RefreshCw className="size-4" /> New code</button>
        </div>
      </div>

      <div className="grid gap-6 xl:grid-cols-5">
        <section className="xl:col-span-2">
          <h2 className="mb-3 flex items-center gap-2 font-bold"><FileText className="size-4" /> Exams ({exams.length})</h2>
          {exams.length === 0 ? <Empty icon={FileText} title="No exams in this course" action={<Link to={`/teacher/exams/new?course=${course.id}`} className="btn-primary">Create exam</Link>} /> : (
            <div className="card divide-y divide-line">
              {exams.map((e) => (
                <Link key={e.id} to={`/teacher/exams/${e.id}`} className="flex items-center justify-between gap-4 px-4 py-3 hover:bg-paper">
                  <div>
                    <div className="flex items-center gap-2 font-semibold">{e.title}{e.is_practice && <span className="chip bg-sky-50 text-sky-800"><GraduationCap className="size-3" />Practice</span>}</div>
                    <div className="text-xs text-stone-500">{e.mode === 'paper' ? 'Paper-based' : 'Online'} · {e.duration_min} min · {fmtDateTime(e.start_at)}</div>
                  </div>
                  <ExamStatusBadge status={e.status} />
                </Link>
              ))}
            </div>
          )}
        </section>
        <section className="xl:col-span-3">
          <h2 className="mb-1 flex items-center gap-2 font-bold"><Users className="size-4" /> Students ({students.length})</h2>
          <p className="mb-3 text-xs text-stone-500">
            Exam readiness: {ready} of {students.length} have enrolled their face and passed a system check.
            {practiceExams === 0 && <> Tip: publish a <b>practice exam</b> (Exam → Details → Practice exam) so students can rehearse days before.</>}
          </p>
          {students.length === 0 ? <Empty icon={Users} title="No students yet" body="Share the join code above." /> : (
            <div className="card overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="border-b border-line text-left text-[11px] uppercase tracking-wider text-stone-500">
                  <tr><th className="px-3 py-2">Student</th><th className="px-2 py-2">Face ID</th><th className="px-2 py-2">System check</th>{practiceExams > 0 && <th className="px-2 py-2">Practice</th>}<th /></tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {students.map((s) => (
                    <tr key={s.id}>
                      <td className="px-3 py-2"><div className="font-semibold">{s.name}</div><div className="text-xs text-stone-500">{s.reg_no || s.email}</div></td>
                      <td className="px-2 py-2">{s.face_enrolled ? <CheckCircle2 className="size-4 text-emerald-600" /> : <span className="flex items-center gap-1 text-xs text-rose-700"><XCircle className="size-4" /> not enrolled</span>}</td>
                      <td className="px-2 py-2 text-xs">
                        {!s.system_check ? <span className="flex items-center gap-1 text-stone-400"><MinusCircle className="size-4" /> never run</span>
                          : s.system_check.passed ? <span className="flex items-center gap-1 text-emerald-700" title={fmtDateTime(s.system_check.at)}><CheckCircle2 className="size-4" /> passed {fmtDate(s.system_check.at)}</span>
                            : <span className="flex items-center gap-1 text-amber-700" title={fmtDateTime(s.system_check.at)}><XCircle className="size-4" /> failed: {s.system_check.failed.join(', ') || 'see details'}</span>}
                      </td>
                      {practiceExams > 0 && <td className="px-2 py-2 text-xs">{s.practice_done ? <span className="text-emerald-700">{s.practice_done}/{practiceExams} done</span> : <span className="text-stone-400">not yet</span>}</td>}
                      <td className="px-2 py-2 text-right"><button onClick={() => removeStudent(s)} className="text-stone-400 hover:text-rose-600" aria-label="Remove"><Trash2 className="size-4" /></button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
      {editing && <CourseForm open initial={course} onClose={() => setEditing(false)} onSaved={() => { setEditing(false); reload(); }} />}
    </>
  );
}
