import { FULL_CATALOGUE } from '@/server/catalogue';
import type { Metadata } from 'next';
import Link from 'next/link';
import { pageActor, load } from '@/server/pages';
import { listRuns } from '@/server/runs';
import { listCohorts } from '@/server/cohorts';
import { LAB_LABEL } from '@/engine/registry';
import { StartRun } from '@/components/StartRun';
import { JoinCohort, StartAssignment } from '@/components/ParticipantActions';
import { DIFFICULTY_LABEL, dateTime, money, pct } from '@/lib/format';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'My Praxis' };

type Headline = { boardConfidence?: number; cash?: number; netIncome?: number | null; marketShare?: number | null; reportedStatus?: string | null; spi?: number | null; cpi?: number | null; service?: number; totalCost?: number; backlog?: number };

function headlineText(lab: string, h: Headline) {
  if (lab === 'capstone') return h.netIncome === null || h.netIncome === undefined ? 'Not started' : `Cash ${money(h.cash ?? 0)} · last net income ${money(h.netIncome)} · board confidence ${Math.round((h.boardConfidence ?? 0) * 100)}`;
  if (lab === 'operations') return h.service === undefined ? 'Not started' : `Service ${pct(h.service, 1)} · outlay ${money(h.totalCost ?? 0)} · backlog ${Math.round(h.backlog ?? 0)} units`;
  if (lab === 'core') return h.netIncome === null || h.netIncome === undefined ? 'Not started' : `Cash ${money(h.cash ?? 0)} · last net income ${money(h.netIncome)} · share ${pct(h.marketShare ?? 0, 1)}`;
  if (!h.reportedStatus) return 'Not started';
  return `Declared ${h.reportedStatus} · SPI ${(h.spi ?? 0).toFixed(2)} · CPI ${(h.cpi ?? 0).toFixed(2)}`;
}

