/**
 * Facilitator-only panel: the hidden position behind a participant's view,
 * for monitoring and coaching. Rendered only when the server granted
 * facilitator access to the run.
 */
type PiLens = {
  trueStatus: 'green' | 'amber' | 'red' | null;
  trueFinishWeek: number | null;
  progressGap: { id: string; name: string; reported: number; true: number }[];
  credibilityDebt: number;
  threats: { id: string; name: string; level: number; identified: boolean; materialised: boolean }[];
};
type CoreLens = {
  competitors: { id: string; name: string; lastShare: number; posture: string }[];
  economy: { demandIndex: number; commodityIndex: number; interestRate: number; wageIndex: number };
};

const RAG = { green: '✓ Green', amber: '! Amber', red: '✕ Red' } as const;
const p = (v: number) => `${Math.round(v * 100)}%`;

export function InstructorLens({ lab, lens, runTitle }: { lab: string; lens: unknown; runTitle: string }) {
  if (!lens) return null;
  return (
    <details className="panel disclosure" open>
      <summary>
        <span className="kicker">Instructor lens</span> <b>Hidden position behind “{runTitle}”</b> <span className="tiny muted">Participants cannot see this.</span>
      </summary>
      {lab === 'pi' ? <PiLensView l={lens as PiLens} /> : <CoreLensView l={lens as CoreLens} />}
    </details>
  );
}

function PiLensView({ l }: { l: PiLens }) {
  const gaps = l.progressGap.filter((g) => g.reported > 0 || g.true > 0);
  return (
    <div className="grid-2" style={{ marginTop: 12 }}>
      <div className="stack">
        <p className="small">
          True status: <b>{l.trueStatus ? RAG[l.trueStatus] : 'not yet assessed'}</b> · true forecast finish: <b>{l.trueFinishWeek !== null ? `week ${Math.round(l.trueFinishWeek)}` : '—'}</b> · credibility debt: <b>{l.credibilityDebt.toFixed(2)}</b>
        </p>
        <div className="table-wrap" tabIndex={0} role="region" aria-label="Table (scrolls horizontally on narrow screens)">
          <table className="data">
            <caption>Reported against true progress</caption>
            <thead>
              <tr>
                <th scope="col">Activity</th>
                <th scope="col" className="n">Reported</th>
                <th scope="col" className="n">True</th>
              </tr>
            </thead>
            <tbody>
              {gaps.map((g) => (
                <tr key={g.id}>
                  <th scope="row">{g.name}</th>
                  <td className="n">{p(g.reported)}</td>
                  <td className="n">{p(g.true)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <div className="table-wrap" tabIndex={0} role="region" aria-label="Table (scrolls horizontally on narrow screens)">
        <table className="data">
          <caption>Threats (latent level)</caption>
          <thead>
            <tr>
              <th scope="col">Threat</th>
              <th scope="col" className="n">Level</th>
              <th scope="col">Known to participant</th>
            </tr>
          </thead>
          <tbody>
            {l.threats.map((t) => (
              <tr key={t.id}>
                <th scope="row">{t.name}</th>
                <td className="n">{p(t.level)}</td>
                <td>{t.materialised ? '✕ Materialised' : t.identified ? '✓ Identified' : 'No'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function CoreLensView({ l }: { l: CoreLens }) {
  return (
    <div className="grid-2" style={{ marginTop: 12 }}>
      <div className="table-wrap" tabIndex={0} role="region" aria-label="Table (scrolls horizontally on narrow screens)">
        <table className="data">
          <caption>Competitors (true share last quarter)</caption>
          <thead>
            <tr>
              <th scope="col">Firm</th>
              <th scope="col" className="n">Share</th>
              <th scope="col">Posture</th>
            </tr>
          </thead>
          <tbody>
            {l.competitors.map((c) => (
              <tr key={c.id}>
                <th scope="row">{c.name}</th>
                <td className="n">{p(c.lastShare)}</td>
                <td className="small">{c.posture}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="list-plain small stack">
        <li>Demand index: <b className="num">{l.economy.demandIndex.toFixed(2)}</b></li>
        <li>Commodity index: <b className="num">{l.economy.commodityIndex.toFixed(2)}</b></li>
        <li>Base interest rate: <b className="num">{(l.economy.interestRate * 100).toFixed(1)}%</b> a year</li>
        <li>Wage index: <b className="num">{l.economy.wageIndex.toFixed(2)}</b></li>
      </ul>
    </div>
  );
}
