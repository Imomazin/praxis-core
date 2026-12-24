'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { api } from '@/workspace/api';

export function JoinCohort() {
  const router = useRouter();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      const r = await api<{ cohortName?: string; name?: string }>('/api/cohorts/join', { method: 'POST', json: { joinCode: code } });
      setMsg({ kind: 'ok', text: `You have joined ${r.cohortName ?? r.name ?? 'the cohort'}.` });
      setCode('');
      router.refresh();
    } catch (err) {
      setMsg({ kind: 'err', text: err instanceof Error ? err.message : 'Could not join.' });
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className="stack" onSubmit={submit}>
      <div className="field">
        <label htmlFor="join">Join a cohort with a code</label>
        <div className="row">
          <input id="join" className="input mono" style={{ maxWidth: 180, textTransform: 'uppercase' }} required minLength={4} maxLength={20} value={code} onChange={(e) => setCode(e.target.value)} autoComplete="off" />
          <button className="btn" type="submit" disabled={busy}>
            {busy ? <span className="spinner" aria-hidden="true" /> : null}
            Join
          </button>
        </div>
        <span className="hint">Your instructor gives you this eight-character code.</span>
      </div>
      {msg ? (
        <p className={`small notice ${msg.kind === 'ok' ? 'notice-positive' : 'notice-critical'}`} role={msg.kind === 'err' ? 'alert' : 'status'}>
          {msg.text}
        </p>
      ) : null}
    </form>
  );
}

export function StartAssignment({ assignmentId, label = 'Start' }: { assignmentId: string; label?: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <span className="stack" style={{ gap: 4 }}>
      <button
        type="button"
        className="btn btn-sm btn-lab"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setError(null);
          try {
            const r = await api<{ id: string }>('/api/runs', { method: 'POST', json: { assignmentId } });
            router.push(`/runs/${r.id}`);
          } catch (e) {
            setError(e instanceof Error ? e.message : 'Could not start.');
            setBusy(false);
          }
        }}
      >
        {busy ? <span className="spinner" aria-hidden="true" /> : null}
        {label}
      </button>
      {error ? (
        <span className="tiny" role="alert" style={{ color: 'var(--crit)' }}>
          {error}
        </span>
      ) : null}
    </span>
  );
}
