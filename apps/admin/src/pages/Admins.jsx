import { useState } from 'react';
import { ShieldCheck, Plus, KeyRound } from 'lucide-react';
import { PageHeader, PageLoader, ErrorBox, Modal, Field, useLoad, useToast, useConfirm, ago } from '@veritas/ui';
import { api } from '../api.js';
import { useAdmin } from '../context.jsx';

function ChangePassword() {
  const toast = useToast();
  const [f, setF] = useState({ current: '', next: '', code: '' });
  const submit = async (e) => {
    e.preventDefault();
    try {
      await api.post('/auth/password', f);
      setF({ current: '', next: '', code: '' });
      toast.success('Password changed — other admin sessions were signed out');
    } catch (err) {
      toast.error(err.message);
    }
  };
  return (
    <form onSubmit={submit} className="card max-w-md space-y-4 p-5">
      <div className="flex items-center gap-2 font-bold"><KeyRound className="size-4" /> Change password</div>
      <Field label="Current password"><input className="input" type="password" value={f.current} onChange={(e) => setF({ ...f, current: e.target.value })} required /></Field>
      <Field label="New password" hint="At least 12 characters"><input className="input" type="password" minLength={12} value={f.next} onChange={(e) => setF({ ...f, next: e.target.value })} required /></Field>
      <Field label="Authenticator code"><input className="input font-mono tracking-widest" inputMode="numeric" maxLength={6} value={f.code} onChange={(e) => setF({ ...f, code: e.target.value.replace(/\D/g, '') })} required /></Field>
      <div className="flex justify-end"><button className="btn-primary">Change password</button></div>
    </form>
  );
}

export default function Admins({ account = false }) {
  const { admin } = useAdmin();
  const toast = useToast();
  const confirm = useConfirm();
  const { data, error, loading, reload } = useLoad(() => api.get('/admins').then((d) => d.admins));
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ name: '', email: '', password: '' });

  if (account) {
    return (
      <>
        <PageHeader eyebrow="Settings" title="Your admin account" subtitle={`${admin.email} · two-factor ${admin.totp_enabled ? 'enabled' : 'not set up'}`} />
        <ChangePassword />
      </>
    );
  }
  if (loading && !data) return <PageLoader />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;

  const create = async (e) => {
    e.preventDefault();
    try {
      await api.post('/admins', form);
      toast.success('Administrator created — they will set up 2FA at first sign-in');
      setOpen(false);
      setForm({ name: '', email: '', password: '' });
      reload();
    } catch (err) {
      toast.error(err.message);
    }
  };
  const deactivate = async (a) => {
    if (!(await confirm({ title: `Deactivate ${a.name}?`, body: 'They are signed out immediately and can no longer sign in.', confirmLabel: 'Deactivate', danger: true }))) return;
    try {
      await api.post(`/admins/${a.id}/deactivate`);
      reload();
    } catch (err) {
      toast.error(err.message);
    }
  };

  return (
    <>
      <PageHeader eyebrow="Administration" title="Administrators" actions={<button className="btn-primary" onClick={() => setOpen(true)}><Plus className="size-4" /> New admin</button>} />
      <div className="card divide-y divide-line">
        {data.map((a) => (
          <div key={a.id} className="flex flex-wrap items-center gap-4 px-5 py-3">
            <div className="min-w-0 flex-1"><div className="font-semibold">{a.name}{a.id === admin.id && <span className="ml-2 text-xs text-stone-500">(you)</span>}</div><div className="text-xs text-stone-500">{a.email}</div></div>
            <span className={`chip ${a.totp_enabled ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-100 text-amber-800'}`}><ShieldCheck className="size-3" />{a.totp_enabled ? '2FA on' : '2FA pending'}</span>
            <span className="text-xs text-stone-500">{a.last_login_at ? `last sign-in ${ago(a.last_login_at)}` : 'never signed in'}</span>
            {a.active ? (a.id !== admin.id && <button className="btn-ghost btn-sm text-rose-700" onClick={() => deactivate(a)}>Deactivate</button>) : <span className="chip bg-stone-200 text-stone-700">inactive</span>}
          </div>
        ))}
      </div>
      <Modal open={open} onClose={() => setOpen(false)} title="New administrator"
        footer={<><button className="btn-ghost" onClick={() => setOpen(false)}>Cancel</button><button form="new-admin" className="btn-primary">Create</button></>}>
        <form id="new-admin" onSubmit={create} className="space-y-4">
          <Field label="Name"><input className="input" required minLength={2} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
          <Field label="Email"><input className="input" type="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></Field>
          <Field label="Temporary password" hint="At least 12 characters. Share it securely; they set up 2FA at first sign-in."><input className="input" type="password" minLength={12} required value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} /></Field>
        </form>
      </Modal>
    </>
  );
}
