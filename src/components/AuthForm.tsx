'use client';
import { useState } from 'react';
import Link from 'next/link';
import { api } from '@/workspace/api';

function safeNext(n: string | null | undefined) {
  return n && n.startsWith('/') && !n.startsWith('//') ? n : '/dashboard';
}

export function AuthForm({ mode, next, available }: { mode: 'sign-in' | 'register'; next?: string; available: boolean }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState({ fullName: '', email: '', password: '' });
  const set = (k: keyof typeof fields) => (e: React.ChangeEvent<HTMLInputElement>) => setFields((f) => ({ ...f, [k]: e.target.value }));
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api(mode === 'register' ? '/api/auth/register' : '/api/auth/login', { method: 'POST', json: mode === 'register' ? fields : { email: fields.email, password: fields.password } });
      // A full navigation so server components pick up the new session.
      window.location.assign(safeNext(next));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.');
      setBusy(false);
    }
  };
  if (!available) {
    return (
      <div className="notice notice-warning">
        <strong>Accounts are unavailable on this deployment.</strong>
        The institutional service is not ready. Sign-in and saved runs are switched off until database setup and session configuration are complete. You can still use the formative demonstrations. See the <Link href="/status">deployment status</Link>.
      </div>
    );
  }
  return (
    <form className="stack-lg" onSubmit={submit} noValidate={false}>
      {mode === 'register' ? (
        <div className="field">
          <label htmlFor="fullName">Full name</label>
          <input id="fullName" className="input" autoComplete="name" required maxLength={120} value={fields.fullName} onChange={set('fullName')} />
        </div>
      ) : null}
      <div className="field">
        <label htmlFor="email">Email</label>
        <input id="email" className="input" type="email" autoComplete="email" required maxLength={254} value={fields.email} onChange={set('email')} />
      </div>
      <div className="field">
        <label htmlFor="password">Password</label>
        <input id="password" className="input" type="password" autoComplete={mode === 'register' ? 'new-password' : 'current-password'} required minLength={mode === 'register' ? 10 : 1} maxLength={200} value={fields.password} onChange={set('password')} aria-describedby={mode === 'register' ? 'pw-hint' : undefined} />
        {mode === 'register' ? (
          <span id="pw-hint" className="hint">
            At least 10 characters. A passphrase of several words works well.
          </span>
        ) : null}
      </div>
      {error ? (
        <p className="notice notice-critical small" role="alert">
          {error}
        </p>
      ) : null}
      <div className="row">
        <button className="btn btn-primary btn-lg" type="submit" disabled={busy}>
          {busy ? <span className="spinner" aria-hidden="true" /> : null}
          {mode === 'register' ? 'Create account' : 'Sign in'}
        </button>
        {mode === 'register' ? (
          <span className="small">
            Already registered? <Link href={`/sign-in${next ? `?next=${encodeURIComponent(next)}` : ''}`}>Sign in</Link>
          </span>
        ) : (
          <span className="small">
            New to PRAXIS? <Link href={`/register${next ? `?next=${encodeURIComponent(next)}` : ''}`}>Create an account</Link>
          </span>
        )}
      </div>
    </form>
  );
}
