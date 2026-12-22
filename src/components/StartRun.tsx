'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { api } from '@/workspace/api';
import { DIFFICULTY_LABEL } from '@/lib/format';

/** Starts a saved practice run (signed in) or points to the demonstration and account creation. */
export function StartRun({ scenarioKey, defaultDifficulty, signedIn, compact = false, demo = true, lab, available = true }: { scenarioKey: string; defaultDifficulty: string; signedIn: boolean; compact?: boolean; demo?: boolean; lab?: string; available?: boolean }) {
  const router = useRouter();
  const [difficulty, setDifficulty] = useState(defaultDifficulty);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!available) {
    return (
      <div className="stack" style={{ gap: 8 }}>
        {demo ? <Link className="btn btn-lab" href={`/demo/${scenarioKey}`}>Try the demonstration</Link> : lab === 'operations' ? <Link className="btn btn-lab" href="/labs/operations#operations-workspace">Try formative practice</Link> : null}
        <p className="small notice notice-warning" role="status">Saved play is temporarily unavailable. <Link href="/status">Check deployment status</Link>.</p>
      </div>
    );
  }
  if (!signedIn && !demo) {
    return (
      <div className="stack" style={{ gap: 8 }}>
        <div className="row">
          <Link className="btn btn-lab" href={`/sign-in?next=${encodeURIComponent(`/scenarios/${scenarioKey}`)}`}>
            Sign in to run it
          </Link>
          <Link className="btn btn-ghost" href={`/register?next=${encodeURIComponent(`/scenarios/${scenarioKey}`)}`}>
            Create an account
          </Link>
        </div>
        {lab === 'operations' ? (
          <p className="tiny muted">
            Saved runs, cohorts and debriefs need an account. For unsaved practice with no account, use the <Link href="/labs/operations">formative Operations laboratory</Link>.
          </p>
        ) : (
          <p className="tiny muted">There is no browser demonstration: its hidden state (true project costs, rumour findings) is kept on the server so it never reaches your browser.</p>
        )}
      </div>
    );
  }
  if (!signedIn) {
    return (
      <div className="row">
        <Link className="btn btn-lab" href={`/demo/${scenarioKey}`}>
          Try the demonstration
        </Link>
        <Link className="btn btn-ghost" href={`/register?next=${encodeURIComponent(`/scenarios/${scenarioKey}`)}`}>
          Create an account to save runs
        </Link>
      </div>
    );
  }
  const start = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ id: string }>('/api/runs', { method: 'POST', json: { scenarioKey, difficulty } });
      router.push(`/runs/${r.id}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The run could not be started.');
      setBusy(false);
    }
  };
  return (
    <div className="stack" style={{ gap: 8 }}>
      <div className="row">
        <label className="sr-only" htmlFor={`diff-${scenarioKey}`}>
          Difficulty
        </label>
        <select id={`diff-${scenarioKey}`} className="select" style={{ width: 'auto' }} value={difficulty} onChange={(e) => setDifficulty(e.target.value)}>
          {Object.entries(DIFFICULTY_LABEL).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
        <button type="button" className="btn btn-lab" onClick={start} disabled={busy}>
          {busy ? <span className="spinner" aria-hidden="true" /> : null}
          Start a saved practice run
        </button>
        {!compact && demo ? (
          <Link className="btn btn-ghost" href={`/demo/${scenarioKey}`}>
            Demonstration instead
          </Link>
        ) : null}
      </div>
      {error ? (
        <p className="small notice notice-critical" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
