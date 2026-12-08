import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { KeyRound, LogOut, UserRound } from 'lucide-react';
import { PageHeader, Field, useLoad, useToast, useConfirm } from '@veritas/ui';
import { api } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { FaceStatusCard } from './student/FaceEnroll.jsx';

export default function Account() {
  const { user, setUser, logout } = useAuth();
  const toast = useToast();
  const confirm = useConfirm();
  const nav = useNavigate();
  const [profile, setProfile] = useState({ name: user.name, institution: user.institution || '' });
  const [pw, setPw] = useState({ current: '', next: '', again: '' });
  const face = useLoad(() => (user.role === 'student' ? api.get('/me/face') : Promise.resolve(null)), [user.role]);

  const saveProfile = async (e) => {
    e.preventDefault();
    try {
      const d = await api.patch('/auth/me', profile);
      setUser(d.user);
      toast.success('Profile updated');
    } catch (err) {
      toast.error(err.message);
    }
  };
  const changePw = async (e) => {
    e.preventDefault();
    if (pw.next !== pw.again) return toast.error('New passwords don’t match');
    try {
      await api.post('/auth/me/password', { current: pw.current, next: pw.next });
      setPw({ current: '', next: '', again: '' });
      toast.success('Password changed — other devices were signed out');
    } catch (err) {
      toast.error(err.message);
    }
  };
  const logoutAll = async () => {
    if (!(await confirm({ title: 'Sign out everywhere?', body: 'You will be signed out on every device, including this one.', confirmLabel: 'Sign out everywhere' }))) return;
    await api.post('/auth/me/logout-all');
    await logout();
    nav('/login');
  };

  return (
    <>
      <PageHeader eyebrow="Settings" title="Your account" />
      <div className="grid max-w-5xl gap-6 lg:grid-cols-2">
        <form onSubmit={saveProfile} className="card space-y-4 p-5">
          <div className="flex items-center gap-2 font-bold"><UserRound className="size-4" /> Profile</div>
          <Field label="Name"><input className="input" value={profile.name} onChange={(e) => setProfile({ ...profile, name: e.target.value })} required minLength={2} /></Field>
          <Field label="Institution"><input className="input" value={profile.institution} onChange={(e) => setProfile({ ...profile, institution: e.target.value })} /></Field>
          <Field label="Email" hint="Contact an administrator to change your email"><input className="input bg-paper" value={user.email} disabled /></Field>
          {user.reg_no && <Field label="Registration no."><input className="input bg-paper font-mono" value={user.reg_no} disabled /></Field>}
          <div className="flex justify-end"><button className="btn-primary">Save</button></div>
        </form>
        <form onSubmit={changePw} className="card space-y-4 p-5">
          <div className="flex items-center gap-2 font-bold"><KeyRound className="size-4" /> Password</div>
          <Field label="Current password"><input className="input" type="password" autoComplete="current-password" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} required /></Field>
          <Field label="New password" hint="At least 8 characters with letters and numbers"><input className="input" type="password" autoComplete="new-password" value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} required minLength={8} /></Field>
          <Field label="Repeat new password"><input className="input" type="password" autoComplete="new-password" value={pw.again} onChange={(e) => setPw({ ...pw, again: e.target.value })} required /></Field>
          <div className="flex items-center justify-between">
            <button type="button" className="btn-ghost text-rose-700" onClick={logoutAll}><LogOut className="size-4" /> Sign out everywhere</button>
            <button className="btn-primary">Change password</button>
          </div>
        </form>
        {user.role === 'student' && face.data && (face.data.enrolled
          ? <div className="lg:col-span-2"><FaceStatusCard face={face.data} onRequest={face.reload} /></div>
          : <div className="card p-5 lg:col-span-2">No face enrolled yet. <a className="font-semibold text-brand-700" href="/student/face">Enroll now →</a></div>)}
      </div>
    </>
  );
}
