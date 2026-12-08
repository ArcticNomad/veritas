import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Plus, BookOpen, Users, FileText, Copy } from 'lucide-react';
import { api } from '../../lib/api.js';
import { useLoad } from '../../lib/hooks.js';
import { useToast } from '@veritas/ui';
import { PageHeader, PageLoader, ErrorBox, Empty, Modal, Field } from '@veritas/ui';

export function CourseForm({ initial = { title: '', code: '' }, onSaved, onClose, open }) {
  const [form, setForm] = useState(initial);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const d = initial.id ? await api.put(`/courses/${initial.id}`, form) : await api.post('/courses', form);
      onSaved(d.course);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal open={open} onClose={onClose} title={initial.id ? 'Edit course' : 'New course'}
      footer={<><button className="btn-ghost" onClick={onClose}>Cancel</button><button form="course-form" className="btn-primary" disabled={busy}>Save</button></>}>
      <form id="course-form" onSubmit={save} className="space-y-4">
        <Field label="Course title"><input className="input" required minLength={2} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="Programming Fundamentals" /></Field>
        <Field label="Course code"><input className="input" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} placeholder="CSC-102" /></Field>
      </form>
    </Modal>
  );
}

export default function TeacherCourses() {
  const { data, error, loading, reload } = useLoad(() => api.get('/courses').then((d) => d.courses));
  const [open, setOpen] = useState(false);
  const toast = useToast();
  if (loading && !data) return <PageLoader />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;

  return (
    <>
      <PageHeader eyebrow="Instructor" title="Courses" subtitle="Students join a course with its code; exams belong to a course."
        actions={<button className="btn-primary" onClick={() => setOpen(true)}><Plus className="size-4" /> New course</button>} />
      {data.length === 0 ? (
        <Empty icon={BookOpen} title="Create your first course" body="You'll get a join code to share with students." action={<button className="btn-primary" onClick={() => setOpen(true)}>New course</button>} />
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {data.map((c) => (
            <div key={c.id} className="card flex flex-col p-5">
              <div className="text-xs font-bold uppercase tracking-wider text-stone-500">{c.code || 'Course'}</div>
              <Link to={`/teacher/courses/${c.id}`} className="mt-1 font-display text-2xl hover:text-brand-700">{c.title}</Link>
              <div className="mt-3 flex gap-4 text-sm text-stone-600">
                <span className="flex items-center gap-1.5"><Users className="size-4" /> {c.student_count}</span>
                <span className="flex items-center gap-1.5"><FileText className="size-4" /> {c.exam_count}</span>
              </div>
              <div className="mt-5 flex items-center justify-between rounded-xl bg-paper px-3 py-2">
                <span className="text-xs text-stone-500">Join code</span>
                <button className="flex items-center gap-2 font-mono text-sm font-bold tracking-widest" onClick={() => { navigator.clipboard?.writeText(c.join_code); toast.success('Join code copied'); }}>
                  {c.join_code} <Copy className="size-3.5 text-stone-400" />
                </button>
              </div>
              <Link to={`/teacher/courses/${c.id}`} className="btn-outline mt-3">Open course</Link>
            </div>
          ))}
        </div>
      )}
      {open && <CourseForm open onClose={() => setOpen(false)} onSaved={() => { setOpen(false); reload(); toast.success('Course created'); }} />}
    </>
  );
}
