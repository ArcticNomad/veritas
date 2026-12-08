import { createContext, useCallback, useContext, useRef, useState } from 'react';
import { CheckCircle2, AlertTriangle, Info, X, XCircle } from 'lucide-react';

const ToastCtx = createContext(null);

const ICONS = {
  success: <CheckCircle2 className="size-5 text-emerald-600" />,
  error: <XCircle className="size-5 text-rose-600" />,
  warn: <AlertTriangle className="size-5 text-amber-600" />,
  info: <Info className="size-5 text-brand-700" />,
};

export function ToastProvider({ children }) {
  const [items, setItems] = useState([]);
  const idRef = useRef(0);

  const dismiss = useCallback((id) => setItems((xs) => xs.filter((x) => x.id !== id)), []);

  const push = useCallback((t) => {
    const id = ++idRef.current;
    const item = { kind: 'info', duration: 4500, ...t, id };
    setItems((xs) => [...xs.slice(-4), item]);
    if (item.duration > 0) setTimeout(() => dismiss(id), item.duration);
    return id;
  }, [dismiss]);

  const toast = useCallback((title, opts = {}) => push({ title, ...opts }), [push]);
  toast.success = (title, o) => push({ title, kind: 'success', ...o });
  toast.error = (title, o) => push({ title, kind: 'error', duration: 6500, ...o });
  toast.warn = (title, o) => push({ title, kind: 'warn', ...o });
  toast.dismiss = dismiss;

  return (
    <ToastCtx.Provider value={toast}>
      {children}
      <div className="fixed bottom-4 right-4 z-[100] flex w-[22rem] max-w-[calc(100vw-2rem)] flex-col gap-2">
        {items.map((t) => (
          <div key={t.id} className="rise card flex items-start gap-3 p-3.5 shadow-lg">
            {ICONS[t.kind]}
            <div className="min-w-0 flex-1">
              <div className="text-sm font-semibold">{t.title}</div>
              {t.body && <div className="mt-0.5 text-xs text-stone-600">{t.body}</div>}
              {t.action && (
                <button className="mt-2 text-xs font-bold text-brand-700 hover:underline" onClick={() => { t.action.onClick(); dismiss(t.id); }}>
                  {t.action.label} →
                </button>
              )}
            </div>
            <button aria-label="Dismiss" onClick={() => dismiss(t.id)} className="text-stone-400 hover:text-stone-700"><X className="size-4" /></button>
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

export const useToast = () => useContext(ToastCtx);
