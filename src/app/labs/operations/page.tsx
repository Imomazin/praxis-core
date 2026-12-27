import type { Metadata } from 'next';
import { LabHero } from '@/components/LabHero';
import { OperationsLab } from '@/operations/OperationsLab';
import { CATALOGUE } from '@/engine/registry';
import { currentActor } from '@/server/actor';
import { health } from '@/server/health';
import { ScenarioList } from '@/components/ScenarioList';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'PRAXIS OPERATIONS · supply network laboratory' };

export default async function OperationsPage({ searchParams }: { searchParams: Promise<{ scenario?: string }> }) {
  const { scenario } = await searchParams;
  const [actor, { ready }] = await Promise.all([currentActor(), health()]);
  const signedIn = Boolean(actor);
  const entries = CATALOGUE.filter((e) => e.lab === 'operations');
  return (
    <>
      <LabHero
        lab="operations"
        video="/media/scenarios/ambient-05.mp4"
        poster="/media/posters/ambient-05.jpg"
        kicker="PRAXIS OPERATIONS"
        title="Design for disruption, not just efficiency."
        lede="Run a supply network through uncertain demand, delayed material deliveries and capacity constraints. Test the service, cost and emissions consequences of your operating choices."
      >
        <div className="row">
          <a href="#operations-workspace" className="btn btn-lab btn-lg">
            Practise now (no account)
          </a>
          <a href="#saved-runs" className="btn btn-lg">
            Saved runs and cohorts
          </a>
        </div>
      </LabHero>
      <section id="saved-runs" className="wrap stack" style={{ paddingTop: 48, paddingBottom: 24 }} aria-labelledby="saved-runs-h">
        <span className="kicker plain">Institutional runs</span>
        <h2 id="saved-runs-h">Saved runs, cohorts and debriefs</h2>
        <p className="measure ink2">
          Saved runs are stored on the server, replay exactly from their seed and decisions, can be assigned to a cohort, accept instructor events (port closure, demand surge, equipment fault) and end in a debrief that separates the policy from the luck of the world it met. Difficulty changes demand volatility, disruption likelihood and supplier lead times.
        </p>
        <ScenarioList entries={entries} signedIn={signedIn} available={ready} />
      </section>
      <section className="stack" aria-labelledby="formative-h" style={{ paddingTop: 24 }}>
        <div className="wrap">
          <span className="kicker plain">Formative practice</span>
          <h2 id="formative-h">Practise without an account</h2>
          <p className="measure ink2">Runs here stay in your browser and are not saved. Export before leaving to keep a record.</p>
        </div>
        <OperationsLab initialScenarioId={scenario} />
      </section>
    </>
  );
}
