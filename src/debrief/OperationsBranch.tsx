'use client';
import { useState } from 'react';
import { api } from '@/workspace/api';
import { Controls } from '@/operations/OperationsLab';
import type { OperationsDecision, OperationsScenario } from '@/engine/operations/model';
import type { operationsCounterfactual } from '@/engine/operations/lab';

type Result = ReturnType<typeof operationsCounterfactual>;
const integer = (v: number) => Math.round(v).toLocaleString('en-GB');
const money = (v: number) => (v < 0 ? '−£' : '£') + integer(Math.abs(v));
const percent = (v: number) => (v * 100).toFixed(1) + '%';

/** Change one week's decision and replay the rest of the run unchanged (open loop), on the server. */
export function OperationsBranch({ runId, scenario, weeks }: { runId: string; scenario: OperationsScenario; weeks: { week: number; decision: OperationsDecision }[] }) {
  const [week, setWeek] = useState(1);
  const [d, setD] = useState<OperationsDecision>(weeks[0]?.decision);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [r, setR] = useState<{ result: Result } | null>(null);
  const pick = (w: number) => {
    setWeek(w);
    setD(weeks[w - 1].decision);
    setR(null);
  };
  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      setR(await api<{ result: Result }>(`/api/runs/${runId}/counterfactuals`, { method: 'POST', json: { fromPeriod: week, decisions: d } }));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The branch could not be run.');
    } finally {
      setBusy(false);
    }
  };
  if (!weeks.length) return null;
  const rows = r
    ? [
        ['Immediate service', percent(r.result.original.service), percent(r.result.branch.service)],
        ['Operating outlay', money(r.result.original.totalCost), money(r.result.branch.totalCost)],
        ['Emissions (kg)', integer(r.result.original.carbon), integer(r.result.branch.carbon)],
        ['Cancelled units', integer(r.result.original.cancelled), integer(r.result.branch.cancelled)],
        ['Ending backlog', integer(r.result.original.backlog), integer(r.result.branch.backlog)],
      ]
    : [];
  return (
    <section className="panel stack" aria-labelledby="ops-branch-h">
      <h2 id="ops-branch-h" style={{ fontSize: 18 }}>Change one week</h2>
      <p className="small ink2">Pick a week, change that week’s decision and replay the rest of your run unchanged in the same world. This is an open-loop branch: it does not show how you might have adapted afterwards, and it describes the model, not real-world causality.</p>
      <label className="field" style={{ maxWidth: 240 }}>
        Week to change
        <select className="select" value={week} onChange={(e) => pick(Number(e.target.value))}>
          {weeks.map((w) => (
            <option key={w.week} value={w.week}>
              Week {w.week}
            </option>
          ))}
        </select>
      </label>
      <Controls scenario={scenario} value={d} onChange={(x) => { setD(x); setR(null); }} />
      <div className="row">
        <button type="button" className="btn btn-lab" onClick={run} disabled={busy}>
          {busy ? <span className="spinner" aria-hidden="true" /> : null}
          Replay with this change
        </button>
      </div>
      {error ? <p className="small notice notice-critical" role="alert">{error}</p> : null}
      {r ? (
        <div className="table-wrap" tabIndex={0} role="region" aria-label="Branch comparison (scrolls horizontally on narrow screens)" aria-live="polite">
          <table className="data">
            <caption className="sr-only">Original run against the branch that changes week {week}</caption>
            <thead>
              <tr>
                <th scope="col">Measure</th>
                <th scope="col" className="n">Your run</th>
                <th scope="col" className="n">Branch</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(([k, a, b]) => (
                <tr key={k}>
                  <th scope="row">{k}</th>
                  <td className="n">{a}</td>
                  <td className="n">{b}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </section>
  );
}
