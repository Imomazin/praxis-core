/**
 * Capstone debrief: the reveal. Shown only after the campaign ends.
 * Server component: no interactivity needed beyond native disclosure.
 */
import Link from 'next/link';
import type { CapstoneDebrief } from '@/engine/capstone/debrief';
import type { CapstoneConfig, CapstoneState } from '@/engine/capstone/types';
import type { ScenarioMeta } from '@/engine/scenario';
import { money } from '@/lib/format';
import { CapstoneBranch, type BranchQuarter } from './CapstoneBranch';

export type CapstoneDebriefData = CapstoneDebrief & {
  run: { id: string; title: string };
  meta: ScenarioMeta;
  config: CapstoneConfig;
  state: CapstoneState;
};

export function CapstoneDebriefView({ data }: { data: CapstoneDebriefData }) {
  const cur = data.config.enterprise.currencySymbol;
  const m = (v: number) => money(v, cur, { compact: true });
  const s = data.state;
  const quarter = (p: number) => {
    const q0 = data.config.enterprise.startQuarter - 1 + (p - 1);
    return `Q${(q0 % 4) + 1} ${data.config.enterprise.startYear + Math.floor(q0 / 4)}`;
  };
  const initOf = (pid: string) => s.projects.find((p) => p.id === pid);
  const branchQuarters: BranchQuarter[] = s.history.map((h) => ({
    period: h.period,
    label: quarter(h.period),
    // Posture in force when the quarter was decided (the committed choice that quarter).
    posture: h.decisions.board.posture,
    propose: h.decisions.board.propose,
    running: Object.entries(h.decisions.board.projects).flatMap(([pid, action]) => {
      const p = initOf(pid);
      return p ? [{ initiativeId: p.initiativeId, name: p.name, action }] : [];
    }),
  }));
  return (
    <div className="cmd lab-capstone">
      <header className="cmd-strip">
        <div className="inner">
          <div className="cmd-title">
            <span className="cmd-eyebrow"><b>PRAXIS CAPSTONE</b> · Debrief · {data.meta.organisation}</span>
            <h1>What was really happening</h1>
          </div>
          <Link className="btn btn-ghost" href={`/runs/${data.run.id}`}>Back to the command centre</Link>
        </div>
      </header>
      <div className="cmd-body">
        <section className="panel stack" aria-labelledby="sum-h">
          <h2 id="sum-h" style={{ fontSize: 18 }}>Summary</h2>
          <ul className="small">{data.summary.map((x) => <li key={x}>{x}</li>)}</ul>
          <p className="tiny muted">Suggested scores are formative feedback from the simulation rules. They are not grades. Official marks require academic review and release.</p>
        </section>

        <section className="panel stack" aria-labelledby="prog-h">
          <h2 id="prog-h" style={{ fontSize: 18 }}>Programme reveal: business case, reports and truth</h2>
          {data.programmes.length === 0 ? <p className="small muted">No initiatives were approved.</p> : (
            <div className="cmd-scroll">
              <table className="cmd-table">
                <caption className="sr-only">Initiatives with planned and true figures</caption>
                <thead><tr><th scope="col">Initiative</th><th scope="col">Status</th><th scope="col">Business case</th><th scope="col">True cost</th><th scope="col">Spent</th><th scope="col">Quarters planned / true</th><th scope="col">Largest reporting gap</th><th scope="col">Audited</th></tr></thead>
                <tbody>
                  {data.programmes.map((p) => (
                    <tr key={p.id}>
                      <th scope="row">{p.name}</th>
                      <td>{p.status}{p.benefitScale !== null && p.benefitScale < 1 ? ' · late (benefits reduced)' : ''}</td>
                      <td className="num">{m(p.plannedBudget)}</td>
                      <td className="num">{m(p.trueCost)}{p.trueCost > p.plannedBudget * 1.1 ? ' ▲' : ''}</td>
                      <td className="num">{m(p.spent)}</td>
                      <td className="num">{p.plannedQuarters} / {p.trueQuarters}</td>
                      <td className="num">{Math.round(p.maxReportingGap)} pts</td>
                      <td>{p.audited ? '✓ Yes' : '✕ No'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="tiny muted">True cost is the full-scope cost at the pace originally planned. The reporting gap is reported minus true progress at quarter end.</p>
        </section>

        <section className="panel stack" aria-labelledby="intel-h">
          <h2 id="intel-h" style={{ fontSize: 18 }}>Intelligence reveal</h2>
          <p className="small ink2">{data.intelligence.investigated} item(s) investigated. {data.intelligence.rumours} rumour(s) received, {data.intelligence.rumoursInvestigated} investigated.</p>
          <ul className="cmd-inbox">
            {data.intelligence.items.map((i) => (
              <li key={i.id} className="cmd-msg" data-rel={i.reliability}>
                <div className="meta"><span className="cmd-tag">{i.kind}</span><span>{quarter(i.period)}</span><span>Reliability: {i.reliability}</span><span>{i.investigated ? '✓ Investigated' : 'Not investigated'}</span></div>
                <h3 style={{ fontSize: 14, margin: 0 }}>{i.title}</h3>
                {i.truth ? <p className="finding">{i.truth.replace(/(\d+\.\d+) leavers last quarter/g, (_, n: string) => `${Number(n).toFixed(1)} expected full-time-equivalent leavers last quarter`)}</p> : null}
              </li>
            ))}
          </ul>
        </section>

        <section className="panel stack" aria-labelledby="board-h">
          <h2 id="board-h" style={{ fontSize: 18 }}>The board, quarter by quarter</h2>
          <div className="cmd-scroll">
            <table className="cmd-table">
              <caption className="sr-only">Board confidence and reasons</caption>
              <thead><tr><th scope="col">Quarter</th><th scope="col">Confidence</th><th scope="col">Posture</th><th scope="col">Reasons</th></tr></thead>
              <tbody>
                {data.board.history.map((h) => (
                  <tr key={h.period}><th scope="row">{quarter(h.period)}</th><td className="num">{Math.round(h.confidence * 100)}</td><td>{h.posture ?? '—'}</td><td className="small">{h.reasons.join(' ')}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="panel stack" aria-labelledby="ass-h">
          <h2 id="ass-h" style={{ fontSize: 18 }}>Enterprise assessment (suggested)</h2>
          <p className="small ink2">Outcomes are benchmarked against the opening plan with no initiatives, under identical random conditions. Final cash {m(s.core.balances.cash)}; status {s.status}.</p>
          <div className="cmd-scroll">
            <table className="cmd-table">
              <caption className="sr-only">Assessment dimensions</caption>
              <thead><tr><th scope="col">Dimension</th><th scope="col">Suggested score</th><th scope="col">Evidence</th></tr></thead>
              <tbody>
                {data.assessment.dimensions.map((dm) => (
                  <tr key={dm.id}><th scope="row">{dm.label}</th><td className="num">{dm.score === null ? 'Needs evidence' : Math.round(dm.score)}</td><td className="small">{dm.evidence.join(' ')}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="tiny muted">Decision quality {data.quality.decisionQuality ?? '—'} / 100 · outcome quality {data.quality.outcomeQuality ?? '—'} / 100 (both suggested).</p>
        </section>
        <CapstoneBranch runId={data.run.id} cur={cur} quarters={branchQuarters} initiatives={data.config.initiatives.map((i) => ({ id: i.id, name: i.name }))} postures={data.config.postures.map((p) => ({ id: p.id, name: p.name }))} />
      </div>
    </div>
  );
}
