import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Search, ScanFace } from 'lucide-react';
import { PageHeader, ErrorBox, Pagination, Avatar, Spinner, useLoad, useDebounced, fmtDate, ago } from '@veritas/ui';
import { api } from '../api.js';

export const STATUS_CLS = {
  active: 'bg-emerald-50 text-emerald-700',
  pending: 'bg-amber-100 text-amber-800',
  suspended: 'bg-rose-100 text-rose-800',
};

export default function UsersPage() {
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState(params.get('q') || '');
  const role = params.get('role') || '';
  const status = params.get('status') || '';
  const page = Number(params.get('page') || 1);
  const dq = useDebounced(q, 300);
  const set = (k, v) => {
    const p = new URLSearchParams(params);
    if (v) p.set(k, v); else p.delete(k);
    if (k !== 'page') p.delete('page');
    setParams(p);
  };
  const { data, error, loading, reload } = useLoad(
    () => api.get(`/users?${new URLSearchParams({ q: dq, role, status, page: String(page) })}`),
    [dq, role, status, page],
  );

  return (
    <>
      <PageHeader eyebrow="Administration" title="Users" subtitle="Approve instructors, suspend accounts, reset face enrollment." />
      <div className="card mb-4 flex flex-wrap items-center gap-3 p-3">
        <label className="relative min-w-60 flex-1">
          <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-stone-400" />
          <input className="input pl-9" placeholder="Search name, email or registration no." value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
        <select className="input w-auto" value={role} onChange={(e) => set('role', e.target.value)}>
          <option value="">All roles</option><option value="student">Students</option><option value="teacher">Instructors</option>
        </select>
        <select className="input w-auto" value={status} onChange={(e) => set('status', e.target.value)}>
          <option value="">Any status</option><option value="active">Active</option><option value="pending">Pending approval</option><option value="suspended">Suspended</option>
        </select>
      </div>
      {error && <ErrorBox error={error} onRetry={reload} />}
      <div className="card overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="border-b border-line text-left text-xs uppercase tracking-wider text-stone-500">
            <tr><th className="px-4 py-3">User</th><th className="px-4 py-3">Role</th><th className="px-4 py-3">Status</th><th className="px-4 py-3">Face</th><th className="px-4 py-3">Joined</th><th className="px-4 py-3">Last sign-in</th></tr>
          </thead>
          <tbody className="divide-y divide-line">
            {loading && !data && <tr><td colSpan={6} className="p-8 text-center"><Spinner /></td></tr>}
            {data?.users.map((u) => (
              <tr key={u.id} className="hover:bg-paper">
                <td className="px-4 py-3">
                  <Link to={`/users/${u.id}`} className="flex items-center gap-3">
                    <Avatar name={u.name} />
                    <span className="min-w-0"><span className="block truncate font-semibold hover:text-brand-700">{u.name}</span><span className="block truncate text-xs text-stone-500">{u.email}{u.reg_no && ` · ${u.reg_no}`}</span></span>
                  </Link>
                </td>
                <td className="px-4 py-3 capitalize">{u.role === 'teacher' ? 'Instructor' : 'Student'}</td>
                <td className="px-4 py-3"><span className={`chip capitalize ${STATUS_CLS[u.status]}`}>{u.status}</span></td>
                <td className="px-4 py-3">{u.role === 'student' ? (u.face_enrolled_at ? <span className="chip bg-brand-100 text-brand-800"><ScanFace className="size-3" /> enrolled</span> : <span className="text-xs text-stone-400">not enrolled</span>) : '—'}</td>
                <td className="px-4 py-3 text-xs text-stone-600">{fmtDate(u.created_at)}</td>
                <td className="px-4 py-3 text-xs text-stone-600">{u.last_login_at ? ago(u.last_login_at) : '—'}</td>
              </tr>
            ))}
            {data && data.users.length === 0 && <tr><td colSpan={6} className="p-8 text-center text-stone-500">No users match.</td></tr>}
          </tbody>
        </table>
      </div>
      {data && <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={(p) => set('page', String(p))} />}
    </>
  );
}
