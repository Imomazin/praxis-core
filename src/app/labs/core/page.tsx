import type { Metadata } from 'next';
import Link from 'next/link';
import { CATALOGUE } from '@/engine/registry';
import { currentActor } from '@/server/actor';
import { health } from '@/server/health';
import { LabHero } from '@/components/LabHero';
import { ScenarioList } from '@/components/ScenarioList';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'PRAXIS CORE · enterprise management laboratory' };

const AREAS = [
  ['Market', 'Segments choose between you, competitors and not buying at all. Price, quality, awareness, reach, service and credit terms all matter, differently by segment.'],
  ['Competitors', 'Rivals with their own strategies react to your moves. You see their prices and estimated shares, not their intentions.'],
  ['Operations', 'Capacity, condition, overtime and process capability. Neglect is cheap this quarter and expensive later.'],
  ['Supply', 'Suppliers with lead times, prices and reliability you can only observe. Safety stock buffers disruption and ties up cash.'],
  ['People', 'Hiring lags, onboarding, pay, training, workload and engagement. Turnover follows how you treat the people who stay.'],
  ['Innovation', 'Incremental improvement against uncertain exploration. Spending does not guarantee a breakthrough.'],
  ['Finance', 'A double-entry ledger produces the income statement, balance sheet and cash flow. Run short of cash and the revolver, then emergency lenders, step in at a price.'],
];

export default async function CoreLab() {
  const [actor, { ready }] = await Promise.all([currentActor(), health()]);
  const signedIn = Boolean(actor);
  const entries = CATALOGUE.filter((e) => e.lab === 'core');
  return (
    <>
      <LabHero
        lab="core"
        video="/media/scenarios/ambient-02.mp4"
        poster="/media/posters/ambient-02.jpg"
        kicker="Laboratory 01 · PRAXIS CORE"
        title="Run the whole enterprise"
        lede="Every quarter you set prices, production, purchasing, hiring, investment and funding together. Decisions interact, effects arrive late, and the statements always reconcile."
      >
        <div className="row">
          <Link className="btn btn-lab btn-lg" href="/demo/core-kestrel">
            Try it now (demonstration)
          </Link>
          <Link className="btn btn-lg" href="#scenarios">
            Choose a scenario
          </Link>
        </div>
      </LabHero>
      <section className="section">
        <div className="wrap grid-2" style={{ alignItems: 'start' }}>
          <div className="stack">
            <span className="kicker">What you manage</span>
            <h2>Seven interlocking systems</h2>
            <p className="ink2 measure">The same engine supports three structurally different businesses: a manufacturer making to stock, a professional-services firm selling people’s time, and a subscription business living on retention. They are not reskins: what constrains output, and which decisions exist, differ.</p>
          </div>
          <dl className="list-ruled" style={{ margin: 0 }}>
            {AREAS.map(([k, v]) => (
              <div key={k} style={{ display: 'grid', gridTemplateColumns: '120px 1fr', gap: 12, padding: '10px 0', borderTop: '1px solid var(--rule)' }}>
                <dt style={{ fontWeight: 600 }}>{k}</dt>
                <dd style={{ margin: 0 }} className="small ink2">
                  {v}
                </dd>
              </div>
            ))}
          </dl>
        </div>
      </section>
      <section className="section" id="scenarios" style={{ background: 'var(--paper-raised)', borderTop: '1px solid var(--rule)' }}>
        <div className="wrap stack-lg">
          <h2>Scenarios</h2>
          <ScenarioList entries={entries} signedIn={signedIn} available={ready} />
        </div>
      </section>
    </>
  );
}
