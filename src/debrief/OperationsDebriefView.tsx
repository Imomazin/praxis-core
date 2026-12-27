/**
 * Operations debrief (server component): outcomes against targets, the
 * paired-world robustness analysis, suggested rubric scores with their
 * evidence, the weekly record and an open-loop branch tool.
 */
import Link from 'next/link';
import type { OperationsDebrief } from '@/engine/operations/debrief';
import type { OperationsLabConfig, OperationsLabState } from '@/engine/operations/lab';
import type { ScenarioMeta } from '@/engine/scenario';
import { OperationsBranch } from './OperationsBranch';

export type OperationsDebriefData = OperationsDebrief & {
  run: { id: string; title: string };
  meta: ScenarioMeta;
  config: OperationsLabConfig;
  state: OperationsLabState;
};

const integer = (v: number) => Math.round(v).toLocaleString('en-GB');
const money = (v: number) => (v < 0 ? '−£' : '£') + integer(Math.abs(v));
const percent = (v: number) => (v * 100).toFixed(1) + '%';
const QUADRANT: Record<string, string> = {
  'sound-and-successful': 'Sound and successful',
  'sound-but-unlucky': 'Sound but unlucky',
  fortunate: 'Fortunate',
  'needs-development': 'Needs development',
  'insufficient-evidence': 'Insufficient evidence',
};

