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

type CapstoneLens = CoreLens & {
  board: { confidence: number; band: string };
  projects: { id: string; name: string; status: string; reportedProgress: number; trueProgress: number; plannedBudget: number; trueCost: number; plannedQuarters: number; trueQuarters: number }[];
};
type OperationsLens = {
  pipeline: { source: string; units: number; arrival: number; ordered: number }[];
  condition: number;
  raw: number;
  stock: number;
  backlog: number;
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
      <LensBody lab={lab} lens={lens} />
    </details>
  );
}

function LensBody({ lab, lens }: { lab: string; lens: unknown }) {
  switch (lab) {
    case 'pi':
      return <PiLensView l={lens as PiLens} />;
    case 'core':
      return <CoreLensView l={lens as CoreLens} />;
    case 'capstone':
      return (
        <>
          <CoreLensView l={lens as CapstoneLens} />
          <CapstoneProjectsLens l={lens as CapstoneLens} />
        </>
      );
    case 'operations':
      return <OperationsLensView l={lens as OperationsLens} />;
    default:
      // An unknown lab shows nothing rather than another lab's lens.
      return <p className="small muted">No instructor lens is defined for this laboratory.</p>;
  }
}

function CapstoneProjectsLens({ l }: { l: CapstoneLens }) {
  const k = (v: number) => `£${Math.round(v / 1000).toLocaleString('en-GB')}k`;
  return (
    <div className="stack" style={{ marginTop: 12 }}>
      <p className="small">Board confidence: <b>{Math.round(l.board.confidence * 100)}</b> ({l.board.band})</p>
      {l.projects.length ? (
        <div className="table-wrap" tabIndex={0} role="region" aria-label="Initiatives, reported and true (scrolls horizontally on narrow screens)">
          <table className="data">
            <caption>Initiatives: reported against true</caption>
            <thead>
              <tr>
                <th scope="col">Initiative</th>
                <th scope="col">Status</th>
                <th scope="col" className="n">Reported</th>
                <th scope="col" className="n">True</th>
                <th scope="col" className="n">Budget / true cost</th>
                <th scope="col" className="n">Quarters planned / true</th>
              </tr>
            </thead>
            <tbody>
              {l.projects.map((x) => (
                <tr key={x.id}>
                  <th scope="row">{x.name}</th>
                  <td>{x.status}</td>
                  <td className="n">{p(x.reportedProgress)}</td>
                  <td className="n">{p(x.trueProgress)}</td>
                  <td className="n">{k(x.plannedBudget)} / {k(x.trueCost)}</td>
                  <td className="n">{x.plannedQuarters} / {x.trueQuarters}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="small muted">No initiatives approved yet.</p>
      )}
    </div>
  );
}

function OperationsLensView({ l }: { l: OperationsLens }) {
  return (
    <div className="grid-2" style={{ marginTop: 12 }}>
      <ul className="list-plain small stack">
        <li>Equipment condition: <b className="num">{p(l.condition)}</b></li>
        <li>Components on hand: <b className="num">{l.raw.toLocaleString('en-GB')}</b></li>
        <li>Finished stock: <b className="num">{l.stock.toLocaleString('en-GB')}</b></li>
        <li>Backlog: <b className="num">{l.backlog.toLocaleString('en-GB')}</b></li>
      </ul>
      <div className="table-wrap" tabIndex={0} role="region" aria-label="Inbound pipeline (scrolls horizontally on narrow screens)">
        <table className="data">
          <caption>Inbound pipeline</caption>
          <thead>
            <tr>
              <th scope="col">Source</th>
              <th scope="col" className="n">Units</th>
              <th scope="col" className="n">Ordered</th>
              <th scope="col" className="n">Due</th>
            </tr>
          </thead>
          <tbody>
            {l.pipeline.map((x, i) => (
              <tr key={i}>
                <th scope="row">{x.source}</th>
                <td className="n">{x.units.toLocaleString('en-GB')}</td>
                <td className="n">wk {x.ordered}</td>
                <td className="n">wk {x.arrival}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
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
