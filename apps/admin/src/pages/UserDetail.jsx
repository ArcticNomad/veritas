import { useNavigate, useParams } from 'react-router-dom';
import { UserCheck, Ban, RotateCcw, ScanFace, LogOut, Trash2 } from 'lucide-react';
import { PageHeader, PageLoader, ErrorBox, StatusBadge, useLoad, useToast, useConfirm, fmtDateTime, ago } from '@veritas/ui';
import { api, adminUrl } from '../api.js';
import { STATUS_CLS } from './Users.jsx';
import { actionLabel } from './AuditLog.jsx';

const RESULT_CLS = { match: 'text-emerald-700', mismatch: 'text-rose-700', no_face: 'text-amber-700', multiple_faces: 'text-rose-700' };

export default function UserDetail() {
  const { id } = useParams();
  const nav = useNavigate();
  const toast = useToast();
  const confirm = useConfirm();
  const { data, error, loading, reload } = useLoad(() => api.get(`/users/${id}`), [id]);
  if (loading && !data) return <PageLoader />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  const { user: u, face, courses, attempts, identity_checks: checks, reenroll_requests: requests, audit } = data;

  const act = async (path, opts, msg) => {
    try {
      await api.post(`/users/${u.id}/${path}`, opts || {});
      toast.success(msg);
      reload();
    } catch (e) {
      toast.error(e.message);
    }
  };
  const suspend = async () => {
    const reason = await confirm({ title: `Suspend ${u.name}?`, body: 'They are signed out everywhere immediately and cannot sign in until reactivated.', input: { label: 'Reason (recorded in the audit log)', multiline: true }, confirmLabel: 'Suspend', danger: true });
    if (reason !== null) act('suspend', { reason }, 'Account suspended');
  };
  const resetFace = async () => {
    const reason = await confirm({ title: 'Reset face enrollment?', body: 'Enrolled photos are deleted. The student must enroll again before their next exam.', input: { label: 'Reason' }, confirmLabel: 'Reset', danger: true });
    if (reason !== null) act('reset-face', { reason }, 'Face enrollment reset');
  };
  const del = async () => {
    const typed = await confirm({ title: `Delete ${u.name}?`, body: 'This permanently deletes the account, their attempts, flags, appeals and face data. Type their email to confirm.', input: { label: 'Email', required: true }, confirmLabel: 'Delete permanently', danger: true });
    if (typed === null) return;
    try {
      await fetch(adminUrl(`/users/${u.id}`), { method: 'DELETE', credentials: 'include', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'veritas' }, body: JSON.stringify({ confirm: typed }) })
        .then(async (r) => { if (!r.ok) throw new Error((await r.json()).error); });
      toast.success('User deleted');
      nav('/users');
    } catch (e) {
      toast.error(e.message);
    }
  };

  return (
    <>
      <PageHeader back={{ to: '/users', label: 'Users' }} eyebrow={u.role === 'teacher' ? 'Instructor' : `Student${u.reg_no ? ` · ${u.reg_no}` : ''}`} title={u.name}
        subtitle={`${u.email} · joined ${fmtDateTime(u.created_at)} · last sign-in ${u.last_login_at ? ago(u.last_login_at) : 'never'}`}
        actions={<>
          <span className={`chip capitalize ${STATUS_CLS[u.status]}`}>{u.status}</span>
          {u.status === 'pending' && <button className="btn-brand" onClick={() => act('approve', null, 'Instructor approved')}><UserCheck className="size-4" /> Approve</button>}
          {u.status === 'suspended' && <button className="btn-outline" onClick={() => act('reactivate', null, 'Account reactivated')}><RotateCcw className="size-4" /> Reactivate</button>}
          {u.status !== 'suspended' && <button className="btn-outline text-rose-700" onClick={suspend}><Ban className="size-4" /> Suspend</button>}
          <button className="btn-ghost" onClick={() => act('logout-all', null, 'All sessions revoked')} title="Sign out everywhere"><LogOut className="size-4" /></button>
          <button className="btn-ghost text-rose-700" onClick={del} title="Delete user"><Trash2 className="size-4" /></button>
        </>} />

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          {u.role === 'student' && (
            <div className="card p-5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 font-bold"><ScanFace className="size-4 text-brand-700" /> Face enrollment</div>
                {face && <button className="btn-outline btn-sm text-rose-700" onClick={resetFace}>Reset</button>}
              </div>
              {face ? (
                <>
                  {face.photos_viewable ? (
                    <div className="mt-3 flex gap-3">
                      {[...Array(face.photos)].map((_, i) => <img key={i} src={adminUrl(`/users/${u.id}/face/${i}`)} alt={`Enrolled ${i + 1}`} className="h-28 w-24 rounded-xl object-cover ring-1 ring-line" />)}
                    </div>
                  ) : (
                    <p className="mt-3 rounded-xl bg-paper-2 px-3 py-2 text-xs text-stone-600">For student privacy, enrolled photos are only viewable while the student has a pending re-enrollment request.</p>
                  )}
                  <div className="mt-2 text-xs text-stone-500">Enrolled {fmtDateTime(face.enrolled_at)} · detection quality {(face.quality * 100).toFixed(0)}% · {face.model}</div>
                </>
              ) : <p className="mt-2 text-sm text-stone-500">Not enrolled.</p>}
              {requests.length > 0 && (
                <div className="mt-4 border-t border-line pt-3 text-xs text-stone-600">
                  {requests.map((r) => <div key={r.id}>Re-enrollment request {fmtDateTime(r.created_at)} — <b>{r.status}</b>: “{r.reason}”</div>)}
                </div>
              )}
            </div>
          )}

          {checks.length > 0 && (
            <div className="card p-5">
              <div className="mb-3 font-bold">Identity checks</div>
              <div className="flex flex-wrap gap-3">
                {checks.map((c) => (
                  <figure key={c.id} className="w-28 text-center">
                    {c.has_photo
                      ? <img src={adminUrl(`/identity-checks/${c.id}/photo`)} alt="" className={`h-28 w-28 rounded-xl object-cover ring-2 ${c.result === 'match' ? 'ring-emerald-400' : 'ring-rose-400'}`} />
                      : <div className="grid h-28 w-28 place-items-center rounded-xl bg-paper-2 text-[10px] text-stone-400">not stored</div>}
                    <figcaption className="mt-1 text-[11px] leading-tight">
                      <span className={`font-bold ${RESULT_CLS[c.result]}`}>{c.result}</span>{c.distance != null && ` · ${c.distance.toFixed(2)}`}<br />
                      <span className="text-stone-500">{c.kind} · {c.exam_title || '—'}</span>
                    </figcaption>
                  </figure>
                ))}
              </div>
            </div>
          )}

          {attempts.length > 0 && (
            <div className="card overflow-x-auto">
              <div className="border-b border-line px-5 py-3 font-bold">Exam attempts</div>
              <table className="w-full text-sm">
                <tbody className="divide-y divide-line">
                  {attempts.map((a) => (
                    <tr key={a.id}>
                      <td className="px-5 py-2.5 font-semibold">{a.exam_title}</td>
                      <td className="px-3 py-2.5"><StatusBadge status={a.status} /></td>
                      <td className="px-3 py-2.5 text-xs">{a.identity_status === 'verified' ? <span className="text-emerald-700">ID verified</span> : a.identity_status === 'unverified' ? <span className="font-semibold text-rose-700">ID unverified</span> : '—'}</td>
                      <td className="px-3 py-2.5 text-xs text-stone-600">{a.flags} flags</td>
                      <td className="px-5 py-2.5 text-right text-xs text-stone-500">{fmtDateTime(a.started_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <aside className="space-y-6">
          <div className="card p-5">
            <div className="mb-2 font-bold">{u.role === 'teacher' ? 'Courses taught' : 'Enrolled courses'}</div>
            {courses.length === 0 ? <p className="text-sm text-stone-500">None.</p> : courses.map((c) => <div key={c.id} className="py-1 text-sm">{c.title} <span className="text-xs text-stone-500">{c.code}</span></div>)}
          </div>
          <div className="card p-5">
            <div className="mb-2 font-bold">Activity</div>
            <div className="max-h-96 space-y-2 overflow-auto">
              {audit.length === 0 && <p className="text-sm text-stone-500">Nothing recorded.</p>}
              {audit.map((a) => (
                <div key={a.id} className="text-xs"><b>{actionLabel(a.action)}</b> <span className="text-stone-500">· {ago(a.created_at)}{a.actor_type === 'admin' ? ` · by ${a.actor_label}` : ''}</span></div>
              ))}
            </div>
          </div>
        </aside>
      </div>
    </>
  );
}
