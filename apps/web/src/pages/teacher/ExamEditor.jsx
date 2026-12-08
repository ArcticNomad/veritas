import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  Laptop, FileScan, Wand2, Hand, Upload, FileText, ListChecks, ShieldCheck, Settings2, Radio, BarChart3,
  Trash2, Send, Lock, Unlock, Save, AlertTriangle, Sparkles, RefreshCw, Copy, ClipboardCheck, GraduationCap,
} from 'lucide-react';
import { api, apiUrl } from '../../lib/api.js';
import { useLoad } from '../../lib/hooks.js';
import { useToast, useConfirm } from '@veritas/ui';
import { PageHeader, PageLoader, ErrorBox, Field, Toggle, Tabs, ExamStatusBadge, QTypeBadge, Spinner, Modal, MenuButton } from '@veritas/ui';
import ExamNav from '../../components/ExamNav.jsx';
import QuestionEditor, { withKeys } from '../../components/QuestionEditor.jsx';
import { fromLocalInput, toLocalInput } from '@veritas/ui';

const DEFAULTS = {
  title: '', instructions: '', mode: 'online', detection_mode: 'auto', duration_min: 60, upload_grace_min: 10,
  start_at: null, end_at: null, is_practice: false,
};

function ModeCard({ active, onClick, icon: Icon, title, body, disabled }) {
  return (
    <button type="button" disabled={disabled} onClick={onClick}
      className={`flex gap-3 rounded-2xl border p-4 text-left transition ${active ? 'border-ink-900 bg-ink-900 text-white' : 'border-line bg-white hover:bg-paper'} disabled:opacity-60`}>
      <Icon className={`mt-0.5 size-5 shrink-0 ${active ? 'text-brand-300' : 'text-brand-700'}`} />
      <span><span className="block font-bold">{title}</span><span className={`block text-xs ${active ? 'text-stone-300' : 'text-stone-500'}`}>{body}</span></span>
    </button>
  );
}

function DetailsForm({ form, setForm, courses, isNew, locked }) {
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  return (
    <div className="space-y-6">
      {isNew && (
        <Field label="Course">
          <select className="input" value={form.course_id || ''} onChange={(e) => setForm((f) => ({ ...f, course_id: Number(e.target.value) }))} required>
            <option value="" disabled>Select a course…</option>
            {courses.map((c) => <option key={c.id} value={c.id}>{c.title}{c.code ? ` (${c.code})` : ''}</option>)}
          </select>
        </Field>
      )}
      <Field label="Exam title"><input className="input" value={form.title} onChange={set('title')} placeholder="Midterm Examination" required /></Field>

      <div>
        <span className="label">How will students answer?</span>
        <div className="grid gap-3 md:grid-cols-2">
          <ModeCard active={form.mode === 'online'} disabled={locked} onClick={() => setForm((f) => ({ ...f, mode: 'online' }))} icon={Laptop} title="On the website" body="Typed answers in answer boxes; MCQs auto-marked." />
          <ModeCard active={form.mode === 'paper'} disabled={locked} onClick={() => setForm((f) => ({ ...f, mode: 'paper', detection_mode: f.detection_mode }))} icon={FileScan} title="On paper (e.g. maths)" body="Full upper body + hands on camera; upload scans at the end." />
        </div>
      </div>

      <div>
        <span className="label">Question set-up from the PDF</span>
        <div className="grid gap-3 md:grid-cols-2">
          <ModeCard active={form.detection_mode === 'auto'} onClick={() => setForm((f) => ({ ...f, detection_mode: 'auto' }))} icon={Wand2} title="Auto-detect" body="Read the PDF (scanned papers too) and split it into questions with their marks. You review and adjust before applying." />
          <ModeCard active={form.detection_mode === 'manual'} onClick={() => setForm((f) => ({ ...f, detection_mode: 'manual' }))} icon={Hand} title="Set up manually" body="Attach the PDF for reference and build the questions yourself." />
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <Field label="Opens at" hint="Leave empty to open as soon as it's published"><input type="datetime-local" className="input" value={toLocalInput(form.start_at)} onChange={(e) => setForm((f) => ({ ...f, start_at: fromLocalInput(e.target.value) }))} /></Field>
        <Field label="Closes at" hint="Attempts are cut off at this time"><input type="datetime-local" className="input" value={toLocalInput(form.end_at)} onChange={(e) => setForm((f) => ({ ...f, end_at: fromLocalInput(e.target.value) }))} /></Field>
        <Field label="Duration (minutes)"><input type="number" min={5} max={600} className="input" value={form.duration_min} onChange={(e) => setForm((f) => ({ ...f, duration_min: Number(e.target.value) }))} /></Field>
        {form.mode === 'paper' && <Field label="Scan upload window (minutes)" hint="Extra time after writing ends to photograph and upload pages"><input type="number" min={2} max={60} className="input" value={form.upload_grace_min} onChange={(e) => setForm((f) => ({ ...f, upload_grace_min: Number(e.target.value) }))} /></Field>}
      </div>
      <Field label="Instructions for students"><textarea className="input min-h-28" value={form.instructions || ''} onChange={set('instructions')} placeholder="Attempt all questions…" /></Field>
      <div className="card px-5">
        <Toggle label="Practice exam" hint="A low-stakes run-through students can take days before the real exam to test their camera, connection and the exam room. Results are shown to them immediately and it is excluded from marks exports."
          checked={!!form.is_practice} onChange={(v) => setForm((f) => ({ ...f, is_practice: v }))} />
      </div>
    </div>
  );
}

