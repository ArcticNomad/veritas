import { useEffect, useRef, useState } from 'react';
import {
  ArrowDown, ArrowUp, Plus, Trash2, CircleDot, Circle, Info, Image as ImageIcon, Sigma, Code2, Eye, EyeOff, Library, BookmarkPlus, Search, Loader2,
} from 'lucide-react';
import { QTYPE, Modal, QTypeBadge, useToast } from '@veritas/ui';
import { api } from '../lib/api.js';
import RichText from './RichText.jsx';

const blank = (type) => ({
  _key: Math.random().toString(36).slice(2),
  type,
  text: '',
  options: type === 'mcq' ? ['', '', '', ''] : [],
  correct_option: null,
  marks: type === 'mcq' ? 1 : type === 'short' ? 3 : 8,
});

export const withKeys = (qs) => qs.map((q) => ({ ...q, _key: q._key || `q${q.id || Math.random().toString(36).slice(2)}` }));

/** Upload an image and resolve to the markdown snippet that embeds it. */
async function uploadImage(file) {
  const fd = new FormData();
  fd.append('image', file);
  const d = await api.upload('/exams/images', fd);
  return `![${file.name.replace(/\.[^.]+$/, '').replace(/[[\]]/g, '')}](${d.ref})`;
}

function TextTools({ onInsert, preview, onPreview }) {
  const toast = useToast();
  const fileRef = useRef(null);
  const [busy, setBusy] = useState(false);
  const pick = async (file) => {
    if (!file) return;
    setBusy(true);
    try { onInsert(`\n${await uploadImage(file)}\n`); } catch (e) { toast.error(e.message); } finally { setBusy(false); fileRef.current.value = ''; }
  };
  const btn = 'flex items-center gap-1 rounded-md px-2 py-1 text-xs font-semibold text-stone-600 hover:bg-paper';
  return (
    <div className="flex flex-wrap items-center gap-1 border-b border-line px-1.5 py-1">
      <button type="button" className={btn} onClick={() => fileRef.current.click()} disabled={busy} title="Upload a diagram or figure">
        {busy ? <Loader2 className="size-3.5 animate-spin" /> : <ImageIcon className="size-3.5" />} Image
      </button>
      <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="hidden" onChange={(e) => pick(e.target.files[0])} />
      <button type="button" className={btn} onClick={() => onInsert('$x^2$', 1, 4)} title="Inline maths: $...$ — display maths: $$...$$"><Sigma className="size-3.5" /> Equation</button>
      <button type="button" className={btn} onClick={() => onInsert('\n```\ncode here\n```\n', 5, 14)} title="Code block"><Code2 className="size-3.5" /> Code</button>
      <span className="ml-1 hidden text-[11px] text-stone-400 sm:inline">LaTeX: <code>$a^2$</code>, <code>$$\frac{'{'}a{'}'}{'{'}b{'}'}$$</code> · code: <code>`x`</code></span>
      <button type="button" className={`${btn} ml-auto`} onClick={onPreview}>{preview ? <><EyeOff className="size-3.5" /> Edit</> : <><Eye className="size-3.5" /> Preview</>}</button>
    </div>
  );
}

