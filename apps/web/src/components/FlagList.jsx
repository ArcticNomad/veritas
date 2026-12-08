import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Repeat, Image as ImageIcon, ChevronDown, ChevronRight, StickyNote, MessageSquareReply, Check, X } from 'lucide-react';
import { SeverityBadge, FlagStatusBadge } from '@veritas/ui';
import { fmtTime } from '@veritas/ui';
import { apiUrl } from '../lib/api.js';

/**
 * Proctoring timeline. With `collapseLow`, low-severity flags that were not appealed are folded into one
 * summary row ("8× left the tab, 3× copy attempt") so high/medium events stand out.
 */
export default function FlagList({ flags, appeals = [], attemptId, role, onAppeal, onReview, compact, collapseLow = false }) {
  const byFlag = new Map(appeals.map((a) => [a.flag_id, a]));
  const [showLow, setShowLow] = useState(false);
  if (!flags.length) return <div className="p-6 text-center text-sm text-stone-500">No flags were raised. 🎉</div>;
  const foldable = collapseLow ? flags.filter((f) => f.severity === 'low' && !byFlag.has(f.id)) : [];
  const shown = collapseLow && !showLow ? flags.filter((f) => !foldable.includes(f)) : flags;
  const lowSummary = Object.values(foldable.reduce((acc, f) => {
    acc[f.type] = acc[f.type] || { label: f.label, n: 0 };
    acc[f.type].n++;
    return acc;
  }, {})).sort((a, b) => b.n - a.n);
  return (
    <ol className="relative space-y-3">
      {foldable.length > 0 && (
        <li>
          <button type="button" onClick={() => setShowLow((v) => !v)} className="flex w-full items-start gap-2 rounded-xl border border-dashed border-line bg-paper/60 p-3 text-left text-xs text-stone-600 hover:bg-paper">
            {showLow ? <ChevronDown className="mt-0.5 size-3.5 shrink-0" /> : <ChevronRight className="mt-0.5 size-3.5 shrink-0" />}
            <span><b>{foldable.length} low-severity flag{foldable.length > 1 ? 's' : ''}</b> — {lowSummary.map((x) => `${x.n}× ${x.label.toLowerCase()}`).join(', ')}. {showLow ? 'Hide' : 'Show'}</span>
          </button>
        </li>
      )}
      {shown.map((f) => {
        const ap = byFlag.get(f.id);
        return (
          <li key={f.id} className={`rounded-xl border p-3 ${f.status === 'dismissed' ? 'border-line bg-paper/60 opacity-75' : f.severity === 'high' ? 'border-rose-200 bg-rose-50/40' : 'border-line bg-white'}`}>
            <div className="flex flex-wrap items-center gap-2">
              <SeverityBadge severity={f.severity} />
              <span className="text-sm font-semibold">{f.label}</span>
              {f.repeated && <span className="chip bg-rose-100 text-rose-700"><Repeat className="size-3" /> repeated ×{f.occurrence}</span>}
              <span className="ml-auto font-mono text-[11px] text-stone-400">{fmtTime(f.occurred_at)}</span>
            </div>
            {!compact && <p className="mt-1.5 text-xs leading-relaxed text-stone-700">{f.explanation}</p>}
            {f.student_note && (
              <div className="mt-2 flex gap-1.5 rounded-xl bg-paper px-2.5 py-1.5 text-xs text-stone-700"><StickyNote className="mt-0.5 size-3.5 shrink-0 text-stone-400" /><span><b>{role === 'student' ? 'Your note' : 'Student’s note'}:</b> {f.student_note}</span></div>
            )}
            {f.review_note && (
              <div className="mt-1.5 flex gap-1.5 rounded-xl bg-brand-50 px-2.5 py-1.5 text-xs text-ink-900 ring-1 ring-brand-200"><MessageSquareReply className="mt-0.5 size-3.5 shrink-0 text-brand-700" /><span><b>Instructor:</b> {f.review_note}</span></div>
            )}
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <FlagStatusBadge status={f.status} />
              {f.confidence != null && <span className="text-[11px] text-stone-500">model confidence {Math.round(f.confidence * 100)}%</span>}
              {role === 'teacher' && f.has_snapshot && (
                <a href={apiUrl(`/attempts/${attemptId}/flags/${f.id}/snapshot`)} target="_blank" rel="noreferrer" className="flex items-center gap-1 text-[11px] font-semibold text-brand-700"><ImageIcon className="size-3" /> snapshot</a>
              )}
              <span className="ml-auto">
                {ap ? (
                  <Link to={`/${role}/appeals/${ap.id}`} className="text-xs font-semibold text-violet-700 hover:underline">Appeal: {ap.status} →</Link>
                ) : role === 'student' && onAppeal && f.status !== 'dismissed' ? (
                  (f.can_appeal ?? ['identity_mismatch', 'identity_unverified'].includes(f.type))
                    ? <button className="btn-outline btn-sm" onClick={() => onAppeal(f)}>Appeal</button>
                    : <button className="btn-outline btn-sm" onClick={() => onAppeal(f)}><StickyNote className="size-3.5" /> {f.student_note ? 'Edit note' : 'Add note'}</button>
                ) : role === 'teacher' && onReview && f.status !== 'appealed' ? (
                  <span className="flex gap-1">
                    {f.status !== 'dismissed' && <button className="btn-ghost btn-sm text-emerald-700" title="Dismiss — no penalty" onClick={() => onReview(f, 'dismissed')}><Check className="size-3.5" /> Dismiss</button>}
                    {f.status !== 'upheld' && <button className="btn-ghost btn-sm text-rose-600" title="Uphold — the flag stands" onClick={() => onReview(f, 'upheld')}><X className="size-3.5" /> Uphold</button>}
                  </span>
                ) : null}
              </span>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
