import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Loader2, X, ChevronDown } from 'lucide-react';
import { SEVERITY, QTYPE, ATTEMPT_STATUS, FLAG_STATUS } from './format.js';

export function Spinner({ className = 'size-5' }) {
  return <Loader2 className={`animate-spin text-brand-700 ${className}`} />;
}

export function PageLoader() {
  return (
    <div className="grid min-h-[40vh] place-items-center">
      <Spinner className="size-7" />
    </div>
  );
}

export function ErrorBox({ error, onRetry }) {
  if (!error) return null;
  return (
    <div className="card border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
      {error.message || String(error)}
      {onRetry && <button className="ml-3 font-semibold underline" onClick={onRetry}>Retry</button>}
    </div>
  );
}

export function PageHeader({ eyebrow, title, subtitle, actions, back }) {
  return (
    <div className="mb-7 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        {back && <Link to={back.to} className="group mb-3 inline-flex items-center gap-1.5 rounded-full bg-white/70 px-3 py-1 text-xs font-semibold text-stone-600 transition hover:bg-white hover:text-ink-900"><span className="transition group-hover:-translate-x-0.5">←</span> {back.label}</Link>}
        {eyebrow && <div className="text-xs font-semibold text-stone-500">{eyebrow}</div>}
        <h1 className="font-display text-4xl font-light leading-tight tracking-tight text-ink-900 sm:text-[2.6rem]">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-stone-600">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Empty({ icon: Icon, title, body, action }) {
  return (
    <div className="card flex flex-col items-center px-6 py-14 text-center">
      {Icon && <div className="mb-3 grid size-12 place-items-center rounded-2xl bg-paper-2"><Icon className="size-6 text-stone-500" /></div>}
      <div className="font-semibold">{title}</div>
      {body && <p className="mt-1 max-w-sm text-sm text-stone-600">{body}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function Modal({ open, onClose, title, children, footer, wide }) {
  useEffect(() => {
    if (!open) return undefined;
    const h = (e) => e.key === 'Escape' && onClose?.();
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[90] grid place-items-center bg-ink-950/50 p-4 backdrop-blur-sm" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <div className={`rise w-full rounded-[1.75rem] bg-card ${wide ? 'max-w-3xl' : 'max-w-lg'} max-h-[90vh] overflow-auto shadow-2xl`} role="dialog" aria-modal="true">
        <div className="flex items-center justify-between px-6 pb-2 pt-5">
          <h3 className="font-display text-2xl font-light">{title}</h3>
          {onClose && <button onClick={onClose} aria-label="Close" className="grid size-9 place-items-center rounded-full bg-white text-stone-500 transition hover:bg-ink-900 hover:text-white"><X className="size-4" /></button>}
        </div>
        <div className="px-6 py-4">{children}</div>
        {footer && <div className="flex justify-end gap-2 px-6 pb-5 pt-2">{footer}</div>}
      </div>
    </div>
  );
}

export function Field({ label, hint, children, className = '' }) {
  return (
    <label className={`block ${className}`}>
      {label && <span className="label">{label}</span>}
      {children}
      {hint && <span className="mt-1 block text-xs text-stone-500">{hint}</span>}
    </label>
  );
}

export function Toggle({ checked, onChange, label, hint, disabled }) {
  return (
    <label className={`flex items-start justify-between gap-4 py-3 ${disabled ? 'opacity-50' : 'cursor-pointer'}`}>
      <span>
        <span className="block text-sm font-semibold">{label}</span>
        {hint && <span className="block text-xs text-stone-500">{hint}</span>}
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={`relative mt-0.5 h-6 w-11 shrink-0 rounded-full transition ${checked ? 'bg-ink-900' : 'bg-stone-300'}`}
      >
        <span className={`absolute top-0.5 size-5 rounded-full shadow transition ${checked ? 'left-[22px] bg-brand-300' : 'left-0.5 bg-white'}`} />
      </button>
    </label>
  );
}

export const SeverityBadge = ({ severity }) => {
  const s = SEVERITY[severity] || SEVERITY.low;
  return <span className={`chip ring-1 ${s.cls}`}><span className={`size-1.5 rounded-full ${s.dot}`} />{s.label}</span>;
};
export const QTypeBadge = ({ type }) => <span className={`chip ${QTYPE[type]?.cls}`}>{QTYPE[type]?.label}</span>;
export const StatusBadge = ({ status }) => <span className={`chip ${ATTEMPT_STATUS[status]?.cls || 'bg-stone-100'}`}>{ATTEMPT_STATUS[status]?.label || status}</span>;
export const FlagStatusBadge = ({ status }) => <span className={`chip ${FLAG_STATUS[status]?.cls}`}>{FLAG_STATUS[status]?.label}</span>;

export function ExamStatusBadge({ status }) {
  const map = {
    draft: 'bg-white text-stone-600 ring-1 ring-line',
    published: 'bg-brand-300 text-ink-900',
    closed: 'bg-ink-900 text-white',
  };
  return <span className={`chip capitalize ${map[status]}`}>{status}</span>;
}

/** KPI in the reference style: small label, big light number, optional unit. */
export function Stat({ label, value, unit, sub, tone = 'default', plain = false }) {
  const tones = { default: 'text-ink-900', brand: 'text-ink-900', warn: 'text-amber-700', bad: 'text-rose-600' };
  return (
    <div className={plain ? 'px-1' : 'card p-5'}>
      <div className="text-xs font-medium text-stone-500">{label}</div>
      <div className="mt-2 flex items-baseline gap-1.5">
        <span className={`metric ${tones[tone]}`}>{value}</span>
        {unit && <span className="text-sm text-stone-500">{unit}</span>}
        {tone === 'brand' && <span className="ml-1 size-2 self-center rounded-full bg-brand-400" />}
      </div>
      {sub && <div className="mt-1.5 text-xs text-stone-500">{sub}</div>}
    </div>
  );
}

/** Pill tabs: white active pill with a lime dot, like the reference nav. */
export function Tabs({ tabs, value, onChange }) {
  return (
    <div className="mb-6 flex w-fit max-w-full gap-1 overflow-x-auto rounded-full bg-paper-2 p-1">
      {tabs.map((t) => (
        <button
          key={t.value}
          onClick={() => onChange(t.value)}
          className={`flex shrink-0 items-center gap-2 rounded-full px-4 py-2 text-sm font-semibold transition ${value === t.value ? 'bg-white text-ink-900 shadow-sm' : 'text-stone-600 hover:bg-white/60 hover:text-ink-900'}`}
        >
          {value === t.value ? <span className="size-1.5 rounded-full bg-brand-500" /> : t.icon && <t.icon className="size-4 opacity-60" />}
          {t.label}
          {t.count != null && <span className={`rounded-full px-1.5 text-[10px] ${value === t.value ? 'bg-brand-300' : 'bg-white/70'}`}>{t.count}</span>}
        </button>
      ))}
    </div>
  );
}

/** The knight-and-nib mark. `dark` = for dark backgrounds (light knight, lime nib). */
export function Logo({ dark = false, className = '', suffix, compact = false }) {
  return (
    <span className={`inline-flex items-center gap-2 ${className}`}>
      <img src={dark ? '/logo-dark.png' : '/logo.png'} alt="" className="size-9 object-contain" draggable={false} />
      {!compact && <span className={`font-display text-2xl font-normal tracking-tight ${dark ? 'text-white' : 'text-ink-900'}`}>Veritas</span>}
      {suffix && <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-widest ${dark ? 'bg-brand-300 text-ink-900' : 'bg-ink-900 text-white'}`}>{suffix}</span>}
    </span>
  );
}

export function Pagination({ page, pageSize, total, onPage }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (pages <= 1) return null;
  return (
    <div className="mt-4 flex items-center justify-between text-sm text-stone-600">
      <span>{(page - 1) * pageSize + 1}–{Math.min(total, page * pageSize)} of {total}</span>
      <div className="flex gap-1">
        <button className="btn-outline btn-sm" disabled={page <= 1} onClick={() => onPage(page - 1)}>Previous</button>
        <span className="px-2 py-1.5 text-xs">Page {page} / {pages}</span>
        <button className="btn-outline btn-sm" disabled={page >= pages} onClick={() => onPage(page + 1)}>Next</button>
      </div>
    </div>
  );
}

export function Avatar({ name = '?', src, size = 'size-9' }) {
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
  return src
    ? <img src={src} alt={name} className={`${size} shrink-0 rounded-full object-cover ring-1 ring-line`} />
    : <span className={`${size} grid shrink-0 place-items-center rounded-full bg-brand-100 text-xs font-bold text-brand-800`}>{initials}</span>;
}

/** "More" menu for secondary actions, so page headers keep one or two primary buttons. */
export function MenuButton({ label = 'More', icon: Icon, items }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => { if (!ref.current?.contains(e.target)) setOpen(false); };
    const esc = (e) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', close);
    window.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', close); window.removeEventListener('keydown', esc); };
  }, [open]);
  const shown = items.filter(Boolean);
  if (!shown.length) return null;
  return (
    <div ref={ref} className="relative">
      <button type="button" className="btn-outline" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        {Icon ? <Icon className="size-4" /> : null}{label}<ChevronDown className={`size-3.5 transition ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div role="menu" className="absolute right-0 z-30 mt-1.5 min-w-52 overflow-hidden rounded-xl border border-line bg-white py-1 shadow-lg">
          {shown.map((it) => (
            <button key={it.label} type="button" role="menuitem" disabled={it.disabled}
              onClick={() => { setOpen(false); it.onClick(); }}
              className={`flex w-full items-center gap-2.5 px-3.5 py-2 text-left text-sm transition hover:bg-paper-2 disabled:opacity-50 ${it.danger ? 'text-rose-700 hover:bg-rose-50' : 'text-ink-900'}`}>
              {it.icon && <it.icon className="size-4 shrink-0 opacity-70" />}
              <span className="flex-1">{it.label}{it.hint && <span className="block text-xs text-stone-500">{it.hint}</span>}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
