/** Small, dependency-free visuals for the reference-style dashboard. */

/** Progress ring for dark cards: lime arc on a dashed track, big light number in the middle. */
export function Ring({ value, max = 100, label, sub, size = 200 }) {
  const pct = max > 0 ? Math.max(0, Math.min(1, value / max)) : 0;
  const r = 44;
  const c = 2 * Math.PI * r;
  return (
    <div className="relative mx-auto" style={{ width: size, height: size }}>
      <svg viewBox="0 0 100 100" className="size-full -rotate-90">
        <circle cx="50" cy="50" r={r} fill="none" stroke="rgba(255,255,255,0.18)" strokeWidth="0.8" strokeDasharray="1.5 2.5" />
        <circle cx="50" cy="50" r={r} fill="none" stroke="var(--color-brand-300)" strokeWidth="2.2" strokeLinecap="round"
          strokeDasharray={`${c * pct} ${c}`} style={{ transition: 'stroke-dasharray 0.8s cubic-bezier(.2,.7,.2,1)' }} />
        <circle cx="50" cy="50" r="33" fill="rgba(255,255,255,0.04)" />
      </svg>
      <div className="absolute inset-0 grid place-items-center text-center">
        <div>
          <div className="font-display text-5xl font-light leading-none text-white">{label}</div>
          {sub && <div className="mt-2 text-xs text-stone-300">{sub}</div>}
        </div>
      </div>
    </div>
  );
}

/** Horizontal bar rows (label · track · value), for coral/lime cards. */
export function BarRows({ rows, tone = 'light' }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  const track = tone === 'light' ? 'bg-white/25' : 'bg-ink-900/10';
  const fill = tone === 'light' ? 'bg-white' : 'bg-ink-900';
  return (
    <div className="space-y-2.5">
      {rows.map((r) => (
        <div key={r.label} className="flex items-center gap-3 text-xs">
          <span className="w-24 shrink-0 opacity-90">{r.label}</span>
          <span className={`h-1.5 flex-1 overflow-hidden rounded-full ${track}`}>
            <span className={`block h-full rounded-full ${r.accent || fill}`} style={{ width: `${(r.value / max) * 100}%` }} />
          </span>
          <span className="w-8 shrink-0 text-right font-semibold tabular-nums">{r.value}</span>
        </div>
      ))}
    </div>
  );
}

/** Mini column chart; columns above `highlightAbove` are coral (like the "peak" in the reference). */
export function Columns({ values, highlight = [] }) {
  const max = Math.max(1, ...values);
  return (
    <div className="flex h-20 items-end gap-1">
      {values.map((v, i) => (
        <span key={i} className={`flex-1 rounded-full ${highlight.includes(i) ? 'bg-coral' : 'bg-stone-400/70'}`}
          style={{ height: `${Math.max(6, (v / max) * 100)}%` }} title={String(v)} />
      ))}
    </div>
  );
}

/** Round arrow button used in card corners. */
export function CornerArrow({ dark = false }) {
  return (
    <span className={`grid size-10 shrink-0 place-items-center rounded-full transition group-hover:rotate-45 ${dark ? 'bg-white/10 text-white' : 'bg-white/40 text-current'}`}>
      <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M7 17 17 7M8 7h9v9" /></svg>
    </span>
  );
}
