import { useState } from 'react';
import { PageHeader, ErrorBox, Pagination, Spinner, useLoad, useDebounced, fmtDateTime } from '@veritas/ui';
import { api } from '../api.js';

const LABELS = {
  'auth.login': 'Signed in', 'auth.login_failed': 'Failed sign-in', 'auth.register': 'Registered', 'auth.password_changed': 'Changed password',
  'admin.login': 'Admin signed in', 'admin.login_failed': 'Admin sign-in failed', 'admin.totp_enabled': 'Enabled 2FA', 'admin.created': 'Created admin', 'admin.deactivated': 'Deactivated admin',
  'user.approved': 'Approved instructor', 'user.suspended': 'Suspended user', 'user.reactivated': 'Reactivated user', 'user.deleted': 'Deleted user',
  'face.enrolled': 'Enrolled face', 'face.reset': 'Reset face', 'face.reenroll_requested': 'Requested re-enrollment', 'face.reenroll_approved': 'Approved re-enrollment', 'face.reenroll_rejected': 'Rejected re-enrollment',
  'identity.verified': 'Identity verified', 'identity.failed': 'Identity check failed', 'identity.bypassed': 'Started unverified', 'identity.mismatch': 'Identity mismatch in exam',
  'exam.published': 'Published exam', 'exam.closed': 'Closed exam', 'exam.deleted': 'Deleted exam', 'results.published': 'Published results',
  'attempt.terminated': 'Ended attempt', 'attempt.extended': 'Extended time', 'appeal.resolved': 'Resolved appeal',
};
export const actionLabel = (a) => LABELS[a] || a;

const GROUPS = [['', 'All actions'], ['auth', 'Sign-ins'], ['admin', 'Admin'], ['user', 'User management'], ['face', 'Face enrollment'], ['identity', 'Identity checks'], ['exam', 'Exams'], ['attempt', 'Attempts'], ['appeal', 'Appeals']];

export default function AuditLog() {
  const [action, setAction] = useState('');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const dq = useDebounced(q, 300);
  const { data, error, loading, reload } = useLoad(() => api.get(`/audit?${new URLSearchParams({ action, q: dq, page: String(page) })}`), [action, dq, page]);

  return (
    <>
      <PageHeader eyebrow="Accountability" title="Audit log" subtitle="Append-only record of security-relevant actions." />
      <div className="card mb-4 flex flex-wrap gap-3 p-3">
        <select className="input w-auto" value={action} onChange={(e) => { setAction(e.target.value); setPage(1); }}>
          {GROUPS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
        <input className="input max-w-sm" placeholder="Filter by actor" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
      </div>
      {error && <ErrorBox error={error} onRetry={reload} />}
      <div className="card overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="border-b border-line text-left text-xs uppercase tracking-wider text-stone-500"><tr><th className="px-4 py-3">When</th><th className="px-4 py-3">Action</th><th className="px-4 py-3">Actor</th><th className="px-4 py-3">Target</th><th className="px-4 py-3">Details</th><th className="px-4 py-3">IP</th></tr></thead>
          <tbody className="divide-y divide-line">
            {loading && !data && <tr><td colSpan={6} className="p-8 text-center"><Spinner /></td></tr>}
            {data?.logs.map((a) => (
              <tr key={a.id} className="align-top">
                <td className="whitespace-nowrap px-4 py-2.5 text-xs text-stone-600">{fmtDateTime(a.created_at)}</td>
                <td className={`px-4 py-2.5 font-semibold ${/failed|mismatch|suspended|deleted|bypassed/.test(a.action) ? 'text-rose-700' : ''}`}>{actionLabel(a.action)}</td>
                <td className="px-4 py-2.5 text-xs"><span className="chip mr-1 bg-paper-2 text-stone-600">{a.actor_type}</span>{a.actor_label}</td>
                <td className="px-4 py-2.5 text-xs text-stone-600">{a.target_type ? `${a.target_type} #${a.target_id}` : '—'}</td>
                <td className="max-w-xs px-4 py-2.5 font-mono text-[11px] text-stone-500">{a.meta ? JSON.stringify(a.meta) : ''}</td>
                <td className="px-4 py-2.5 font-mono text-[11px] text-stone-500">{a.ip}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {data && <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} />}
    </>
  );
}