export function BankPicker({ open, onClose, onPick }) {
  const toast = useToast();
  const [q, setQ] = useState('');
  const [type, setType] = useState('');
  const [items, setItems] = useState(null);
  const [sel, setSel] = useState(new Set());
  const load = async (term = q, t = type) => {
    try { setItems((await api.get(`/bank?q=${encodeURIComponent(term)}&type=${t}`)).questions); } catch (e) { toast.error(e.message); }
  };
  useEffect(() => { if (open) load(); }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const toggle = (id) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const remove = async (id) => {
    await api.del(`/bank/${id}`);
    setItems((xs) => xs.filter((x) => x.id !== id));
  };
  return (
    <Modal open={open} onClose={() => { setSel(new Set()); onClose(); }} title="Question bank" wide
      footer={<><button className="btn-ghost" onClick={onClose}>Cancel</button><button className="btn-primary" disabled={!sel.size} onClick={() => { onPick(items.filter((x) => sel.has(x.id))); setSel(new Set()); }}>Add {sel.size || ''} question{sel.size === 1 ? '' : 's'}</button></>}>
      <div className="mb-3 flex gap-2">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-stone-400" />
          <input className="input pl-9" placeholder="Search text, tags or source exam…" value={q} onChange={(e) => { setQ(e.target.value); load(e.target.value, type); }} />
        </div>
        <select className="input w-36" value={type} onChange={(e) => { setType(e.target.value); load(q, e.target.value); }}>
          <option value="">All types</option>
          {Object.entries(QTYPE).map(([k, v]) => <option key={k} value={k}>{v.long}</option>)}
        </select>
      </div>
      {items === null ? <div className="p-6 text-center"><Loader2 className="mx-auto size-5 animate-spin" /></div> : items.length === 0 ? (
        <div className="p-6 text-center text-sm text-stone-500">Nothing here yet. Use <b>Save to bank</b> on any question to reuse it later.</div>
      ) : (
        <div className="max-h-[55vh] divide-y divide-line overflow-auto rounded-xl border border-line">
          {items.map((x) => (
            <label key={x.id} className={`flex cursor-pointer gap-3 p-3 ${sel.has(x.id) ? 'bg-brand-50' : 'hover:bg-paper'}`}>
              <input type="checkbox" className="mt-1" checked={sel.has(x.id)} onChange={() => toggle(x.id)} />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <QTypeBadge type={x.type} /><span className="text-stone-500">{x.marks} marks</span>
                  {x.source && <span className="truncate text-stone-400">from {x.source}</span>}
                  <button type="button" className="ml-auto text-stone-300 hover:text-rose-600" onClick={(e) => { e.preventDefault(); remove(x.id); }} aria-label="Delete from bank"><Trash2 className="size-3.5" /></button>
                </div>
                <RichText text={x.text} className="mt-1 line-clamp-3 text-sm" />
              </div>
            </label>
          ))}
        </div>
      )}
    </Modal>
  );
}

export default function QuestionEditor({ questions, onChange, locked, source = '' }) {
  const toast = useToast();
  const refs = useRef({});
  const [preview, setPreview] = useState({});
  const [bankOpen, setBankOpen] = useState(false);
  const update = (i, patch) => onChange(questions.map((q, j) => (j === i ? { ...q, ...patch } : q)));
  const move = (i, d) => {
    const next = [...questions];
    const [x] = next.splice(i, 1);
    next.splice(i + d, 0, x);
    onChange(next);
  };
  const remove = (i) => onChange(questions.filter((_, j) => j !== i));
  const setType = (i, type) => {
    const q = questions[i];
    update(i, { type, options: type === 'mcq' ? (q.options?.length >= 2 ? q.options : ['', '', '', '']) : [], correct_option: type === 'mcq' ? q.correct_option : null });
  };
  const insert = (i, snippet, selFrom, selTo) => {
    const q = questions[i];
    const el = refs.current[q._key];
    const start = el?.selectionStart ?? q.text.length;
    const end = el?.selectionEnd ?? q.text.length;
    const text = q.text.slice(0, start) + snippet + q.text.slice(end);
    update(i, { text });
    setPreview((p) => ({ ...p, [q._key]: false }));
    requestAnimationFrame(() => {
      const e2 = refs.current[q._key];
      if (!e2) return;
      e2.focus();
      if (selFrom != null) e2.setSelectionRange(start + selFrom, start + selTo);
      else e2.setSelectionRange(start + snippet.length, start + snippet.length);
    });
  };
  const saveToBank = async (q) => {
    if (!q.text.trim()) return toast.error('Write the question first');
    try {
      const d = await api.post('/bank', {
        source,
        questions: [{ type: q.type, text: q.text, options: q.type === 'mcq' ? q.options.filter((o) => o.trim()) : [], correct_option: q.correct_option, marks: Number(q.marks) || 0, rubric: q.rubric || undefined }],
      });
      toast.success(d.added ? 'Saved to your question bank' : 'Already in your question bank');
    } catch (e) {
      toast.error(e.message);
    }
  };
  const total = questions.reduce((s, q) => s + Number(q.marks || 0), 0);

  return (
    <div>
      {locked && (
        <div className="mb-4 flex gap-2 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
          <Info className="mt-0.5 size-4 shrink-0" /> Students have already started. You can fix wording, marks and answer keys, but can’t add or remove questions.
        </div>
      )}
      <div className="space-y-4">
        {questions.map((q, i) => (
          <div key={q._key} className="card p-4">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-display text-2xl text-stone-400">Q{i + 1}</span>
              <div className="flex rounded-lg border border-line p-0.5">
                {Object.entries(QTYPE).map(([t, v]) => (
                  <button key={t} type="button" onClick={() => setType(i, t)}
                    className={`rounded-md px-2.5 py-1 text-xs font-bold ${q.type === t ? v.cls : 'text-stone-500 hover:bg-paper'}`}>{v.label}</button>
                ))}
              </div>
              {q.detect_meta?.confidence != null && (
                <span className="chip bg-paper-2 text-stone-600" title={(q.detect_meta.reasons || []).join('\n')}>
                  auto-detected{q.detect_meta.confidence < 0.7 ? ' · check type' : ''}
                </span>
              )}
              <div className="ml-auto flex items-center gap-1">
                <label className="flex items-center gap-1.5 text-xs font-semibold text-stone-500">
                  Marks <input type="number" min={0} step={0.5} className="input w-20 py-1.5" value={q.marks} onChange={(e) => update(i, { marks: e.target.value === '' ? '' : Number(e.target.value) })} />
                </label>
                <button type="button" className="btn-ghost btn-sm" onClick={() => saveToBank(q)} title="Save to question bank" aria-label="Save to question bank"><BookmarkPlus className="size-4" /></button>
                <button type="button" className="btn-ghost btn-sm" disabled={locked || i === 0} onClick={() => move(i, -1)} aria-label="Move up"><ArrowUp className="size-4" /></button>
                <button type="button" className="btn-ghost btn-sm" disabled={locked || i === questions.length - 1} onClick={() => move(i, 1)} aria-label="Move down"><ArrowDown className="size-4" /></button>
                <button type="button" className="btn-ghost btn-sm text-rose-600" disabled={locked} onClick={() => remove(i)} aria-label="Delete"><Trash2 className="size-4" /></button>
              </div>
            </div>
            <div className="mt-3 overflow-hidden rounded-xl border border-line bg-white focus-within:border-brand-600 focus-within:ring-4 focus-within:ring-brand-100">
              <TextTools onInsert={(s, a, b) => insert(i, s, a, b)} preview={!!preview[q._key]} onPreview={() => setPreview((p) => ({ ...p, [q._key]: !p[q._key] }))} />
              {preview[q._key]
                ? <div className="min-h-20 p-3.5 text-sm">{q.text.trim() ? <RichText text={q.text} /> : <span className="text-stone-400">Nothing to preview</span>}</div>
                : <textarea ref={(el) => { refs.current[q._key] = el; }} className="block min-h-24 w-full resize-y border-0 px-3.5 py-2.5 font-mono text-[13px] outline-none" placeholder="Question text — supports $LaTeX$, `code` and images" value={q.text} onChange={(e) => update(i, { text: e.target.value })} />}
            </div>
            {q.type === 'mcq' && (
              <div className="mt-3 space-y-2">
                {q.options.map((o, k) => (
                  <div key={k} className="flex items-center gap-2">
                    <button type="button" onClick={() => update(i, { correct_option: k })} aria-label="Mark correct" title="Mark as correct answer"
                      className={q.correct_option === k ? 'text-emerald-600' : 'text-stone-300 hover:text-stone-500'}>
                      {q.correct_option === k ? <CircleDot className="size-5" /> : <Circle className="size-5" />}
                    </button>
                    <span className="w-5 font-mono text-xs text-stone-400">{String.fromCharCode(97 + k)})</span>
                    {preview[q._key]
                      ? <RichText inline text={o || '—'} className="flex-1 py-2 text-sm" />
                      : <input className="input py-2" value={o} placeholder={`Option ${String.fromCharCode(65 + k)}`}
                        onChange={(e) => update(i, { options: q.options.map((x, z) => (z === k ? e.target.value : x)) })} />}
                    <button type="button" className="text-stone-300 hover:text-rose-600" disabled={q.options.length <= 2}
                      onClick={() => update(i, { options: q.options.filter((_, z) => z !== k), correct_option: q.correct_option === k ? null : q.correct_option > k ? q.correct_option - 1 : q.correct_option })}>
                      <Trash2 className="size-4" />
                    </button>
                  </div>
                ))}
                <div className="flex items-center justify-between">
                  {q.options.length < 8 && <button type="button" className="text-xs font-semibold text-brand-700" onClick={() => update(i, { options: [...q.options, ''] })}>+ Add option</button>}
                  {q.correct_option == null && <span className="text-xs font-semibold text-amber-700">No answer key — click the circle next to the correct option to enable auto-marking.</span>}
                </div>
              </div>
            )}
          </div>
        ))}
      </div>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          {Object.entries(QTYPE).map(([t, v]) => (
            <button key={t} type="button" disabled={locked} className="btn-outline btn-sm" onClick={() => onChange([...questions, blank(t)])}><Plus className="size-3.5" /> {v.long}</button>
          ))}
          <button type="button" disabled={locked} className="btn-outline btn-sm" onClick={() => setBankOpen(true)}><Library className="size-3.5" /> From question bank</button>
        </div>
        <div className="text-sm text-stone-600">{questions.length} questions · <b>{total}</b> marks</div>
      </div>
      <BankPicker open={bankOpen} onClose={() => setBankOpen(false)}
        onPick={(picked) => {
          onChange([...questions, ...withKeys(picked.map((b) => ({ type: b.type, text: b.text, options: b.type === 'mcq' ? b.options : [], correct_option: b.correct_option, marks: b.marks, rubric: b.rubric })))]);
          setBankOpen(false);
          toast.success(`${picked.length} question(s) added — remember to save`);
        }} />
    </div>
  );
}
