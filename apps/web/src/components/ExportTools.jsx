import { useEffect, useRef, useState } from 'react';
import { FileSpreadsheet, Upload, ArrowUp, ArrowDown, Settings2, CheckCircle2, AlertTriangle, Loader2 } from 'lucide-react';
import { api, apiUrl } from '../lib/api.js';
import { Modal, Field, useToast } from '@veritas/ui';

const store = {
  get: (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* ignore */ } },
};

/** Layouts are remembered per course; question columns are stored by position so they carry over to other exams. */
const toStored = (layout, questions) => layout.map((c) => {
  if (!c.key.startsWith('q:')) return c;
  const pos = questions.findIndex((q) => `q:${q.id}` === c.key) + 1;
  return { ...c, key: `qpos:${pos}` };
});
const fromStored = (stored, questions) => stored
  .map((c) => (c.key.startsWith('qpos:') ? { ...c, key: questions[Number(c.key.slice(5)) - 1] ? `q:${questions[Number(c.key.slice(5)) - 1].id}` : null } : c))
  .filter((c) => c.key);

const LABELS = { reg_no: 'Registration No.', name: 'Name', email: 'Email', total: 'Total', out_of: 'Out of', percent: 'Percentage', status: 'Status', feedback: 'Overall feedback', integrity: 'Integrity score' };

