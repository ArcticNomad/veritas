import { useCallback, useEffect, useState } from 'react';
import { api } from '../lib/api.js';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { LayoutDashboard, BookOpen, FileText, MessageSquareWarning, LogOut, Menu, X, GraduationCap, UserCog, ScanFace, Inbox, Library, MonitorCheck } from 'lucide-react';
import { useAuth } from '../lib/auth.jsx';
import NotificationBell from './NotificationBell.jsx';
import { useSocketEvent } from '../lib/hooks.js';
import { useToast } from '@veritas/ui';

/** Sidebar, grouped so related pages sit together; `badge` keys pull live counts. */
const NAV = {
  teacher: [
    { section: 'Teach', items: [
      { to: '/teacher', label: 'Dashboard', icon: LayoutDashboard, end: true },
      { to: '/teacher/courses', label: 'Courses & students', icon: BookOpen },
      { to: '/teacher/exams', label: 'Exams', icon: FileText },
      { to: '/teacher/bank', label: 'Question bank', icon: Library },
    ] },
    { section: 'Needs you', items: [
      { to: '/teacher/review', label: 'Review queue', icon: Inbox, badge: 'queue', tip: 'Attempts with appeals, high flags or identity issues' },
      { to: '/teacher/appeals', label: 'Appeals', icon: MessageSquareWarning, badge: 'appeals' },
    ] },
    { section: 'You', items: [{ to: '/teacher/account', label: 'Account', icon: UserCog }] },
  ],
  student: [
    { section: 'Exams', items: [
      { to: '/student', label: 'My exams', icon: LayoutDashboard, end: true },
      { to: '/student/courses', label: 'Courses', icon: GraduationCap },
      { to: '/student/appeals', label: 'My appeals', icon: MessageSquareWarning },
    ] },
    { section: 'Get ready', items: [
      { to: '/student/system-check', label: 'System check', icon: MonitorCheck, tip: 'Test camera, browser and internet before exam day' },
      { to: '/student/face', label: 'Face ID', icon: ScanFace },
    ] },
    { section: 'You', items: [{ to: '/student/account', label: 'Account', icon: UserCog }] },
  ],
};

/** Live counts for the teacher's sidebar badges. */
function useTeacherCounts(enabled) {
  const [counts, setCounts] = useState({});
  const load = useCallback(() => {
    if (!enabled) return;
    Promise.all([api.get('/exams/review-queue'), api.get('/appeals?status=open')])
      .then(([q, a]) => setCounts({ queue: q.total, appeals: a.appeals.length }))
      .catch(() => {});
  }, [enabled]);
  useEffect(() => {
    load();
    const t = setInterval(load, 60000);
    return () => clearInterval(t);
  }, [load]);
  useSocketEvent('appeal:new', load);
  return [counts, load];
}

