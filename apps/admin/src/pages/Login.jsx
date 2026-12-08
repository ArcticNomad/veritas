import { useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { ShieldCheck, Smartphone, KeyRound } from 'lucide-react';
import { Field, Logo, Spinner } from '@veritas/ui';
import { api } from '../api.js';
import { useAdmin } from '../context.jsx';

export default function Login() {
  const { admin, setAdmin } = useAdmin();
  const nav = useNavigate();
  const [stage, setStage] = useState('password'); // password | setup | totp
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [setup, setSetup] = useState(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  if (admin) return <Navigate to="/" replace />;

  const run = async (fn) => {
    setErr('');
    setBusy(true);
    try { await fn(); } catch (e) { setErr(e.message); } finally { setBusy(false); }
  };

  const submitPassword = (e) => {
    e.preventDefault();
    run(async () => {
      const d = await api.post('/auth/login', { email, password });
      if (d.next === 'setup') {
        setSetup(await api.post('/auth/totp/setup'));
        setStage('setup');
      } else setStage('totp');
    });
  };
  const submitCode = (e) => {
    e.preventDefault();
    run(async () => {
      const d = await api.post(stage === 'setup' ? '/auth/totp/enable' : '/auth/totp/verify', { code });
      setAdmin(d.admin);
      nav('/', { replace: true });
    });
  };

  return (
    <div className="grain grid min-h-screen place-items-center bg-ink-950 p-6">
      <div className="w-full max-w-md">
        <div className="mb-8 text-center"><Logo dark suffix="Admin" /></div>
        <div className="card p-7">
          {stage === 'password' && (
            <form onSubmit={submitPassword} className="space-y-4">
              <div className="flex items-center gap-2 font-bold"><KeyRound className="size-4 text-brand-700" /> Administrator sign in</div>
              <Field label="Email"><input className="input" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
              <Field label="Password"><input className="input" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
              {err && <div className="rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-700">{err}</div>}
              <button className="btn-primary w-full py-3" disabled={busy}>{busy ? <Spinner className="size-4 text-white" /> : 'Continue'}</button>
            </form>
          )}
          {stage === 'setup' && setup && (
            <form onSubmit={submitCode} className="space-y-4">
              <div className="flex items-center gap-2 font-bold"><ShieldCheck className="size-4 text-brand-700" /> Set up two-factor authentication</div>
              <p className="text-sm text-stone-600">Two-factor sign-in is required for administrators. Scan this code with Google Authenticator, Microsoft Authenticator, Authy or 1Password.</p>
              <img src={setup.qr} alt="Authenticator QR code" className="mx-auto size-48 rounded-xl ring-1 ring-line" />
              <details className="text-xs text-stone-500"><summary className="cursor-pointer">Can’t scan? Enter this key</summary><code className="mt-1 block break-all rounded bg-paper p-2 font-mono text-ink-900">{setup.secret}</code></details>
              <Field label="6-digit code from the app"><input className="input text-center font-mono text-xl tracking-[0.4em]" inputMode="numeric" autoComplete="one-time-code" maxLength={6} required value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} /></Field>
              {err && <div className="rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-700">{err}</div>}
              <button className="btn-brand w-full py-3" disabled={busy || code.length !== 6}>Enable & sign in</button>
            </form>
          )}
          {stage === 'totp' && (
            <form onSubmit={submitCode} className="space-y-4">
              <div className="flex items-center gap-2 font-bold"><Smartphone className="size-4 text-brand-700" /> Two-factor code</div>
              <p className="text-sm text-stone-600">Enter the 6-digit code from your authenticator app.</p>
              <input className="input text-center font-mono text-2xl tracking-[0.5em]" inputMode="numeric" autoComplete="one-time-code" autoFocus maxLength={6} required value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
              {err && <div className="rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-700">{err}</div>}
              <button className="btn-primary w-full py-3" disabled={busy || code.length !== 6}>Verify</button>
              <button type="button" className="w-full text-xs text-stone-500 underline" onClick={() => { setStage('password'); setCode(''); setErr(''); }}>Start over</button>
            </form>
          )}
        </div>
        <p className="mt-6 text-center text-xs text-stone-500">Restricted area. All actions are recorded in the audit log.</p>
      </div>
    </div>
  );
}
