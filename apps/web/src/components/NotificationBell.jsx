import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bell, CheckCheck } from 'lucide-react';
import { api } from '../lib/api.js';
import { useSocketEvent } from '../lib/hooks.js';
import { useToast } from '@veritas/ui';
import { ago } from '@veritas/ui';

export default function NotificationBell() {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState([]);
  const [unread, setUnread] = useState(0);
  const nav = useNavigate();
  const toast = useToast();
  const ref = useRef(null);

  useEffect(() => {
    api.get('/notifications').then((d) => { setItems(d.notifications); setUnread(d.unread); }).catch(() => {});
  }, []);

  useEffect(() => {
    const h = (e) => ref.current && !ref.current.contains(e.target) && setOpen(false);
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, []);

  useSocketEvent('notification', (n) => {
    setItems((xs) => [n, ...xs].slice(0, 50));
    setUnread((u) => u + 1);
    // the in-exam room shows its own appeal UI; avoid duplicate toasts there
    if (!location.pathname.includes('/take')) {
      toast(n.title, { body: n.body, kind: n.type === 'high_flag' ? 'warn' : 'info', action: n.link ? { label: 'Open', onClick: () => nav(n.link) } : undefined });
    }
  });

  const openItem = async (n) => {
    if (!n.read_at) {
      api.post(`/notifications/${n.id}/read`).catch(() => {});
      setItems((xs) => xs.map((x) => (x.id === n.id ? { ...x, read_at: Date.now() } : x)));
      setUnread((u) => Math.max(0, u - 1));
    }
    setOpen(false);
    if (n.link) nav(n.link);
  };

  const readAll = async () => {
    await api.post('/notifications/read-all');
    setItems((xs) => xs.map((x) => ({ ...x, read_at: x.read_at || Date.now() })));
    setUnread(0);
  };

  return (
    <div className="relative" ref={ref}>
      <button onClick={() => setOpen((o) => !o)} className="relative grid size-11 place-items-center rounded-full bg-white/10 text-white transition hover:bg-white/20" aria-label="Notifications" title="Notifications">
        <Bell className="size-5" />
        {unread > 0 && (
          <span className="absolute right-1.5 top-1.5 grid min-w-4 place-items-center rounded-full bg-brand-300 px-1 text-[10px] text-ink-900 font-bold leading-4">{unread > 9 ? '9+' : unread}</span>
        )}
      </button>
      {open && (
        <div className="rise card absolute right-0 top-14 z-50 text-ink-900 w-96 max-w-[calc(100vw-2rem)] overflow-hidden shadow-xl">
          <div className="flex items-center justify-between border-b border-line px-4 py-3">
            <span className="text-sm font-bold">Notifications</span>
            {unread > 0 && <button onClick={readAll} className="flex items-center gap-1 text-xs font-semibold text-brand-700"><CheckCheck className="size-3.5" /> Mark all read</button>}
          </div>
          <div className="max-h-96 overflow-auto">
            {items.length === 0 && <div className="p-6 text-center text-sm text-stone-500">You're all caught up.</div>}
            {items.map((n) => (
              <button key={n.id} onClick={() => openItem(n)} className={`flex w-full gap-3 border-b border-line/60 px-4 py-3 text-left hover:bg-paper ${n.read_at ? '' : 'bg-brand-50/60'}`}>
                <span className={`mt-1.5 size-2 shrink-0 rounded-full ${n.read_at ? 'bg-transparent' : 'bg-brand-600'}`} />
                <span className="min-w-0">
                  <span className="block text-sm font-semibold">{n.title}</span>
                  {n.body && <span className="block truncate text-xs text-stone-600">{n.body}</span>}
                  <span className="text-[11px] text-stone-400">{ago(n.created_at)}</span>
                </span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