function ProctoringForm({ settings, setSettings }) {
  const s = settings;
  const set = (k) => (v) => setSettings((x) => ({ ...x, [k]: v }));
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <div className="card divide-y divide-line px-5">
        <Toggle label="Require full-screen" hint="Exiting full-screen raises a medium flag and blocks the exam until re-entered" checked={s.requireFullscreen} onChange={set('requireFullscreen')} />
        <Toggle label="Detect tab / window switching" checked={s.detectTabSwitch} onChange={set('detectTabSwitch')} />
        <Toggle label="Block copy, paste & right-click" checked={s.blockCopyPaste} onChange={set('blockCopyPaste')} />
        <div className="py-4 text-sm text-stone-500"><b className="text-stone-700">AI behaviour detection</b> (gaze, extra people, posture) — coming soon with our own trained cheat-detector model. The camera is still used for identity checks and to detect a covered camera.</div>
      </div>
      <div className="space-y-5">
        <div className="card space-y-5 p-5">
          <Field label="Escalate after repeats" hint="The Nth time the same behaviour is flagged, it becomes high severity and is marked as repeated">
            <input type="number" min={2} max={20} className="input" value={s.repeatThreshold} onChange={(e) => set('repeatThreshold')(Number(e.target.value))} />
          </Field>
          <Field label="Auto-end attempt after N high flags" hint="0 = never. Students can still appeal every flag afterwards.">
            <input type="number" min={0} max={50} className="input" value={s.autoTerminateHighFlags} onChange={(e) => set('autoTerminateHighFlags')(Number(e.target.value))} />
          </Field>
        </div>
        <div className="card divide-y divide-line px-5">
          <Toggle label="Verify identity before starting" hint="Student’s live photo must match their enrolled face (checked on the server)" checked={s.requireIdentity} onChange={set('requireIdentity')} />
          <Toggle label="Strict identity" hint="On: no match, no exam. Off: after 3 failed tries the student may continue with a high-severity flag for you to review." checked={s.strictIdentity} disabled={!s.requireIdentity} onChange={set('strictIdentity')} />
          <Toggle label="Periodic identity re-checks" hint="A still frame is compared every few minutes; mismatches raise a high flag. Frames that match are not stored." checked={s.periodicIdentityChecks} disabled={!s.requireIdentity} onChange={set('periodicIdentityChecks')} />
          {s.periodicIdentityChecks && s.requireIdentity && (
            <div className="py-3"><Field label="Re-check every (minutes)"><input type="number" min={2} max={60} className="input w-32" value={s.identityCheckMinutes} onChange={(e) => set('identityCheckMinutes')(Number(e.target.value))} /></Field></div>
          )}
        </div>
        <div className="card p-5">
          <Toggle label="Allow live camera check-ins" hint="During the exam you can view one student’s camera for up to 2 minutes. The student sees a clear “instructor viewing” banner, nothing is recorded, and every view is logged. Students are told in the lobby." checked={!!s.allowCameraView} onChange={set('allowCameraView')} />
          <Toggle label="Capture evidence snapshots" hint="Off by default for privacy. When on, a small still image is saved only at the moment a flag fires, and students are told before starting." checked={s.evidenceSnapshots} onChange={set('evidenceSnapshots')} />
        </div>
      </div>
    </div>
  );
}