export function OperationsDebriefView({ data }: { data: OperationsDebriefData }) {
  const { metrics: m, targets: t, luck: l } = data;
  const met = (ok: boolean) => (ok ? '✓ Met' : '✕ Missed');
  return (
    <div className="cmd lab-operations">
      <header className="cmd-strip">
        <div className="inner">
          <div className="cmd-title">
            <span className="cmd-eyebrow">
              <b>PRAXIS OPERATIONS</b> · Debrief · {data.meta.organisation}
            </span>
            <h1>Policy or luck?</h1>
          </div>
          <Link className="btn btn-ghost" href={`/runs/${data.run.id}`}>
            Back to the run
          </Link>
        </div>
      </header>
      <div className="cmd-body">
        <section className="panel stack" aria-labelledby="ops-out-h">
          <h2 id="ops-out-h" style={{ fontSize: 18 }}>Outcomes against the targets</h2>
          <div className="table-wrap" tabIndex={0} role="region" aria-label="Outcomes against targets (scrolls horizontally on narrow screens)">
            <table className="data">
              <caption className="sr-only">Whole-run outcomes against the scenario targets</caption>
              <thead>
                <tr>
                  <th scope="col">Measure</th>
                  <th scope="col" className="n">Result</th>
                  <th scope="col" className="n">Target</th>
                  <th scope="col">Status</th>
                </tr>
              </thead>
              <tbody>
                <tr><th scope="row">Immediate service</th><td className="n">{percent(m.service)}</td><td className="n">≥ {percent(t.service)}</td><td>{met(m.service >= t.service)}</td></tr>
                <tr><th scope="row">Operating outlay</th><td className="n">{money(m.totalCost)}</td><td className="n">≤ {money(t.cost)}</td><td>{met(m.totalCost <= t.cost)}</td></tr>
                <tr><th scope="row">Emissions (illustrative)</th><td className="n">{integer(m.carbon)} kg</td><td className="n">≤ {integer(t.carbon)} kg</td><td>{met(m.carbon <= t.carbon)}</td></tr>
                <tr><th scope="row">Cancelled units</th><td className="n">{integer(m.cancelled)}</td><td className="n">—</td><td>—</td></tr>
                <tr><th scope="row">Yield</th><td className="n">{percent(m.yield)}</td><td className="n">—</td><td>—</td></tr>
              </tbody>
            </table>
          </div>
        </section>

        <section className="panel stack" aria-labelledby="ops-luck-h">
          <h2 id="ops-luck-h" style={{ fontSize: 18 }}>Your decisions in {l.worlds} other worlds</h2>
          <p className="small">
            Your exact weekly decisions, with the same instructor events, were replayed in {l.worlds} other random worlds and scored 0–100 against the three targets.
            In your actual world they scored <b>{l.actualComposite.toFixed(0)}</b>, better than {percent(l.actualPercentile)} of the other worlds.
          </p>
          <div className="table-wrap" tabIndex={0} role="region" aria-label="Paired worlds (scrolls horizontally on narrow screens)">
            <table className="data">
              <caption className="sr-only">Composite outcome score across paired random worlds</caption>
              <thead>
                <tr>
                  <th scope="col">Policy</th>
                  <th scope="col" className="n">10th pct</th>
                  <th scope="col" className="n">Median</th>
                  <th scope="col" className="n">90th pct</th>
                  <th scope="col" className="n">All targets met</th>
                </tr>
              </thead>
              <tbody>
                <tr><th scope="row">Your decisions</th><td className="n">{l.yourPolicy.p10.toFixed(0)}</td><td className="n">{l.yourPolicy.p50.toFixed(0)}</td><td className="n">{l.yourPolicy.p90.toFixed(0)}</td><td className="n">{percent(l.yourTargetRate)}</td></tr>
                <tr><th scope="row">Scenario default policy</th><td className="n">{l.defaultPolicy.p10.toFixed(0)}</td><td className="n">{l.defaultPolicy.p50.toFixed(0)}</td><td className="n">{l.defaultPolicy.p90.toFixed(0)}</td><td className="n">{percent(l.defaultTargetRate)}</td></tr>
                <tr><th scope="row">Paired difference</th><td className="n">{l.pairedDifference.p10.toFixed(0)}</td><td className="n">{l.pairedDifference.p50.toFixed(0)}</td><td className="n">{l.pairedDifference.p90.toFixed(0)}</td><td className="n">—</td></tr>
              </tbody>
            </table>
          </div>
          <p className="tiny muted">Both policies face the same random worlds (common random numbers). These are distributions from the model, not real-world probabilities. Open-loop replay understates a policy that adapted well to events.</p>
        </section>

        <section className="panel stack" aria-labelledby="ops-assess-h">
          <h2 id="ops-assess-h" style={{ fontSize: 18 }}>Suggested assessment</h2>
          <p className="small">
            {QUADRANT[data.quality.quadrant]} · decision quality {data.quality.decisionQuality ?? '—'} / 100 · outcome quality {data.quality.outcomeQuality ?? '—'} / 100.
          </p>
          <div className="table-wrap" tabIndex={0} role="region" aria-label="Suggested assessment (scrolls horizontally on narrow screens)">
            <table className="data">
              <caption className="sr-only">Suggested rubric scores with evidence</caption>
              <thead>
                <tr>
                  <th scope="col">Dimension</th>
                  <th scope="col" className="n">Weight</th>
                  <th scope="col" className="n">Suggested score</th>
                  <th scope="col">Evidence</th>
                </tr>
              </thead>
              <tbody>
                {data.assessment.dimensions.map((d) => (
                  <tr key={d.id}>
                    <th scope="row">{d.label}</th>
                    <td className="n">{Math.round(d.weight * 100)}%</td>
                    <td className="n">{d.score ?? 'Needs evidence'}</td>
                    <td className="small">{d.evidence.join(' ')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ul className="tiny muted">{data.assessment.caveats.map((c) => <li key={c}>{c}</li>)}</ul>
        </section>

        <OperationsBranch runId={data.run.id} scenario={data.config.scenario} weeks={data.state.history.map((h) => ({ week: h.period, decision: h.decisions }))} />

        <section className="panel stack" aria-labelledby="ops-weeks-h">
          <h2 id="ops-weeks-h" style={{ fontSize: 18 }}>Week by week</h2>
          <div className="table-wrap" tabIndex={0} role="region" aria-label="Weekly record (scrolls horizontally on narrow screens)">
            <table className="data">
              <caption className="sr-only">Weekly outcomes and mechanism notes</caption>
              <thead>
                <tr>
                  <th scope="col">Week</th>
                  <th scope="col" className="n">Demand</th>
                  <th scope="col" className="n">Immediate</th>
                  <th scope="col" className="n">Backlog</th>
                  <th scope="col" className="n">Outlay</th>
                  <th scope="col">What happened</th>
                </tr>
              </thead>
              <tbody>
                {data.weeks.map((w) => (
                  <tr key={w.week}>
                    <th scope="row">{w.week}</th>
                    <td className="n">{integer(w.demand)}</td>
                    <td className="n">{integer(w.immediate)}</td>
                    <td className="n">{integer(w.backlog)}</td>
                    <td className="n">{money(w.totalCost)}</td>
                    <td className="small">
                      {[...w.injected.map((id) => `Instructor event: ${data.config.events.find((e) => e.id === id)?.title ?? id}.`), ...w.trace].join(' ') || '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
}
