import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  ChevronLeft, ChevronRight, CheckCircle2, XCircle, EyeOff, Eye, Keyboard, Megaphone, ListChecks, Plus, Trash2, Loader2, FileText,
} from 'lucide-react';
import { api, apiUrl } from '../../lib/api.js';
import { useLoad } from '../../lib/hooks.js';
import { PageHeader, PageLoader, ErrorBox, Empty, QTypeBadge, StatusBadge, Modal, Field, useToast, useConfirm } from '@veritas/ui';
import RichText from '../../components/RichText.jsx';
import ExamNav from '../../components/ExamNav.jsx';

const store = {
  get: (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* ignore */ } },
};
const keyOf = (aid, qid) => `${aid}:${qid}`;

function RubricEditor({ open, onClose, question, examId, onSaved }) {
  const toast = useToast();
  const [criteria, setCriteria] = useState([]);
  const [comments, setComments] = useState([]);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!open) return;
    setCriteria(question?.rubric?.criteria?.length ? question.rubric.criteria : [{ label: '', points: 1 }]);
    setComments(question?.rubric?.comments?.length ? question.rubric.comments : ['']);
  }, [open, question]);
  const save = async () => {
    setBusy(true);
    try {
      const body = {
        criteria: criteria.filter((c) => c.label.trim()).map((c) => ({ label: c.label.trim(), points: Number(c.points) || 0 })),
        comments: comments.map((c) => c.trim()).filter(Boolean),
      };
      const d = await api.put(`/exams/${examId}/questions/${question.id}/rubric`, body);
      onSaved(d.rubric);
      toast.success('Rubric saved');
    } catch (e) {
      toast.error(e.message);
    } finally {
      setBusy(false);
    }
  };
  const sum = criteria.reduce((s, c) => s + (Number(c.points) > 0 ? Number(c.points) : 0), 0);
  return (
    <Modal open={open} onClose={onClose} title={`Rubric — Q${question?.position}`} wide
      footer={<><button className="btn-ghost" onClick={onClose}>Cancel</button><button className="btn-primary" disabled={busy} onClick={save}>Save rubric</button></>}>
      <div className="grid gap-6 md:grid-cols-2">
        <div>
          <div className="label">Criteria (tick to award)</div>
          <div className="space-y-2">
            {criteria.map((c, i) => (
              <div key={i} className="flex gap-2">
                <span className="w-6 pt-2 text-xs font-mono text-stone-400">{i + 1}</span>
                <input className="input py-2" placeholder="e.g. Correct kernel" value={c.label} onChange={(e) => setCriteria((xs) => xs.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} />
                <input type="number" step={0.5} className="input w-20 py-2" value={c.points} onChange={(e) => setCriteria((xs) => xs.map((x, j) => (j === i ? { ...x, points: e.target.value } : x)))} />
                <button type="button" className="text-stone-300 hover:text-rose-600" onClick={() => setCriteria((xs) => xs.filter((_, j) => j !== i))}><Trash2 className="size-4" /></button>
              </div>
            ))}
          </div>
          <button type="button" className="mt-2 text-xs font-semibold text-brand-700" onClick={() => setCriteria((xs) => [...xs, { label: '', points: 1 }])}><Plus className="inline size-3" /> Add criterion</button>
          <div className={`mt-2 text-xs ${sum > Number(question?.marks) ? 'text-amber-700' : 'text-stone-500'}`}>Positive points add up to {sum} of {question?.marks} marks. Use negative points for deductions.</div>
        </div>
        <div>
          <div className="label">Common comments</div>
          <div className="space-y-2">
            {comments.map((c, i) => (
              <div key={i} className="flex gap-2">
                <span className="w-6 pt-2 text-xs font-mono text-stone-400">{i + 1}</span>
                <input className="input py-2" placeholder="e.g. Missing units" value={c} onChange={(e) => setComments((xs) => xs.map((x, j) => (j === i ? e.target.value : x)))} />
                <button type="button" className="text-stone-300 hover:text-rose-600" onClick={() => setComments((xs) => xs.filter((_, j) => j !== i))}><Trash2 className="size-4" /></button>
              </div>
            ))}
          </div>
          <button type="button" className="mt-2 text-xs font-semibold text-brand-700" onClick={() => setComments((xs) => [...xs, ''])}><Plus className="inline size-3" /> Add comment</button>
        </div>
      </div>
    </Modal>
  );
}

