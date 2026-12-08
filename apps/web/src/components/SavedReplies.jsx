import { useEffect, useState } from 'react';
import { BookmarkPlus, X } from 'lucide-react';
import { api } from '../lib/api.js';
import { Modal, Field, useToast } from '@veritas/ui';

let cache = null;

/** One-click reusable answers. Click to use; save the current text for next time. */
export function SavedReplies({ value, onPick }) {
  const toast = useToast();
  const [items, setItems] = useState(cache || []);
  useEffect(() => {
    if (cache) return;
    api.get('/replies').then((d) => { cache = d.replies; setItems(d.replies); }).catch(() => {});
  }, []);
  const save = async () => {
    const body = (value || '').trim();
    if (body.length < 2 || items.some((i) => i.body === body)) return;
    try {
      const d = await api.post('/replies', { body });
      cache = [...items, d.reply];
      setItems(cache);
      toast.success('Saved for next time');
    } catch (e) {
      toast.error(e.message);
    }
  };
  const del = async (it) => {
    await api.del(`/replies/${it.id}`).catch(() => {});
    cache = items.filter((x) => x.id !== it.id);
    setItems(cache);
  };
  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between">
        <span className="label mb-0">Saved replies</span>
        {value?.trim() && !items.some((i) => i.body === value.trim()) && (
          <button type="button" onClick={save} className="flex items-center gap-1 text-xs font-semibold text-brand-700 hover:underline"><BookmarkPlus className="size-3.5" /> Save this reply</button>
        )}
      </div>
      <div className="flex max-h-32 flex-wrap gap-1.5 overflow-auto">
        {items.map((it) => (
          <span key={it.id} className="group inline-flex max-w-full items-center rounded-full bg-white ring-1 ring-line transition hover:ring-ink-900">
            <button type="button" onClick={() => onPick(it.body)} className="truncate py-1 pl-3 pr-1 text-left text-xs text-stone-700" title={it.body}>{it.body}</button>
            <button type="button" onClick={() => del(it)} className="mr-1 rounded-full p-0.5 text-stone-300 opacity-0 transition hover:text-rose-600 group-hover:opacity-100" aria-label="Delete saved reply"><X className="size-3" /></button>
          </span>
        ))}
      </div>
    </div>
  );
}

/** Confirm a flag decision (one flag or many) with an optional reply the student will see. */
export function ReviewDialog({ open, onClose, status, count = 1, subject, onSubmit }) {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) setNote(''); }, [open]);
  const dismiss = status === 'dismissed';
  return (
    <Modal open={open} onClose={onClose} title={`${dismiss ? 'Dismiss' : 'Uphold'} ${count > 1 ? `${count} flags` : 'flag'}`}
      footer={<><button className="btn-ghost" onClick={onClose}>Cancel</button><button className={dismiss ? 'btn-brand' : 'btn-danger'} disabled={busy} onClick={async () => { setBusy(true); try { await onSubmit(note.trim()); } finally { setBusy(false); } }}>{dismiss ? 'Dismiss — no penalty' : 'Uphold — flag stands'}</button></>}>
      {subject && <div className="mb-4 rounded-2xl bg-white p-3 text-sm">{subject}</div>}
      <Field label="Reply to the student (optional)" hint={count > 1 ? 'Every student in this group sees the same reply.' : 'Shown next to the flag on their attempt.'}>
        <textarea className="input min-h-20" value={note} onChange={(e) => setNote(e.target.value)} placeholder={dismiss ? 'e.g. Known pop-up issue — no penalty.' : 'e.g. You were away from the screen for 2 minutes.'} />
      </Field>
      <div className="mt-3"><SavedReplies value={note} onPick={setNote} /></div>
    </Modal>
  );
}