function PaperTab({ exam, onExam, onApply, hasQuestions }) {
  const toast = useToast();
  const confirm = useConfirm();
  const fileRef = useRef(null);
  const [busy, setBusy] = useState(false);
  const [analysis, setAnalysis] = useState(null);
  const [drag, setDrag] = useState(false);
  const [v, setV] = useState(0);

  const upload = async (file) => {
    if (!file) return;
    if (file.type !== 'application/pdf') return toast.error('Please choose a PDF file');
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append('pdf', file);
      const d = await api.upload(`/exams/${exam.id}/pdf?analyze=${exam.detection_mode === 'auto' ? 1 : 0}`, fd);
      onExam(d.exam);
      setV((x) => x + 1);
      if (d.analysis) setAnalysis(d.analysis);
      toast.success('Question paper uploaded');
    } catch (e) {
      toast.error(e.message);
    } finally {
      setBusy(false);
    }
  };

  const analyze = async () => {
    setBusy(true);
    try {
      setAnalysis((await api.post(`/exams/${exam.id}/analyze`)).analysis);
    } catch (e) {
      toast.error(e.message);
    } finally {
      setBusy(false);
    }
  };

  const removePdf = async () => {
    if (!(await confirm({ title: 'Remove the question paper?', confirmLabel: 'Remove', danger: true }))) return;
    await api.del(`/exams/${exam.id}/pdf`);
    onExam({ ...exam, has_pdf: false, pdf_name: null });
    setAnalysis(null);
  };

  return (
    <div className="grid gap-6 xl:grid-cols-2">
      <div className="space-y-4">
        <div
          onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => { e.preventDefault(); setDrag(false); upload(e.dataTransfer.files[0]); }}
          className={`card flex flex-col items-center border-2 border-dashed p-8 text-center transition ${drag ? 'border-brand-500 bg-brand-50' : ''}`}
        >
          {busy ? <Spinner className="size-8" /> : <Upload className="size-8 text-stone-400" />}
          <div className="mt-3 font-semibold">{busy ? 'Reading the paper…' : exam.has_pdf ? 'Replace question paper' : 'Upload the question paper'}</div>
          <div className="text-xs text-stone-500">{busy ? 'Scanned or photographed papers are read with OCR — about 10 seconds per page.' : 'PDF, up to 15 MB — typed or scanned. Drag & drop or browse.'}</div>
          <input ref={fileRef} type="file" accept="application/pdf" className="hidden" onChange={(e) => upload(e.target.files[0])} />
          <button className="btn-primary mt-4" disabled={busy} onClick={() => fileRef.current.click()}>Choose PDF</button>
        </div>
        {exam.has_pdf && (
          <div className="card flex items-center justify-between p-4">
            <div className="flex items-center gap-3"><FileText className="size-5 text-brand-700" /><span className="text-sm font-semibold">{exam.pdf_name}</span></div>
            <div className="flex gap-2">
              <button className="btn-outline btn-sm" onClick={analyze} disabled={busy}><Sparkles className="size-3.5" /> {analysis ? 'Re-scan' : 'Scan for questions'}</button>
              <button className="btn-ghost btn-sm text-rose-600" onClick={removePdf}><Trash2 className="size-3.5" /></button>
            </div>
          </div>
        )}
        {analysis && (
          <div className="card p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="font-bold">Detected {analysis.questions.length} questions</div>
                <div className="mt-1 flex gap-2 text-xs">
                  <QTypeBadge type="mcq" /> {analysis.summary.mcq}
                  <QTypeBadge type="short" /> {analysis.summary.short}
                  <QTypeBadge type="long" /> {analysis.summary.long}
                </div>
              </div>
              {analysis.questions.length > 0 && (
                <button className="btn-brand" onClick={() => onApply(analysis.questions)}>
                  <Wand2 className="size-4" /> {hasQuestions ? 'Replace my questions' : 'Use these questions'}
                </button>
              )}
            </div>
            {analysis.warnings?.map((w) => <div key={w} className="mt-3 flex gap-2 rounded-xl bg-amber-50 p-3 text-sm text-amber-900"><AlertTriangle className="size-4 shrink-0" /> {w}</div>)}
            {analysis.questions.length > 0 && exam.mode === 'online' && analysis.summary.mcq === 0 && analysis.summary.short === 0 && (
              <div className="mt-3 text-xs text-stone-600">Tip: an all-long-answer paper with derivations may work better as a <b>paper-based</b> exam.</div>
            )}
            <div className="mt-4 max-h-[28rem] divide-y divide-line overflow-auto rounded-xl border border-line">
              {analysis.questions.map((q, i) => (
                <div key={i} className="p-3 text-sm">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs text-stone-400">Q{q.number}</span>
                    <QTypeBadge type={q.type} />
                    <span className="text-xs text-stone-500">{q.marks} marks{!q.marks_detected && ' (default)'}</span>
                    <span className={`ml-auto text-xs font-semibold ${q.detect_meta.confidence >= 0.8 ? 'text-emerald-700' : q.detect_meta.confidence >= 0.6 ? 'text-amber-700' : 'text-rose-700'}`}>{Math.round(q.detect_meta.confidence * 100)}% sure</span>
                  </div>
                  <div className="mt-1 line-clamp-2 text-stone-800">{q.text}</div>
                  {q.options.length > 0 && <div className="mt-1 text-xs text-stone-500">{q.options.map((o, k) => `${String.fromCharCode(97 + k)}) ${o}`).join('   ')}</div>}
                  <div className="mt-1 text-[11px] italic text-stone-500">Why: {q.detect_meta.reasons.join('; ')}</div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
      <div className="card overflow-hidden">
        {exam.has_pdf ? (
          <iframe key={v} title="Question paper" src={apiUrl(`/files/exams/${exam.id}/paper.pdf#view=FitH`)} className="h-[75vh] w-full" />
        ) : (
          <div className="grid h-full min-h-80 place-items-center p-8 text-center text-sm text-stone-500">The PDF preview appears here.</div>
        )}
      </div>
    </div>
  );
}

export default function ExamEditor() {
  const { id } = useParams();
  const isNew = !id;
  const nav = useNavigate();
  const toast = useToast();
  const confirm = useConfirm();
  const [params] = useSearchParams();
  const [tab, setTab] = useState(params.get('tab') || 'details');
  const [form, setForm] = useState({ ...DEFAULTS, course_id: Number(params.get('course')) || null });
  const [settings, setSettings] = useState(null);
  const [questions, setQuestions] = useState([]);
  const [dirtyQ, setDirtyQ] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirmPublish, setConfirmPublish] = useState(false);
  const [dup, setDup] = useState(null); // { course_id, title, is_practice }

  // /exams/new -> /exams/:id reuses this component instance; honour ?tab= on id change
  useEffect(() => { setTab(params.get('tab') || 'details'); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  const { data, error, loading, reload, setData } = useLoad(async () => {
    const courses = (await api.get('/courses')).courses;
    if (isNew) return { courses };
    const d = await api.get(`/exams/${id}`);
    return { courses, ...d };
  }, [id]);

  useEffect(() => {
    if (!data) return;
    if (isNew) {
      if (!form.course_id && data.courses.length === 1) setForm((f) => ({ ...f, course_id: data.courses[0].id }));
      return;
    }
    const e = data.exam;
    setForm({ title: e.title, instructions: e.instructions, mode: e.mode, detection_mode: e.detection_mode, duration_min: e.duration_min, upload_grace_min: e.upload_grace_min, start_at: e.start_at, end_at: e.end_at, is_practice: e.is_practice });
    setSettings(e.settings);
    setQuestions(withKeys(data.questions));
    setDirtyQ(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  const exam = data?.exam;
  const locked = (data?.attempt_count || 0) > 0;

  const tabs = useMemo(() => [
    { value: 'details', label: 'Details', icon: Settings2 },
    { value: 'paper', label: 'Question paper', icon: FileText },
    { value: 'questions', label: 'Questions', icon: ListChecks, count: questions.length },
    { value: 'proctoring', label: 'Proctoring', icon: ShieldCheck },
  ], [questions.length]);

  if (loading && !data) return <PageLoader />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;

  if (isNew && data.courses.length === 0) {
    return (
      <>
        <PageHeader back={{ to: '/teacher/exams', label: 'Exams' }} title="New exam" />
        <div className="card p-8 text-center"><p className="text-stone-600">You need a course before creating an exam.</p><Link to="/teacher/courses" className="btn-primary mt-4">Create a course</Link></div>
      </>
    );
  }

  const create = async (e) => {
    e.preventDefault();
    if (!form.course_id) return toast.error('Choose a course');
    setBusy(true);
    try {
      const d = await api.post('/exams', { ...form, settings: form.mode === 'paper' ? { detectGaze: false, detectNoFace: false } : {} });
      toast.success('Exam created — now add the question paper');
      nav(`/teacher/exams/${d.exam.id}?tab=paper`, { replace: true });
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  };

  const saveDetails = async () => {
    setBusy(true);
    try {
      const d = await api.put(`/exams/${id}`, { ...form, settings });
      setData((x) => ({ ...x, exam: d.exam }));
      toast.success('Saved');
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  };

  const saveQuestions = async (qs = questions) => {
    setBusy(true);
    try {
      const payload = qs.map((q) => ({
        id: q.id, type: q.type, text: q.text, marks: Number(q.marks) || 0,
        options: q.type === 'mcq' ? q.options.map((o) => o.trim()).filter(Boolean) : [],
        correct_option: q.type === 'mcq' ? q.correct_option : null,
        detect_meta: q.detect_meta || undefined,
        rubric: q.rubric || undefined,
      }));
      const d = await api.put(`/exams/${id}/questions`, { questions: payload });
      setQuestions(withKeys(d.questions));
      setDirtyQ(false);
      toast.success('Questions saved');
      return true;
    } catch (err) {
      toast.error(err.message);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const applyDetected = async (detected) => {
    if (questions.length && !(await confirm({ title: 'Replace questions?', body: `Your ${questions.length} existing question(s) will be replaced with the ${detected.length} detected ones.`, confirmLabel: 'Replace' }))) return;
    const qs = withKeys(detected.map((q) => ({ type: q.type, text: q.text, options: q.options, correct_option: q.correct_option, marks: q.marks, detect_meta: q.detect_meta })));
    setQuestions(qs);
    const ok = await saveQuestions(qs);
    if (ok) setTab('questions');
  };

  const lifecycle = async (action, msg) => {
    setBusy(true);
    try {
      if (dirtyQ) await saveQuestions();
      const d = await api.post(`/exams/${id}/${action}`);
      setData((x) => ({ ...x, exam: d.exam }));
      toast.success(msg);
      d.warnings?.forEach((w) => toast.warn(w));
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
      setConfirmPublish(false);
    }
  };

  const duplicate = async () => {
    setBusy(true);
    try {
      if (dirtyQ) await saveQuestions();
      const d = await api.post(`/exams/${id}/duplicate`, dup);
      toast.success(`Copied to ${data.courses.find((c) => c.id === dup.course_id)?.title || 'course'} as a draft`);
      setDup(null);
      nav(`/teacher/exams/${d.exam.id}`);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  };

  const del = async () => {
    if (!(await confirm({ title: 'Delete this exam?', body: 'All attempts, flags and appeals for it will be permanently deleted.', confirmLabel: 'Delete exam', danger: true }))) return;
    await api.del(`/exams/${id}`);
    toast.success('Exam deleted');
    nav('/teacher/exams');
  };

  if (isNew) {
    return (
      <>
        <PageHeader back={{ to: '/teacher/exams', label: 'Exams' }} eyebrow="New exam" title="Set up an exam" subtitle="You'll upload the question paper and tune proctoring next." />
        <form onSubmit={create} className="card max-w-3xl p-6">
          <DetailsForm form={form} setForm={setForm} courses={data.courses} isNew />
          <div className="mt-6 flex justify-end"><button className="btn-primary" disabled={busy}>{busy ? <Spinner className="size-4 text-white" /> : 'Create exam →'}</button></div>
        </form>
      </>
    );
  }

  if (!exam) return <PageLoader />;

  return (
    <>
      <PageHeader
        back={{ to: '/teacher/exams', label: 'Exams' }}
        eyebrow={`${exam.course_title} · ${exam.mode === 'paper' ? 'Paper-based' : 'Online'}`}
        title={exam.title}
        actions={<>
          {exam.is_practice && <span className="chip bg-sky-50 text-sky-800" title="Practice exams don’t count and show results immediately"><GraduationCap className="size-3" /> Practice</span>}
          <ExamStatusBadge status={exam.status} />
          <MenuButton items={[
            { label: 'Duplicate…', hint: 'Copy to this or another course', icon: Copy, disabled: busy, onClick: () => setDup({ course_id: exam.course_id, title: `${exam.title} (copy)`, is_practice: !!exam.is_practice }) },
            exam.status === 'published' && !locked && { label: 'Move back to draft', icon: RefreshCw, disabled: busy, onClick: () => lifecycle('unpublish', 'Moved back to draft') },
            exam.status === 'published' && { label: 'Close exam', hint: 'No new attempts can start', icon: Lock, disabled: busy, onClick: () => lifecycle('close', 'Exam closed') },
            exam.status === 'closed' && { label: 'Reopen exam', icon: Unlock, disabled: busy, onClick: () => lifecycle('reopen', 'Exam reopened') },
            { label: 'Delete exam', icon: Trash2, danger: true, onClick: del },
          ]} />
          {exam.status === 'draft' && <button className="btn-brand" disabled={busy} onClick={() => setConfirmPublish(true)}><Send className="size-4" /> Publish</button>}
        </>}
      />
      <ExamNav exam={exam} />
      <Tabs tabs={tabs} value={tab} onChange={setTab} />

      {tab === 'details' && (
        <div className="card max-w-3xl p-6">
          <DetailsForm form={form} setForm={setForm} courses={data.courses} locked={locked} />
          <div className="mt-6 flex justify-end"><button className="btn-primary" onClick={saveDetails} disabled={busy}><Save className="size-4" /> Save details</button></div>
        </div>
      )}

      {tab === 'paper' && (
        <PaperTab exam={{ ...exam, detection_mode: form.detection_mode }} hasQuestions={questions.length > 0}
          onExam={(e) => setData((x) => ({ ...x, exam: { ...x.exam, ...e } }))} onApply={applyDetected} />
      )}

      {tab === 'questions' && (
        <div className="max-w-4xl">
          {exam.mode === 'paper' && (
            <div className="mb-4 rounded-xl bg-paper-2 p-4 text-sm text-stone-700">
              For paper exams, questions are optional. If you add them, you can award marks per question when grading scans; otherwise you enter a single total.
            </div>
          )}
          <QuestionEditor questions={questions} locked={locked} source={`${exam.course_title} · ${exam.title}`} onChange={(qs) => { setQuestions(qs); setDirtyQ(true); }} />
          <div className="sticky bottom-4 mt-6 flex justify-end">
            <button className="btn-primary shadow-lg" disabled={busy || !dirtyQ} onClick={() => saveQuestions()}><Save className="size-4" /> {dirtyQ ? 'Save questions' : 'Saved'}</button>
          </div>
        </div>
      )}

      {tab === 'proctoring' && settings && (
        <>
          <ProctoringForm settings={settings} setSettings={setSettings} mode={form.mode} />
          <div className="mt-6 flex justify-end"><button className="btn-primary" onClick={saveDetails} disabled={busy}><Save className="size-4" /> Save proctoring settings</button></div>
        </>
      )}

      <Modal open={!!dup} onClose={() => setDup(null)} title="Duplicate exam"
        footer={<><button className="btn-ghost" onClick={() => setDup(null)}>Cancel</button><button className="btn-primary" disabled={busy || !dup?.title?.trim()} onClick={duplicate}><Copy className="size-4" /> Create copy</button></>}>
        {dup && (
          <div className="space-y-4">
            <p className="text-sm text-stone-600">Copies the questions, rubrics, question paper and proctoring settings into a new <b>draft</b>. Dates, attempts and results are not copied — use it for another section or next semester.</p>
            <Field label="Copy into course">
              <select className="input" value={dup.course_id} onChange={(e) => setDup((d) => ({ ...d, course_id: Number(e.target.value) }))}>
                {data.courses.map((c) => <option key={c.id} value={c.id}>{c.title}{c.code ? ` (${c.code})` : ''}{c.id === exam.course_id ? ' — this course' : ''}</option>)}
              </select>
            </Field>
            <Field label="Title"><input className="input" value={dup.title} onChange={(e) => setDup((d) => ({ ...d, title: e.target.value }))} /></Field>
            <Toggle label="Make it a practice exam" checked={dup.is_practice} onChange={(v) => setDup((d) => ({ ...d, is_practice: v }))} />
          </div>
        )}
      </Modal>

      <Modal open={confirmPublish} onClose={() => setConfirmPublish(false)} title="Publish exam?"
        footer={<><button className="btn-ghost" onClick={() => setConfirmPublish(false)}>Cancel</button><button className="btn-brand" disabled={busy} onClick={() => lifecycle('publish', 'Published — students have been notified')}>Publish & notify students</button></>}>
        <ul className="space-y-2 text-sm text-stone-700">
          <li>• <b>{questions.length}</b> questions, <b>{questions.reduce((s, q) => s + Number(q.marks || 0), 0)}</b> marks{exam.has_pdf ? ', question paper attached' : ''}.</li>
          <li>• {exam.mode === 'paper' ? 'Paper-based: students write on sheets, keep posture in frame, then upload scans.' : 'Online: students answer on the website.'}</li>
          <li>• Duration {form.duration_min} min{form.start_at ? `, opens ${new Date(form.start_at).toLocaleString()}` : ', opens immediately'}.</li>
          {questions.some((q) => q.type === 'mcq' && q.correct_option == null) && <li className="text-amber-700">• Some MCQs have no answer key and will need manual marking.</li>}
        </ul>
      </Modal>
    </>
  );
}