export default async function Dashboard() {
  const actor = await pageActor('/dashboard');
  const [runs, cohorts] = await load('/dashboard', () => Promise.all([listRuns(actor), listCohorts(actor)]));
  const active = runs.filter((r) => r.status === 'active');
  const done = runs.filter((r) => r.status !== 'active');
  const teaches = actor.memberships.some((m) => !m.isPersonal && (m.role === 'facilitator' || m.role === 'admin'));
  return (
    <div className="wrap" style={{ paddingTop: 40, paddingBottom: 80 }}>
      <div className="row-between">
        <div className="stack" style={{ gap: 4 }}>
          <span className="kicker plain">My Praxis</span>
          <h1>{actor.fullName ? `Welcome back, ${actor.fullName.split(' ')[0]}` : 'Welcome back'}</h1>
        </div>
        {teaches ? (
          <Link className="btn" href="/teach">
            Open the command centre
          </Link>
        ) : null}
      </div>

      <details className="panel disclosure" style={{ marginTop: 16 }}>
        <summary>Account ID for a facilitator appointment</summary>
        <p className="small muted">Share this account ID and your registered email only with the workspace administrator who will appoint you.</p>
        <p className="small mono" style={{ overflowWrap: 'anywhere' }}>{actor.userId}</p>
      </details>
      <section className="section-tight stack-lg">
        <h2>In progress</h2>
        {active.length ? (
          <div className="table-wrap panel" tabIndex={0} role="region" aria-label="Table (scrolls horizontally on narrow screens)">
            <table className="data">
              <thead>
                <tr>
                  <th scope="col">Run</th>
                  <th scope="col">Laboratory</th>
                  <th scope="col">Progress</th>
                  <th scope="col">Position</th>
                  <th scope="col">Last activity</th>
                  <th scope="col">
                    <span className="sr-only">Action</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {active.map((r) => (
                  <tr key={r.id}>
                    <th scope="row">
                      {r.title}
                      <div className="tiny muted">
                        {DIFFICULTY_LABEL[r.difficulty]} · {r.is_practice ? 'practice' : r.team_id ? 'team assignment' : 'assignment'}
                      </div>
                    </th>
                    <td>{LAB_LABEL[r.lab]}</td>
                    <td className="num">
                      {r.current_period} of {r.total_periods}
                    </td>
                    <td className="small">{headlineText(r.lab, r.headline as Headline)}</td>
                    <td className="small">{dateTime(String(r.updated_at))}</td>
                    <td>
                      <Link className="btn btn-sm btn-primary" href={`/runs/${r.id}`}>
                        Continue
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="empty">No runs in progress. Start one below or join a cohort.</p>
        )}
      </section>

      <section className="section-tight">
        <div className="grid-2">
          <div className="panel stack-lg">
            <h2 style={{ fontSize: 22 }}>Cohorts</h2>
            {cohorts.participating.length ? (
              <ul className="list-ruled">
                {cohorts.participating.map((c) => (
                  <li key={c.cohort_id} className="stack" style={{ gap: 6 }}>
                    <div className="row-between">
                      <b>{c.cohort_name}</b>
                      <span className="tiny muted">
                        {c.organisation_name}
                        {c.team_name ? ` · team ${c.team_name}` : ''}
                      </span>
                    </div>
                    {c.assignments.length ? (
                      <ul className="list-plain stack" style={{ gap: 6 }}>
                        {c.assignments.map((a) => (
                          <li key={a.id} className="row-between small">
                            <span>
                              {a.title} <span className="muted">· {DIFFICULTY_LABEL[a.difficulty]} · {a.mode}</span>
                            </span>
                            {a.run_id ? (
                              <Link className="btn btn-sm" href={a.run_status === 'active' ? `/runs/${a.run_id}` : `/runs/${a.run_id}/debrief`}>
                                {a.run_status === 'active' ? `Continue (${a.current_period}/${a.total_periods})` : 'Debrief'}
                              </Link>
                            ) : a.status === 'active' && !(a.closes_at && new Date(a.closes_at) < new Date()) ? (
                              a.mode === 'team' && !c.team_name ? <span className="tiny muted">Waiting for a team</span> : <StartAssignment assignmentId={a.id} />
                            ) : (
                              <span className="tiny muted">Closed</span>
                            )}
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="small muted">No assignments yet.</p>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="small muted">You are not in any cohort yet.</p>
            )}
            <JoinCohort />
          </div>
          <div className="panel stack-lg">
            <h2 style={{ fontSize: 22 }}>Start a practice run</h2>
            <p className="small muted">Practice runs are saved to your account, replayable and debriefed, but not part of any cohort.</p>
            <ul className="list-ruled">
              {FULL_CATALOGUE.map((e) => (
                <li key={e.meta.id} className={`stack lab-${e.lab}`} style={{ gap: 8 }}>
                  <div className="row-between">
                    <span>
                      <b>{e.meta.title}</b> <span className="tiny muted">· PRAXIS {LAB_LABEL[e.lab]} · {e.meta.periodsLabel}</span>
                    </span>
                    <Link className="small" href={`/scenarios/${e.meta.id}`}>
                      About
                    </Link>
                  </div>
                  <StartRun scenarioKey={e.meta.id} defaultDifficulty={e.meta.defaultDifficulty} signedIn compact />
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      <section className="section-tight stack-lg">
        <h2>Finished</h2>
        {done.length ? (
          <ul className="list-ruled">
            {done.map((r) => (
              <li key={r.id} className="row-between">
                <span>
                  <b>{r.title}</b>{' '}
                  <span className="small muted">
                    · {LAB_LABEL[r.lab]} · {DIFFICULTY_LABEL[r.difficulty]} · {r.status} · {headlineText(r.lab, r.headline as Headline)}
                  </span>
                </span>
                <span className="row">
                  <Link className="btn btn-sm" href={`/runs/${r.id}`}>
                    Review
                  </Link>
                  <Link className="btn btn-sm btn-primary" href={`/runs/${r.id}/debrief`}>
                    Debrief
                  </Link>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="small muted">Finished runs and their debriefs will appear here.</p>
        )}
      </section>
    </div>
  );
}
