import { StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Navigate, NavLink, Outlet, Route, Routes, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard, Users, ScanFace, BookOpen, FileText, ScrollText, ShieldCheck, LogOut, UserCog, Menu, X,
} from 'lucide-react';
import { ToastProvider, ConfirmProvider, Logo, PageLoader } from '@veritas/ui';
import './index.css';
import { AdminProvider, useAdmin } from './context.jsx';
import Login from './pages/Login.jsx';
import Overview from './pages/Overview.jsx';
import UsersPage from './pages/Users.jsx';
import UserDetail from './pages/UserDetail.jsx';
import FaceRequests from './pages/FaceRequests.jsx';
import { CoursesPage, ExamsPage } from './pages/Catalog.jsx';
import AuditLog from './pages/AuditLog.jsx';
import Admins from './pages/Admins.jsx';

const NAV = [
  { to: '/', label: 'Overview', icon: LayoutDashboard, end: true },
  { to: '/users', label: 'Users', icon: Users },
  { to: '/face-requests', label: 'Face requests', icon: ScanFace },
  { to: '/courses', label: 'Courses', icon: BookOpen },
  { to: '/exams', label: 'Exams', icon: FileText },
  { to: '/audit', label: 'Audit log', icon: ScrollText },
  { to: '/admins', label: 'Administrators', icon: ShieldCheck },
];

function Shell() {
  const { admin, logout } = useAdmin();
  const nav = useNavigate();
  const [open, setOpen] = useState(false);
  if (admin === undefined) return <PageLoader />;
  if (!admin) return <Navigate to="/login" replace />;

  const side = (
    <nav className="flex h-full flex-col">
      <div className="px-5 py-5"><Logo dark suffix="Admin" /></div>
      <div className="mt-2 flex flex-1 flex-col gap-1 px-3">
        {NAV.map((i) => (
          <NavLink key={i.to} to={i.to} end={i.end} onClick={() => setOpen(false)}
            className={({ isActive }) => `flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold transition ${isActive ? 'bg-brand-300 text-ink-900' : 'text-stone-300 hover:bg-white/5 hover:text-white'}`}>
            <i.icon className="size-4" /> {i.label}
          </NavLink>
        ))}
      </div>
      <div className="m-3 rounded-2xl bg-white/5 p-3">
        <div className="truncate text-sm font-semibold text-white">{admin.name}</div>
        <div className="truncate text-xs text-stone-400">{admin.email}</div>
        <div className="mt-3 flex gap-3">
          <NavLink to="/account" className="flex items-center gap-1 text-xs font-semibold text-stone-300 hover:text-white"><UserCog className="size-3.5" /> Account</NavLink>
          <button onClick={async () => { await logout(); nav('/login'); }} className="flex items-center gap-1 text-xs font-semibold text-stone-300 hover:text-white"><LogOut className="size-3.5" /> Sign out</button>
        </div>
      </div>
    </nav>
  );

  return (
    <div className="min-h-screen lg:pl-64">
      <aside className="grain fixed inset-y-0 left-0 hidden w-64 bg-ink-950 lg:block">{side}</aside>
      {open && (
        <div className="fixed inset-0 z-50 lg:hidden" onClick={() => setOpen(false)}>
          <div className="absolute inset-0 bg-black/40" />
          <aside className="grain absolute inset-y-0 left-0 w-64 bg-ink-950" onClick={(e) => e.stopPropagation()}>{side}</aside>
        </div>
      )}
      <header className="sticky top-0 z-40 flex h-14 items-center gap-3 border-b border-line bg-paper/85 px-4 backdrop-blur lg:hidden">
        <button onClick={() => setOpen((o) => !o)} aria-label="Menu">{open ? <X /> : <Menu />}</button>
        <Logo suffix="Admin" />
      </header>
      <main className="mx-auto max-w-7xl px-4 py-8 lg:px-8"><Outlet /></main>
    </div>
  );
}

function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route element={<Shell />}>
        <Route index element={<Overview />} />
        <Route path="users" element={<UsersPage />} />
        <Route path="users/:id" element={<UserDetail />} />
        <Route path="face-requests" element={<FaceRequests />} />
        <Route path="courses" element={<CoursesPage />} />
        <Route path="exams" element={<ExamsPage />} />
        <Route path="audit" element={<AuditLog />} />
        <Route path="admins" element={<Admins />} />
        <Route path="account" element={<Admins account />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <BrowserRouter>
      <AdminProvider>
        <ToastProvider>
          <ConfirmProvider>
            <App />
          </ConfirmProvider>
        </ToastProvider>
      </AdminProvider>
    </BrowserRouter>
  </StrictMode>,
);
