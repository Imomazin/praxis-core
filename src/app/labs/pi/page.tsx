import type { Metadata } from 'next';
import Link from 'next/link';
import { CATALOGUE } from '@/engine/registry';
import { currentActor } from '@/server/actor';
import { health } from '@/server/health';
import { LabHero } from '@/components/LabHero';
import { ScenarioList } from '@/components/ScenarioList';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'PRAXIS PI · project intelligence laboratory' };

const AREAS = [
  ['Two projects', 'The engine keeps the true project (real progress, latent threats, whether assumptions hold) and the reported one (optimistic status reports, signals of uneven reliability). Your job is to close the gap in time to act.'],
  ['Signals', 'Emails, stand-ups, supplier reports and corridor conversations. Some point at real threats, many are noise, and some people only speak candidly once they trust you.'],
  ['Assumptions', 'The business case rests on assumptions you can test, at a cost in attention and money. Untested, they are risks presented as facts.'],
  ['Schedule and cost', 'Critical path, float and earned value computed from the team’s own reports, with Monte Carlo schedule risk built on what you have uncovered.'],
  ['Stakeholders', 'Sponsors, finance, clinicians, suppliers and staff representatives, each with concerns and thresholds. Lose them and contingency, sign-off or the programme itself can be withdrawn.'],
  ['Governance', 'Re-baseline, cut scope, phase the go-live, replace the supplier, escalate, commission a review, or stop. Every call is judged against what was knowable at the time.'],
  ['Honesty', 'You declare a status and a forecast each period. Declaring green while the project is red builds a credibility debt that comes due.'],
];

export default async function PiLab() {
  const [actor, { ready }] = await Promise.all([currentActor(), health()]);
  const signedIn = Boolean(actor);
  const entries = CATALOGUE.filter((e) => e.lab === 'pi');
  return (
    <>
      <LabHero
        lab="pi"
        video="/media/scenarios/ambient-07.mp4"
        poster="/media/posters/ambient-07.jpg"
        kicker="Laboratory 02 · PRAXIS PI"
        title="The report says green. Is it?"
        lede="Lead a digital transformation programme through governance periods. Find out what is really happening before it happens to you, and decide what to do about it."
      >
        <div className="row">
          <Link className="btn btn-lab btn-lg" href="/demo/pi-northbridge">
            Try it now (demonstration)
          </Link>
          <Link className="btn btn-lg" href="#scenarios">
            See the scenarios
          </Link>
        </div>
      </LabHero>
      <section className="section">
        <div className="wrap grid-2" style={{ alignItems: 'start' }}>
          <div className="stack">
            <span className="kicker">What you manage</span>
            <h2>Intelligence, not just control</h2>
            <p className="ink2 measure">Conventional project simulations reward hitting the plan. PRAXIS PI rewards knowing when the plan is wrong: detecting threats early, testing the assumptions that matter, keeping stakeholders informed and intervening in proportion.</p>
          </div>
          <dl style={{ margin: 0 }}>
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
