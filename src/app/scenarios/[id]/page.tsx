import { findAnyScenario } from '@/server/catalogue';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { LAB_LABEL, demoAllowed } from '@/engine/registry';
import { currentActor } from '@/server/actor';
import { health } from '@/server/health';
import { LabHero } from '@/components/LabHero';
import { posterFor } from '@/lib/media';
import { StartRun } from '@/components/StartRun';
import { DIFFICULTY_LABEL } from '@/lib/format';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const e = findAnyScenario((await params).id);
  return { title: e ? e.meta.title : 'Scenario' };
}

export default async function ScenarioPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const e = findAnyScenario(id);
  if (!e) notFound();
  const [actor, { ready }] = await Promise.all([currentActor(), health()]);
  const facilitator = Boolean(actor?.memberships.some((m) => !m.isPersonal && (m.role === 'facilitator' || m.role === 'admin')));
  const m = e.meta;
  return (
    <>
      <LabHero lab={e.lab} video={m.visual.image} poster={posterFor(m.visual.image)} kicker={`PRAXIS ${LAB_LABEL[e.lab]} · ${m.industry}`} title={m.title} lede={m.subtitle}>
        <StartRun scenarioKey={m.id} defaultDifficulty={m.defaultDifficulty} signedIn={Boolean(actor)} available={ready} demo={demoAllowed(e)} lab={e.lab} />
      </LabHero>
      <div className="wrap" style={{ paddingTop: 48, paddingBottom: 80 }}>
        <div className="grid-2" style={{ alignItems: 'start' }}>
          <div className="stack-lg">
            <div className="stack">
              <h2>The situation</h2>
              <p className="ink2 measure">{m.summary}</p>
              {m.participantBrief.map((p, i) => (
                <p key={i} className="measure">
                  {p}
                </p>
              ))}
            </div>
            <div className="stack">
              <h2>Learning objectives</h2>
              <ul>
                {m.learningObjectives.map((o, i) => (
                  <li key={i}>{o}</li>
                ))}
              </ul>
            </div>
            <div className="stack">
              <h2>How it is assessed</h2>
              <p className="small muted">Rubric {m.rubric.name}. Suggested scores are rule-based and evidence-linked; they need instructor review before summative use.</p>
              <div className="table-wrap" tabIndex={0} role="region" aria-label="Table (scrolls horizontally on narrow screens)">
                <table className="data">
                  <thead>
                    <tr>
                      <th scope="col">Dimension</th>
                      <th scope="col">Evidence basis</th>
                      <th scope="col" className="n">Weight</th>
                    </tr>
                  </thead>
                  <tbody>
                    {m.rubric.dimensions.map((d) => (
                      <tr key={d.id}>
                        <th scope="row">
                          {d.label}
                          <div className="tiny muted">{d.description}</div>
                        </th>
                        <td>{d.basis}</td>
                        <td className="n">{Math.round(d.weight * 100)}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
          <aside className="stack-lg">
            <div className="panel stack small">
              <h3>At a glance</h3>
              <ul className="list-plain stack" style={{ gap: 4 }}>
                <li>Organisation: {m.organisation}</li>
                <li>Setting: {m.country}, {m.region}</li>
                <li>Length: {m.periodsLabel}, about {Math.round(m.estimatedMinutes / 10) * 10} minutes</li>
                <li>Default difficulty: {DIFFICULTY_LABEL[m.defaultDifficulty]}</li>
                <li>Disciplines: {m.disciplines.join(', ')}</li>
                <li>Scenario version: {m.version}</li>
              </ul>
            </div>
            {m.roles.length ? (
              <div className="panel stack small">
                <h3>Team roles</h3>
                <ul className="list-ruled">
                  {m.roles.map((r) => (
                    <li key={r.id}>
                      <b>{r.title}.</b> {r.responsibilities}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            <div className="panel stack small">
              <h3>Provenance</h3>
              <p>{m.provenance}</p>
              {m.sources.length ? (
                <ul>
                  {m.sources.map((s, i) => (
                    <li key={i}>
                      <b>{s.label}.</b> {s.note}
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
            {facilitator ? (
              <div className="panel stack small">
                <h3>For facilitators</h3>
                <p className="tiny muted">Shown only to facilitators: these notes reveal hidden conditions.</p>
                <ul>
                  {m.instructorNotes.map((n, i) => (
                    <li key={i}>{n}</li>
                  ))}
                </ul>
                <h4>Debrief questions</h4>
                <ul>
                  {m.debriefQuestions.map((n, i) => (
                    <li key={i}>{n}</li>
                  ))}
                </ul>
                <p>
                  <Link href="/teach">Assign this scenario to a cohort</Link>
                </p>
              </div>
            ) : null}
          </aside>
        </div>
      </div>
    </>
  );
}