function Scans({ attemptId, scans }) {
  const [page, setPage] = useState(0);
  useEffect(() => setPage(0), [attemptId]);
  if (!scans.length) return <div className="rounded-xl bg-amber-50 p-4 text-sm text-amber-900">No answer sheets were uploaded.</div>;
  const s = scans[Math.min(page, scans.length - 1)];
  const url = apiUrl(`/attempts/${attemptId}/scans/${s.id}/file`);
  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center gap-1.5">
        {scans.map((x, i) => (
          <button key={x.id} type="button" onClick={() => setPage(i)} className={`rounded-md px-2 py-1 text-xs font-semibold ${i === page ? 'bg-ink-900 text-white' : 'bg-paper-2 text-stone-600'}`}>Page {i + 1}</button>
        ))}
        <a href={url} target="_blank" rel="noreferrer" className="ml-auto text-xs font-semibold text-brand-700">Open ↗</a>
      </div>
      {s.mime === 'application/pdf'
        ? <iframe title="Answer sheet" src={url} className="h-[70vh] w-full rounded-xl ring-1 ring-line" />
        : <img src={url} alt={`Answer sheet page ${page + 1}`} className="w-full rounded-xl ring-1 ring-line" />}
    </div>
  );
}

export default function GradeByQuestion() {
  const { id } = useParams();
  const toast = useToast();
  const confirm = useConfirm();
  const { data, error, loading, reload, setData } = useLoad(() => api.get(`/exams/${id}/grading`), [id]);
  const [qIdx, setQIdx] = useState(0);
  const [sIdx, setSIdx] = useState(0);
  const [blind, setBlind] = useState(() => store.get('veritas:grade:blind', false));
  const [onlyUngraded, setOnlyUngraded] = useState(false);
  const [drafts, setDrafts] = useState({}); // key -> {score, feedback, checked:Set}
  const [saved, setSaved] = useState({}); // key -> {score, feedback}
  const [saving, setSaving] = useState(false);
  const [rubricOpen, setRubricOpen] = useState(false);
  const [showKeys, setShowKeys] = useState(false);
  const scoreRef = useRef(null);

  useEffect(() => {
    if (!data) return;
    const base = {};
    for (const a of data.answers) base[keyOf(a.attempt_id, a.question_id)] = { score: a.score, feedback: a.feedback || '' };
    setSaved(base);
    setDrafts({});
  }, [data?.answers]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => store.set('veritas:grade:blind', blind), [blind]);

  const questions = data?.questions || [];
  const q = questions[qIdx];
  const gradeable = useMemo(() => (data?.attempts || []).filter((a) => !a.active), [data]);
  const isGraded = useCallback((aid, qid) => {
    const d = drafts[keyOf(aid, qid)];
    const v = d ? d.score : saved[keyOf(aid, qid)]?.score;
    return v !== null && v !== undefined && v !== '';
  }, [drafts, saved]);
  const list = useMemo(() => (q && onlyUngraded ? gradeable.filter((a) => !isGraded(a.id, q.id)) : gradeable), [gradeable, onlyUngraded, q, isGraded]);
  const att = list[Math.min(sIdx, Math.max(0, list.length - 1))];
  const k = att && q ? keyOf(att.id, q.id) : null;
  const cur = k ? (drafts[k] || { score: saved[k]?.score ?? '', feedback: saved[k]?.feedback ?? '', checked: new Set() }) : null;
  const answer = att && q ? data.answers.find((a) => a.attempt_id === att.id && a.question_id === q.id) : null;
  const scans = att ? (data.scans || []).filter((s) => s.attempt_id === att.id) : [];
  const progress = q ? gradeable.filter((a) => isGraded(a.id, q.id)).length : 0;

  const setCur = (patch) => k && setDrafts((d) => ({ ...d, [k]: { ...cur, ...patch } }));

  /** Persist the current draft if it changed. Returns false on validation/network error. */
  const persist = useCallback(async () => {
    if (!k || !drafts[k]) return true;
    const d = drafts[k];
    const s = saved[k] || {};
    const score = d.score === '' || d.score == null ? null : Number(d.score);
    if (score === (s.score ?? null) && (d.feedback || '') === (s.feedback || '')) return true;
    if (score != null && (Number.isNaN(score) || score < 0 || score > Number(q.marks))) {
      toast.error(`Score must be between 0 and ${q.marks}`);
      return false;
    }
    setSaving(true);
    try {
      const r = await api.put(`/exams/${id}/grading`, { attempt_id: att.id, question_id: q.id, score, feedback: d.feedback || '' });
      setSaved((x) => ({ ...x, [k]: { score, feedback: d.feedback || '' } }));
      setData((x) => ({ ...x, attempts: x.attempts.map((a) => (a.id === att.id ? { ...a, total_score: r.attempt.total_score, graded: r.attempt.graded } : a)) }));
      return true;
    } catch (e) {
      toast.error(e.message);
      return false;
    } finally {
      setSaving(false);
    }
  }, [k, drafts, saved, q, att, id, toast, setData]);

  const go = useCallback(async (delta) => {
    if (!(await persist())) return;
    setSIdx((i) => {
      // with "only ungraded" the just-graded student drops out of the list, so stay on the same index
      const n = onlyUngraded && delta > 0 ? i : i + delta;
      return Math.max(0, Math.min(n, list.length - 1));
    });
    requestAnimationFrame(() => scoreRef.current?.focus());
  }, [persist, onlyUngraded, list.length]);

  const goQuestion = useCallback(async (delta) => {
    if (!(await persist())) return;
    setQIdx((i) => Math.max(0, Math.min(i + delta, questions.length - 1)));
    setSIdx(0);
  }, [persist, questions.length]);

  const toggleCriterion = useCallback((i) => {
    const c = q?.rubric?.criteria?.[i];
    if (!c || !cur) return;
    const checked = new Set(cur.checked || []);
    if (checked.has(i)) checked.delete(i); else checked.add(i);
    const total = [...checked].reduce((s, j) => s + Number(q.rubric.criteria[j].points || 0), 0);
    setCur({ checked, score: Math.max(0, Math.min(Number(q.marks), Math.round(total * 100) / 100)) });
  }, [q, cur]); // eslint-disable-line react-hooks/exhaustive-deps

  const addComment = useCallback((i) => {
    const c = q?.rubric?.comments?.[i];
    if (!c || !cur) return;
    setCur({ feedback: cur.feedback ? `${cur.feedback.trim()} ${c}` : c });
  }, [q, cur]); // eslint-disable-line react-hooks/exhaustive-deps

  // keyboard
  useEffect(() => {
    const h = (e) => {
      const tag = e.target?.tagName;
      const typing = tag === 'TEXTAREA' || (tag === 'INPUT' && e.target.type !== 'number' && e.target.type !== 'checkbox');
      if (e.altKey && /^Digit[1-9]$/.test(e.code)) {
        e.preventDefault();
        const n = Number(e.code.slice(5)) - 1;
        if (e.shiftKey) addComment(n); else toggleCriterion(n);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); go(1); return; }
      if (typing) return;
      if (e.key === 'Enter' && tag === 'INPUT') { e.preventDefault(); go(1); return; }
      if (tag === 'INPUT' && e.key.startsWith('Arrow')) return; // caret / step the number in the score box
      if (e.key === 'j' || e.key === 'ArrowRight' || e.key === 'ArrowDown') { e.preventDefault(); go(1); }
      if (e.key === 'k' || e.key === 'ArrowLeft' || e.key === 'ArrowUp') { e.preventDefault(); go(-1); }
      if (e.key === ']') { e.preventDefault(); goQuestion(1); }
      if (e.key === '[') { e.preventDefault(); goQuestion(-1); }
      if (e.key === '?') setShowKeys((v) => !v);
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [go, goQuestion, toggleCriterion, addComment]);

  if (loading && !data) return <PageLoader />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  const { exam } = data;

  if (!questions.length) {
    return (
      <>
        <PageHeader back={{ to: '/teacher/exams', label: 'Exams' }} eyebrow={exam.course_title} title={exam.title} />
        <ExamNav exam={exam} />
        <Empty icon={ListChecks} title="This exam has no question list" body="Add questions to grade question-by-question, or enter a single total per student from Results." />
      </>
    );
  }

  const label = (a, i) => (blind ? `Student ${gradeable.indexOf(a) + 1}` : `${a.student_name}${a.reg_no ? ` · ${a.reg_no}` : ''}`) || `#${i + 1}`;
  const release = async () => {
    if (!(await persist())) return;
    const ungraded = gradeable.filter((a) => !a.graded).length;
    if (!(await confirm({
      title: 'Release results?',
      body: `${ungraded ? `${ungraded} student(s) are not fully graded yet. ` : ''}Students will see their marks and feedback. All student photos and evidence snapshots for this exam will be permanently deleted.`,
      confirmLabel: 'Release & delete photos',
    }))) return;
    try {
      await api.post(`/exams/${id}/publish-results`, { publish: true });
      setData((x) => ({ ...x, exam: { ...x.exam, results_published: true } }));
      toast.success('Results released — students can see marks and feedback');
    } catch (e) {
      toast.error(e.message);
    }
  };

  return (
    <>
      <PageHeader back={{ to: '/teacher/exams', label: 'Exams' }} eyebrow={exam.course_title} title={exam.title}
        actions={<>
          <button className="btn-ghost" onClick={() => setBlind((b) => !b)} title="Hide student names while marking">{blind ? <><Eye className="size-4" /> Show names</> : <><EyeOff className="size-4" /> Hide names</>}</button>
          <button className="btn-ghost" onClick={() => setShowKeys((v) => !v)}><Keyboard className="size-4" /> Shortcuts</button>
          {exam.results_published
            ? <span className="chip bg-emerald-50 text-emerald-700">Results released</span>
            : <button className="btn-brand" onClick={release}><Megaphone className="size-4" /> Release results</button>}
        </>} />
      <ExamNav exam={exam} />

      {/* question strip */}
      <div className="mb-4 flex gap-2 overflow-x-auto pb-1">
        {questions.map((qq, i) => {
          const done = gradeable.filter((a) => isGraded(a.id, qq.id)).length;
          const full = gradeable.length > 0 && done === gradeable.length;
          return (
            <button key={qq.id} onClick={() => { persist().then((ok) => ok && (setQIdx(i), setSIdx(0))); }}
              className={`shrink-0 rounded-xl border px-3 py-2 text-left text-xs transition ${i === qIdx ? 'border-ink-900 bg-ink-900 text-white' : 'border-line bg-white hover:bg-paper'}`}>
              <div className="font-bold">Q{i + 1} <span className={`font-normal ${i === qIdx ? 'text-stone-300' : 'text-stone-500'}`}>· {qq.marks}m</span></div>
              <div className={full ? (i === qIdx ? 'text-brand-300' : 'text-emerald-700') : i === qIdx ? 'text-stone-300' : 'text-stone-500'}>{done}/{gradeable.length} graded</div>
            </button>
          );
        })}
      </div>

      {showKeys && (
        <div className="card mb-4 grid gap-x-8 gap-y-1 p-4 text-xs text-stone-700 sm:grid-cols-2 lg:grid-cols-3">
          <div><kbd className="kbd">Enter</kbd> save & next student</div>
          <div><kbd className="kbd">J</kbd>/<kbd className="kbd">→</kbd> next · <kbd className="kbd">K</kbd>/<kbd className="kbd">←</kbd> previous</div>
          <div><kbd className="kbd">]</kbd> next question · <kbd className="kbd">[</kbd> previous</div>
          <div><kbd className="kbd">Alt</kbd>+<kbd className="kbd">1–9</kbd> tick rubric criterion</div>
          <div><kbd className="kbd">Alt</kbd>+<kbd className="kbd">Shift</kbd>+<kbd className="kbd">1–9</kbd> add common comment</div>
          <div><kbd className="kbd">Ctrl</kbd>+<kbd className="kbd">Enter</kbd> save & next (from feedback box)</div>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <details className="card p-5" open>
            <summary className="flex cursor-pointer items-center gap-2 font-bold">Q{qIdx + 1} <QTypeBadge type={q.type} /><span className="text-sm font-normal text-stone-500">{q.marks} marks</span></summary>
            <RichText text={q.text} className="mt-3 text-sm text-stone-800" />
          </details>

          {gradeable.length === 0 ? <Empty title="No submitted attempts yet" body="Students still writing are not shown." /> : !att ? (
            <div className="card p-8 text-center"><CheckCircle2 className="mx-auto size-8 text-emerald-600" /><div className="mt-2 font-bold">Every answer to Q{qIdx + 1} is graded</div>
              {qIdx < questions.length - 1 && <button className="btn-primary mt-4" onClick={() => goQuestion(1)}>Next question <ChevronRight className="size-4" /></button>}</div>
          ) : (
            <div className="card p-5">
              <div className="mb-3 flex flex-wrap items-center gap-2">
                <span className="font-semibold">{label(att, sIdx)}</span>
                <StatusBadge status={att.status} />
                <span className="ml-auto text-xs text-stone-500">{Math.min(sIdx, list.length - 1) + 1} of {list.length}{onlyUngraded ? ' ungraded' : ''}</span>
              </div>
              {exam.mode === 'paper' ? <Scans attemptId={att.id} scans={scans} /> : q.type === 'mcq' ? (
                <div className="space-y-1.5">
                  {q.options.map((o, i) => {
                    const chosen = answer?.selected_option === i;
                    const correct = q.correct_option === i;
                    return (
                      <div key={i} className={`flex items-center gap-2 rounded-lg px-3 py-1.5 text-sm ${correct ? 'bg-emerald-50 text-emerald-900' : chosen ? 'bg-rose-50 text-rose-900' : ''}`}>
                        {chosen ? (correct ? <CheckCircle2 className="size-4 text-emerald-600" /> : <XCircle className="size-4 text-rose-600" />) : <span className="size-4" />}
                        <span className="font-mono text-xs text-stone-400">{String.fromCharCode(97 + i)})</span> <RichText inline text={o} />
                      </div>
                    );
                  })}
                  {answer?.selected_option == null && <div className="text-xs italic text-stone-500">Not answered</div>}
                </div>
              ) : (
                <div className="min-h-32 whitespace-pre-wrap rounded-xl bg-paper p-4 text-[15px] leading-relaxed">{answer?.response?.trim() ? answer.response : <span className="italic text-stone-400">Not answered</span>}</div>
              )}
            </div>
          )}

          {/* student strip */}
          {gradeable.length > 0 && (
            <div className="card p-4">
              <div className="mb-2 flex items-center justify-between text-xs">
                <span className="font-bold uppercase tracking-wider text-stone-500">Students</span>
                <label className="flex items-center gap-1.5 text-stone-600"><input type="checkbox" checked={onlyUngraded} onChange={(e) => { setOnlyUngraded(e.target.checked); setSIdx(0); }} /> Only ungraded</label>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {list.map((a, i) => (
                  <button key={a.id} title={blind ? undefined : a.student_name} onClick={() => persist().then((ok) => ok && setSIdx(i))}
                    className={`grid h-7 min-w-7 place-items-center rounded-md px-1.5 text-[11px] font-bold ${a === att ? 'ring-2 ring-ink-900' : ''} ${isGraded(a.id, q.id) ? 'bg-emerald-100 text-emerald-800' : 'bg-paper-2 text-stone-500'}`}>
                    {blind ? gradeable.indexOf(a) + 1 : (a.reg_no?.split('-').pop() || a.student_name.split(' ')[0])}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* marking panel */}
        <aside>
          {att && cur && (
            <div className="card sticky top-20 space-y-4 p-5">
              <div className="flex items-end gap-2">
                <Field label="Score" className="flex-1">
                  <input ref={scoreRef} autoFocus type="number" min={0} max={q.marks} step={0.5} inputMode="decimal" className="input text-2xl font-bold"
                    value={cur.score ?? ''} onChange={(e) => setCur({ score: e.target.value })} />
                </Field>
                <span className="pb-3 text-lg text-stone-500">/ {q.marks}</span>
              </div>
              <div className="flex gap-1.5">
                {[0, Number(q.marks) / 2, Number(q.marks)].map((v) => (
                  <button key={v} type="button" className="btn-outline btn-sm flex-1" onClick={() => setCur({ score: v })}>{v}</button>
                ))}
              </div>

              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <span className="label mb-0">Rubric</span>
                  <button type="button" className="text-xs font-semibold text-brand-700" onClick={() => setRubricOpen(true)}>{q.rubric?.criteria?.length ? 'Edit' : 'Create'}</button>
                </div>
                {q.rubric?.criteria?.length ? (
                  <div className="space-y-1">
                    {q.rubric.criteria.map((c, i) => (
                      <label key={i} className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1 text-sm hover:bg-paper">
                        <input type="checkbox" checked={cur.checked?.has(i) || false} onChange={() => toggleCriterion(i)} />
                        <span className="flex-1">{c.label}</span>
                        <span className={`font-mono text-xs ${c.points < 0 ? 'text-rose-600' : 'text-stone-500'}`}>{c.points > 0 ? '+' : ''}{c.points}</span>
                        {i < 9 && <kbd className="kbd">⌥{i + 1}</kbd>}
                      </label>
                    ))}
                  </div>
                ) : <div className="text-xs text-stone-500">No rubric yet — create one to mark consistently with one click per criterion.</div>}
              </div>

              {q.rubric?.comments?.length > 0 && (
                <div>
                  <div className="label">Common comments</div>
                  <div className="flex flex-wrap gap-1.5">
                    {q.rubric.comments.map((c, i) => (
                      <button key={i} type="button" onClick={() => addComment(i)} className="rounded-full bg-paper-2 px-2.5 py-1 text-left text-xs text-stone-700 hover:bg-brand-50" title={i < 9 ? `Alt+Shift+${i + 1}` : undefined}>{c}</button>
                    ))}
                  </div>
                </div>
              )}

              <Field label="Feedback (shown to the student)">
                <textarea className="input min-h-24 text-sm" value={cur.feedback || ''} onChange={(e) => setCur({ feedback: e.target.value })} placeholder="Optional" />
              </Field>

              <div className="flex gap-2">
                <button className="btn-outline" onClick={() => go(-1)} disabled={sIdx === 0}><ChevronLeft className="size-4" /></button>
                <button className="btn-primary flex-1" onClick={() => go(1)} disabled={saving}>{saving ? <Loader2 className="size-4 animate-spin" /> : null} Save & next</button>
              </div>
              <div className="flex items-center justify-between border-t border-line pt-3 text-xs text-stone-500">
                <span>Q{qIdx + 1}: {progress}/{gradeable.length} graded</span>
                {!blind && <Link to={`/teacher/attempts/${att.id}`} className="flex items-center gap-1 font-semibold text-brand-700"><FileText className="size-3" /> Whole script</Link>}
              </div>
              {att.total_score != null && <div className="text-xs text-stone-500">Running total for this student: <b>{att.total_score}</b>{att.graded ? ' (complete)' : ''}</div>}
            </div>
          )}
        </aside>
      </div>
      <RubricEditor open={rubricOpen} onClose={() => setRubricOpen(false)} question={q} examId={id}
        onSaved={(rubric) => { setData((x) => ({ ...x, questions: x.questions.map((qq) => (qq.id === q.id ? { ...qq, rubric } : qq)) })); setRubricOpen(false); }} />
    </>
  );
}