export default function Layout() {
  const { user, logout } = useAuth();
  const nav = useNavigate();
  const [open, setOpen] = useState(false);
  const [menu, setMenu] = useState(false);
  const groups = NAV[user.role];
  const loc = useLocation();
  const [counts, reloadCounts] = useTeacherCounts(user.role === 'teacher' && user.status === 'active');
  useEffect(() => { reloadCounts(); }, [loc.pathname]); // eslint-disable-line react-hooks/exhaustive-deps
  const toast = useToast();

  // A voice call on an appeal rings wherever the user is in the app.
  useSocketEvent('call:incoming', (c) => {
    if (loc.pathname.endsWith(`/appeals/${c.appealId}`)) return;
    toast(`${c.from.name} is calling`, {
      body: 'About an exam appeal',
      duration: 20000,
      action: { label: 'Open appeal to answer', onClick: () => nav(`/${user.role}/appeals/${c.appealId}`) },
    });
  });

  const flat = groups.flatMap((g) => g.items).filter((i) => !i.to.endsWith('/account'));
  const initials = user.name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();

  const pill = (i, mobile = false) => {
    const n = i.badge ? counts[i.badge] : 0;
    return (
      <NavLink key={i.to} to={i.to} end={i.end} title={i.tip} onClick={() => setOpen(false)}
        className={({ isActive }) => `group relative flex shrink-0 items-center gap-2 rounded-full px-4 py-2.5 text-sm font-semibold transition ${
          isActive ? 'bg-white text-ink-900 shadow-sm' : mobile ? 'text-stone-200 hover:bg-white/10' : 'bg-white/[0.08] text-stone-300 hover:bg-white/15 hover:text-white'}`}>
        {({ isActive }) => (<>
          {isActive ? <span className="size-1.5 rounded-full bg-brand-500" /> : <i.icon className="size-4 opacity-70" />}
          {i.label}
          {n > 0 && <span className="grid min-w-5 place-items-center rounded-full bg-brand-300 px-1 text-[10px] font-bold text-ink-900">{n > 99 ? '99+' : n}</span>}
        </>)}
      </NavLink>
    );
  };

  return (
    <div className="min-h-screen bg-ink-900 p-1.5 sm:p-3">
      <header className="flex items-center gap-2 pb-1.5 sm:gap-3 sm:pb-3">
        {/* logo tab */}
        <NavLink to={`/${user.role}`} end className="flex items-center gap-3 rounded-[1.6rem] bg-paper py-2 pl-2.5 pr-5 transition hover:bg-white" title="Home">
          <span className="grid size-11 place-items-center rounded-full bg-ink-900"><img src="/logo-dark.png" alt="" className="size-8 object-contain" /></span>
          <span className="leading-tight">
            <span className="block text-[11px] font-medium text-stone-500">{user.role === 'teacher' ? 'Instructor' : 'Student'}{user.institution ? ` · ${user.institution}` : ''}</span>
            <span className="block font-display text-xl font-normal tracking-tight text-ink-900">Veritas</span>
          </span>
        </NavLink>

        <nav className="hidden min-w-0 flex-1 items-center gap-1.5 overflow-x-auto px-1 lg:flex" aria-label="Main">
          {flat.map((i) => pill(i))}
        </nav>

        <div className="ml-auto flex items-center gap-2">
          <NotificationBell />
          <div className="relative">
            <button onClick={() => setMenu((m) => !m)} className="grid size-11 place-items-center rounded-full bg-brand-300 text-sm font-bold text-ink-900 ring-2 ring-transparent transition hover:ring-white/40" title={user.name} aria-haspopup="menu" aria-expanded={menu}>
              {initials}
            </button>
            {menu && (
              <>
                <div className="fixed inset-0 z-40" onClick={() => setMenu(false)} />
                <div role="menu" className="rise absolute right-0 top-14 z-50 w-64 overflow-hidden rounded-3xl bg-card p-2 shadow-xl">
                  <div className="px-3 py-2">
                    <div className="truncate text-sm font-semibold">{user.name}</div>
                    <div className="truncate text-xs text-stone-500">{user.reg_no || user.email}</div>
                    {user.status === 'pending' && <div className="mt-1 text-[11px] font-semibold text-amber-700">Awaiting approval</div>}
                  </div>
                  <NavLink to={`/${user.role}/account`} onClick={() => setMenu(false)} className="flex items-center gap-2 rounded-2xl px-3 py-2 text-sm hover:bg-white"><UserCog className="size-4" /> Account</NavLink>
                  <button onClick={async () => { await logout(); nav('/'); }} className="flex w-full items-center gap-2 rounded-2xl px-3 py-2 text-left text-sm text-rose-600 hover:bg-white"><LogOut className="size-4" /> Sign out</button>
                </div>
              </>
            )}
          </div>
          <button className="grid size-11 place-items-center rounded-full bg-white/10 text-white lg:hidden" onClick={() => setOpen((o) => !o)} aria-label="Menu">{open ? <X className="size-5" /> : <Menu className="size-5" />}</button>
        </div>
      </header>

      {open && (
        <nav className="mb-2 flex flex-col gap-1 rounded-[1.6rem] bg-ink-800 p-2 lg:hidden" aria-label="Main">
          {flat.map((i) => pill(i, true))}
        </nav>
      )}

      <main className="min-h-[calc(100vh-5.5rem)] rounded-[1.6rem] bg-paper sm:rounded-[2rem]">
        <div className="mx-auto max-w-7xl px-4 py-7 sm:px-6 lg:px-10 lg:py-9">
          <Outlet />
        </div>
      </main>
    </div>
  );
}