function download(b64, filename, mime) {
  const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([bytes], { type: mime }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export default function ExportTools({ exam }) {
  const toast = useToast();
  const [gb, setGb] = useState(null);
  const [layout, setLayout] = useState(null);
  const [absent, setAbsent] = useState(() => store.get(`veritas:export:absent:${exam.course_id}`, 'A'));
  const [layoutOpen, setLayoutOpen] = useState(false);
  const [fillOpen, setFillOpen] = useState(false);
  const [fill, setFill] = useState({ target: '', value: 'total' });
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef(null);
  const key = `veritas:export:layout:${exam.course_id}`;

  useEffect(() => {
    api.get(`/exams/${exam.id}/gradebook`).then((d) => {
      setGb(d);
      const stored = store.get(key, null);
      const base = stored ? fromStored(stored, d.questions) : d.default_layout;
      // add any columns the stored layout doesn't know about (e.g. more questions), unticked
      setLayout(base.map((c) => ({ ...c, on: c.on ?? true })));
    }).catch(() => {});
  }, [exam.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const allCols = gb ? [
    ...['reg_no', 'name', 'email'].map((k) => ({ key: k, header: LABELS[k] })),
    ...gb.questions.map((q, i) => ({ key: `q:${q.id}`, header: `Q${i + 1} (${q.marks})` })),
    ...['total', 'out_of', 'percent', 'status', 'feedback', 'integrity'].map((k) => ({ key: k, header: LABELS[k] })),
  ] : [];
  const editable = layout ? [...layout, ...allCols.filter((c) => !layout.some((l) => l.key === c.key)).map((c) => ({ ...c, on: false }))] : [];

  const saveLayout = (next) => {
    setLayout(next);
    store.set(key, toStored(next.filter((c) => c.on), gb.questions));
    store.set(`veritas:export:absent:${exam.course_id}`, absent);
  };
  const exportUrl = () => {
    const cols = (layout || []).filter((c) => c.on !== false).map(({ key: k, header }) => ({ key: k, header }));
    return apiUrl(`/exams/${exam.id}/export.xlsx?absent=${encodeURIComponent(absent)}${cols.length ? `&layout=${encodeURIComponent(JSON.stringify(cols))}` : ''}`);
  };

  const runFill = async (file) => {
    if (!file) return;
    setBusy(true);
    setResult(null);
    try {
      const fd = new FormData();
      fd.append('sheet', file);
      fd.append('target', fill.target);
      fd.append('value', fill.value);
      fd.append('absent', absent);
      const d = await api.upload(`/exams/${exam.id}/export/fill`, fd);
      download(d.file_base64, d.filename, d.mime);
      setResult(d.summary);
    } catch (e) {
      toast.error(e.message);
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const move = (i, d) => {
    const next = [...editable];
    const [x] = next.splice(i, 1);
    next.splice(i + d, 0, x);
    saveLayout(next);
  };

  return (
    <>
      <div className="flex">
        <a href={exportUrl()} className="btn-outline rounded-r-none" title="Download marks as Excel"><FileSpreadsheet className="size-4" /> Excel</a>
        <button className="btn-outline rounded-l-none border-l-0 px-2.5" onClick={() => setLayoutOpen(true)} disabled={!gb} title="Choose columns"><Settings2 className="size-4" /></button>
      </div>
      <button className="btn-outline" onClick={() => { setResult(null); setFillOpen(true); }}><Upload className="size-4" /> Fill my marks sheet</button>

      <Modal open={layoutOpen} onClose={() => setLayoutOpen(false)} title="Excel columns" wide
        footer={<><button className="btn-ghost" onClick={() => { localStorage.removeItem(key); setLayout(gb.default_layout.map((c) => ({ ...c, on: true }))); }}>Reset</button><a href={exportUrl()} className="btn-primary" onClick={() => setLayoutOpen(false)}><FileSpreadsheet className="size-4" /> Download</a></>}>
        <p className="mb-3 text-sm text-stone-600">Tick, rename and reorder columns to match what you upload to CU Online / your spreadsheet. Saved for this course.</p>
        <div className="max-h-[50vh] space-y-1.5 overflow-auto">
          {editable.map((c, i) => (
            <div key={c.key} className={`flex items-center gap-2 rounded-lg px-2 py-1 ${c.on ? '' : 'opacity-50'}`}>
              <input type="checkbox" checked={!!c.on} onChange={(e) => saveLayout(editable.map((x, j) => (j === i ? { ...x, on: e.target.checked } : x)))} />
              <input className="input flex-1 py-1.5 text-sm" value={c.header} onChange={(e) => saveLayout(editable.map((x, j) => (j === i ? { ...x, header: e.target.value } : x)))} />
              <span className="w-28 truncate text-[11px] text-stone-400">{allCols.find((a) => a.key === c.key)?.header}</span>
              <button className="btn-ghost btn-sm" disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp className="size-3.5" /></button>
              <button className="btn-ghost btn-sm" disabled={i === editable.length - 1} onClick={() => move(i, 1)}><ArrowDown className="size-3.5" /></button>
            </div>
          ))}
        </div>
        <Field label="Write absent students as" className="mt-4 max-w-xs"><input className="input" value={absent} onChange={(e) => { setAbsent(e.target.value); store.set(`veritas:export:absent:${exam.course_id}`, e.target.value); }} /></Field>
      </Modal>

      <Modal open={fillOpen} onClose={() => setFillOpen(false)} title="Fill my marks sheet"
        footer={<><button className="btn-ghost" onClick={() => setFillOpen(false)}>Close</button><button className="btn-primary" disabled={busy} onClick={() => fileRef.current.click()}>{busy ? <Loader2 className="size-4 animate-spin" /> : <Upload className="size-4" />} Choose sheet…</button></>}>
        <p className="text-sm text-stone-600">Upload the sheet you normally fill by hand (e.g. the CU Online marks template) as <b>.xlsx</b> or <b>.csv</b>. Veritas finds the <i>Registration No.</i> column, writes each student’s marks into it, and gives you the file back with the same rows and columns.</p>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <Field label="Marks column" hint="Leave empty to use the first column named Marks / Obtained / Total, or add one"><input className="input" placeholder="e.g. Final Marks" value={fill.target} onChange={(e) => setFill((f) => ({ ...f, target: e.target.value }))} /></Field>
          <Field label="Write"><select className="input" value={fill.value} onChange={(e) => setFill((f) => ({ ...f, value: e.target.value }))}><option value="total">Total marks</option><option value="percent">Percentage</option></select></Field>
        </div>
        <p className="mt-2 text-xs text-stone-500">Absent students get “{absent}”. Formatting and formulas in an .xlsx are not kept — values only.</p>
        <input ref={fileRef} type="file" accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="hidden" onChange={(e) => runFill(e.target.files[0])} />
        {result && (
          <div className="mt-4 space-y-2 rounded-xl bg-paper p-4 text-sm">
            <div className="flex items-center gap-2 font-semibold text-emerald-700"><CheckCircle2 className="size-4" /> Filled {result.matched} student(s) into “{result.target_column}” (matched on “{result.key_column}”). Downloaded.</div>
            {result.ungraded > 0 && <div className="flex gap-2 text-amber-800"><AlertTriangle className="size-4 shrink-0" /> {result.ungraded} of them are not fully graded yet — their totals may change.</div>}
            {result.unmatched_count > 0 && <div className="text-stone-700"><b>{result.unmatched_count}</b> row(s) in your sheet have no Veritas student: {result.unmatched_rows.join(', ')}{result.unmatched_count > result.unmatched_rows.length ? '…' : ''}</div>}
            {result.missing_count > 0 && <div className="text-stone-700"><b>{result.missing_count}</b> enrolled student(s) are not in your sheet: {result.missing_students.map((m) => m.reg_no || m.name).join(', ')}{result.missing_count > result.missing_students.length ? '…' : ''}</div>}
          </div>
        )}
      </Modal>
    </>
  );
}
