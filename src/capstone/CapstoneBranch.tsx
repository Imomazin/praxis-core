'use client';
/**
 * Debrief: change the board's choices in one quarter and replay the rest of
 * the campaign in the same world on the server (open loop). Available only
 * after the campaign ends, when the hidden truth has been revealed anyway.
 */
import { useState } from 'react';
import { api } from '@/workspace/api';
import type { CapstoneCounterfactual } from '@/engine/capstone/analysis';
import type { ProjectAction } from '@/engine/capstone/types';
import { money } from '@/lib/format';

export interface BranchQuarter {
  period: number;
  label: string;
  posture: string | null;
  propose: string[];
  running: { initiativeId: string; name: string; action: ProjectAction }[];
}

const ACTIONS: ProjectAction[] = ['continue', 'accelerate', 'pause', 'resume', 'cancel'];
const ACTION_LABEL: Record<ProjectAction, string> = { continue: 'Continue', accelerate: 'Accelerate', pause: 'Pause', resume: 'Resume', cancel: 'Cancel' };

export function CapstoneBranch({ runId, cur, quarters, initiatives, postures }: { runId: string; cur: string; quarters: BranchQuarter[]; initiatives: { id: string; name: string }[]; postures: { id: string; name: string }[] }) {
  const [period, setPeriod] = useState(1);
  const q = quarters[period - 1];
  const [posture, setPosture] = useState<string | null>(q?.posture ?? null);
  const [propose, setPropose] = useState<string[]>(q?.propose ?? []);
  const [actions, setActions] = useState<Record<string, ProjectAction>>(Object.fromEntries((q?.running ?? []).map((x) => [x.initiativeId, x.action])));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [r, setR] = useState<CapstoneCounterfactual | null>(null);
  if (!q) return null;
  const pick = (p: number) => {
    const x = quarters[p - 1];
    setPeriod(p);
    setPosture(x.posture);
    setPropose(x.propose);
    setActions(Object.fromEntries(x.running.map((y) => [y.initiativeId, y.action])));
    setR(null);
  };
  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      const out = await api<{ result: CapstoneCounterfactual }>(`/api/runs/${runId}/counterfactuals`, { method: 'POST', json: { fromPeriod: period, decisions: { posture, propose, initiatives: actions } } });
      setR(out.result);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The branch could not be run.');
    } finally {
      setBusy(false);
    }
  };
  const m = (v: number) => money(v, cur, { compact: true });
  const rows: [string, string, string][] = r
    ? [
        ['Cumulative net income', m(r.original.cumulativeNetIncome), m(r.branch.cumulativeNetIncome)],
        ['Cumulative economic profit', m(r.original.cumulativeEconomicProfit), m(r.branch.cumulativeEconomicProfit)],
        ['Closing cash', m(r.original.closingCash), m(r.branch.closingCash)],
        ['Board confidence at the end', String(Math.round(r.original.boardConfidence * 100)), String(Math.round(r.branch.boardConfidence * 100))],
        ['Programme spend', m(r.original.programmeSpend), m(r.branch.programmeSpend)],
        ['Initiatives completed', r.original.initiativesCompleted.join(', ') || 'None', r.branch.initiativesCompleted.join(', ') || 'None'],
      ]
    : [];
  return (
    <section className="panel stack" aria-labelledby="cap-branch-h">
      <h2 id="cap-branch-h" style={{ fontSize: 18 }}>Change one quarter’s board decisions</h2>
      <p className="small ink2">
        Pick a quarter, change the posture, the initiatives proposed or the action on a running initiative, and replay the rest of the campaign in the same world. Your operating decisions and later board choices are replayed unchanged (later actions follow the initiative, even if it started at a different time). This is an open-loop branch: it does not show how you would have adapted, and it describes the model, not real-world causality.
      </p>
      <label className="field" style={{ maxWidth: 260 }}>
        Quarter to change
        <select className="select" value={period} onChange={(e) => pick(Number(e.target.value))}>
          {quarters.map((x) => (
            <option key={x.period} value={x.period}>{x.label}</option>
          ))}
        </select>
      </label>
      <div className="grid-2">
        <label className="field">
          Strategic posture
          <select className="select" value={posture ?? ''} onChange={(e) => { setPosture(e.target.value || null); setR(null); }}>
            <option value="">Not committed</option>
            {postures.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
        <fieldset className="stack" style={{ gap: 4, border: 0, padding: 0, margin: 0 }}>
          <legend className="label">Initiatives proposed to the board</legend>
          {initiatives.map((i) => (
            <label key={i.id} className="small row" style={{ gap: 8 }}>
              <input type="checkbox" checked={propose.includes(i.id)} onChange={(e) => { setPropose(e.target.checked ? [...propose, i.id] : propose.filter((x) => x !== i.id)); setR(null); }} />
              {i.name}
            </label>
          ))}
        </fieldset>
      </div>
      {q.running.length ? (
        <div className="stack" style={{ gap: 6 }}>
          {q.running.map((x) => (
            <label key={x.initiativeId} className="field" style={{ maxWidth: 360 }}>
              {x.name}
              <select className="select" value={actions[x.initiativeId] ?? 'continue'} onChange={(e) => { setActions({ ...actions, [x.initiativeId]: e.target.value as ProjectAction }); setR(null); }}>
                {ACTIONS.map((a) => <option key={a} value={a}>{ACTION_LABEL[a]}</option>)}
              </select>
            </label>
          ))}
        </div>
      ) : (
        <p className="small muted">No initiatives were running at the start of this quarter.</p>
      )}
      <div>
        <button type="button" className="btn btn-lab" onClick={run} disabled={busy}>
          {busy ? <span className="spinner" aria-hidden="true" /> : null}Replay with this change
        </button>
      </div>
      {error ? <p className="small" role="alert">{error}</p> : null}
      {r ? (
        <div className="stack" role="status" style={{ gap: 8 }}>
          <div className="table-wrap" tabIndex={0} role="region" aria-label="Original against branch (scrolls horizontally on narrow screens)">
            <table className="data">
              <caption>Your campaign against the branch from {q.label}</caption>
              <thead>
                <tr><th scope="col">Measure</th><th scope="col" className="n">Your campaign</th><th scope="col" className="n">Branch</th></tr>
              </thead>
              <tbody>
                {rows.map(([k, a, b]) => (
                  <tr key={k}><th scope="row">{k}</th><td className="n">{a}</td><td className="n">{b}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
          <ul className="tiny muted">{r.notes.map((n) => <li key={n}>{n}</li>)}</ul>
        </div>
      ) : null}
    </section>
  );
}
