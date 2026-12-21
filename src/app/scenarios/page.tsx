import Link from 'next/link';
import { OPERATIONS_SCENARIOS } from '@/engine/operations/model';
import type { Metadata } from 'next';
import { CATALOGUE } from '@/engine/registry';
import { currentActor } from '@/server/actor';
import { ScenarioList } from '@/components/ScenarioList';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Scenario library' };

export default async function Scenarios() {
  const signedIn = Boolean(await currentActor());
  return (
    <div className="wrap" style={{ paddingTop: 48, paddingBottom: 80 }}>
      <div className="stack" style={{ maxWidth: 760 }}>
        <span className="kicker plain">Scenario library</span>
        <h1>Scenarios</h1>
        <p className="lede">Every scenario is versioned data: a run records the exact version it was played on, so it can be replayed even after the scenario is revised. Organisations are fictional; each scenario states what it draws on.</p>
      </div>
      {(['core', 'pi'] as const).map((lab) => (
        <section key={lab} className="section-tight stack-lg">
          <h2>{lab === 'core' ? 'PRAXIS CORE · enterprise management' : 'PRAXIS PI · project intelligence'}</h2>
          <ScenarioList entries={CATALOGUE.filter((e) => e.lab === lab)} signedIn={signedIn} />
        </section>
      ))}
      <section className="section-tight stack-lg">
        <h2>PRAXIS OPERATIONS · formative practice</h2>
        <div className="grid-2">{OPERATIONS_SCENARIOS.map(s => <article className="panel stack" key={s.id}><h3>{s.name}</h3><p className="small ink2">{s.context} · {s.weeks} weeks</p><p>{s.description}</p><Link href={`/labs/operations?scenario=${s.id}#operations-workspace`}>Open the Operations laboratory</Link></article>)}</div>
      </section>
    </div>
  );
}
