import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { GraduationCap, Presentation } from 'lucide-react';
import { useAuth } from '../lib/auth.jsx';
import { Field, Logo, Spinner } from '@veritas/ui';

function Shell({ title, subtitle, children, footer }) {
  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      <div className="grain relative hidden flex-col justify-between overflow-hidden bg-ink-900 p-12 text-white lg:flex">
        <div className="pointer-events-none absolute -bottom-40 -right-20 size-[30rem] rounded-full bg-brand-500/20 blur-3xl" />
        <Link to="/"><Logo dark /></Link>
        <div>
          <p className="font-display text-5xl leading-tight">“A flag is a question,<br /><em className="text-brand-300">not a verdict.</em>”</p>
          <p className="mt-4 max-w-md text-stone-400">Transparent, appealable, privacy-first exam proctoring.</p>
        </div>
        <div className="text-xs text-stone-500">COMSATS University Islamabad · Lahore Campus</div>
      </div>
      <div className="flex items-center justify-center p-6">
        <div className="w-full max-w-md">
          <Link to="/" className="mb-10 inline-block lg:hidden"><Logo /></Link>
          <h1 className="font-display text-4xl">{title}</h1>
          <p className="mt-1 text-sm text-stone-600">{subtitle}</p>
          <div className="mt-8">{children}</div>
          <div className="mt-6 text-sm text-stone-600">{footer}</div>
        </div>
      </div>
    </div>
  );
}

export function Login() {
  const { login } = useAuth();
  const nav = useNavigate();
  const [params] = useSearchParams();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setErr('');
    setBusy(true);
    try {
      const u = await login(email, password);
      const next = params.get('next');
      nav(next && next.startsWith(`/${u.role}`) ? next : `/${u.role}`, { replace: true });
    } catch (e2) {
      setErr(e2.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Shell title="Welcome back" subtitle="Sign in to your Veritas account." footer={<>New here? <Link className="font-semibold text-brand-700" to="/register">Create an account</Link></>}>
      <form onSubmit={submit} className="space-y-4">
        <Field label="Email"><input className="input" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
        <Field label="Password"><input className="input" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
        {err && <div className="rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-700">{err}</div>}
        <button className="btn-primary w-full py-3" disabled={busy}>{busy ? <Spinner className="size-4 text-white" /> : 'Sign in'}</button>
      </form>
      <div className="mt-6 rounded-xl border border-dashed border-line p-3 text-xs text-stone-500">
        Demo: <button className="font-mono text-ink-800 underline" onClick={() => { setEmail('teacher@veritas.test'); setPassword('password123'); }}>teacher@veritas.test</button>{' · '}
        <button className="font-mono text-ink-800 underline" onClick={() => { setEmail('student@veritas.test'); setPassword('password123'); }}>student@veritas.test</button> — password123
      </div>
    </Shell>
  );
}

export function Register() {
  const { register } = useAuth();
  const nav = useNavigate();
  const [params] = useSearchParams();
  const [form, setForm] = useState({ name: '', email: '', password: '', reg_no: '', institution: 'COMSATS University Islamabad, Lahore', role: params.get('role') === 'teacher' ? 'teacher' : 'student' });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const submit = async (e) => {
    e.preventDefault();
    setErr('');
    setBusy(true);
    try {
      const u = await register(form);
      nav(u.role === 'student' ? '/student/face' : '/teacher', { replace: true });
    } catch (e2) {
      setErr(e2.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Shell title="Create your account" subtitle="Instructors publish exams. Students take them." footer={<>Already registered? <Link className="font-semibold text-brand-700" to="/login">Sign in</Link></>}>
      <form onSubmit={submit} className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          {[['student', 'Student', GraduationCap], ['teacher', 'Instructor', Presentation]].map(([v, l, Icon]) => (
            <button type="button" key={v} onClick={() => setForm((f) => ({ ...f, role: v }))}
              className={`flex items-center gap-3 rounded-xl border p-3 text-left text-sm font-semibold transition ${form.role === v ? 'border-ink-900 bg-ink-900 text-white' : 'border-line bg-white hover:bg-paper-2'}`}>
              <Icon className="size-5" /> {l}
            </button>
          ))}
        </div>
        <Field label="Full name"><input className="input" required minLength={2} value={form.name} onChange={set('name')} /></Field>
        <Field label="Email"><input className="input" type="email" required value={form.email} onChange={set('email')} /></Field>
        {form.role === 'student' && <Field label="Registration number" hint="As on your student card, e.g. FA23-BCS-096"><input className="input font-mono uppercase" required minLength={3} value={form.reg_no} onChange={set('reg_no')} placeholder="FA23-BCS-096" /></Field>}
        <Field label="Password" hint="At least 8 characters, letters and numbers"><input className="input" type="password" autoComplete="new-password" required minLength={8} value={form.password} onChange={set('password')} /></Field>
        <Field label="Institution"><input className="input" value={form.institution} onChange={set('institution')} /></Field>
        {form.role === 'student' && <p className="text-xs text-stone-500">Next, you’ll enroll your face with your webcam — it’s used to confirm your identity when you start an exam.</p>}
        {form.role === 'teacher' && <p className="text-xs text-stone-500">Instructor accounts are activated by an administrator before you can publish exams.</p>}
        {err && <div className="rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-700">{err}</div>}
        <button className="btn-primary w-full py-3" disabled={busy}>{busy ? <Spinner className="size-4 text-white" /> : 'Create account'}</button>
      </form>
    </Shell>
  );
}
