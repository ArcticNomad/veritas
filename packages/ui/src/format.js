export const fmtDateTime = (t) =>
  t ? new Date(t).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '—';
export const fmtTime = (t) => (t ? new Date(t).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '—');
export const fmtDate = (t) => (t ? new Date(t).toLocaleDateString(undefined, { dateStyle: 'medium' }) : '—');

export function ago(t) {
  if (!t) return '—';
  const s = Math.round((Date.now() - t) / 1000);
  if (s < 5) return 'just now';
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  if (s < 86400) return `${Math.round(s / 3600)}h ago`;
  return fmtDate(t);
}

export function clock(ms) {
  if (ms <= 0) return '00:00';
  const s = Math.floor(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const pad = (n) => String(n).padStart(2, '0');
  return h ? `${h}:${pad(m)}:${pad(sec)}` : `${pad(m)}:${pad(sec)}`;
}

/** epoch ms <-> <input type="datetime-local"> */
export function toLocalInput(t) {
  if (!t) return '';
  const d = new Date(t);
  const off = d.getTimezoneOffset() * 60000;
  return new Date(t - off).toISOString().slice(0, 16);
}
export function fromLocalInput(v) {
  return v ? new Date(v).getTime() : null;
}

export const fmtBytes = (n) => (n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

export const QTYPE = {
  mcq: { label: 'MCQ', long: 'Multiple choice', cls: 'bg-violet-100 text-violet-800' },
  short: { label: 'Short', long: 'Short answer', cls: 'bg-sky-100 text-sky-800' },
  long: { label: 'Long', long: 'Long answer', cls: 'bg-amber-100 text-amber-800' },
};

export const SEVERITY = {
  low: { label: 'Low', cls: 'bg-sky-100 text-sky-800 ring-sky-200', dot: 'bg-sky-500' },
  medium: { label: 'Medium', cls: 'bg-amber-100 text-amber-900 ring-amber-200', dot: 'bg-amber-500' },
  high: { label: 'High', cls: 'bg-rose-100 text-rose-800 ring-rose-200', dot: 'bg-rose-500' },
};

export const ATTEMPT_STATUS = {
  in_progress: { label: 'In progress', cls: 'bg-brand-300 text-ink-900' },
  uploading: { label: 'Uploading scans', cls: 'bg-violet-100 text-violet-800' },
  submitted: { label: 'Submitted', cls: 'bg-white text-stone-700 ring-1 ring-line' },
  terminated: { label: 'Ended', cls: 'bg-rose-100 text-rose-800' },
};

export const FLAG_STATUS = {
  open: { label: 'To review', cls: 'bg-white text-stone-600 ring-1 ring-line' },
  appealed: { label: 'Appealed', cls: 'bg-violet-100 text-violet-800' },
  dismissed: { label: 'Dismissed', cls: 'bg-emerald-100 text-emerald-800' },
  upheld: { label: 'Upheld', cls: 'bg-rose-100 text-rose-800' },
};
