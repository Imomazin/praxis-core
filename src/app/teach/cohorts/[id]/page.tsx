import { FULL_CATALOGUE } from '@/server/catalogue';
import type { Metadata } from 'next';
import Link from 'next/link';
import { pageActor, load } from '@/server/pages';
import { cohortDetail } from '@/server/cohorts';
import { LAB_LABEL, type LabKey } from '@/engine/registry';
import { CreateAssignment, CreateTeams, AssignTeam, InjectEvent, CloseRound } from '@/components/TeachActions';
import { DIFFICULTY_LABEL, dateTime, money, pct } from '@/lib/format';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Cohort' };

type Monitor = { boardConfidence?: number; activeProjects?: number; cash?: number; netIncome?: number | null; marketShare?: number | null; alerts?: number; reportedStatus?: string | null; trueStatus?: string | null; spi?: number | null; credibilityDebt?: number; service?: number; totalCost?: number; backlog?: number; carbon?: number };
const RAG: Record<string, string> = { green: '✓ Green', amber: '! Amber', red: '✕ Red' };

function monitorCells(lab: string, m: Monitor) {
  if (lab === 'capstone') {
    return m.netIncome === null || m.netIncome === undefined
      ? 'Not started'
      : `Cash ${money(m.cash ?? 0)} · net income ${money(m.netIncome)} · board confidence ${Math.round((m.boardConfidence ?? 0) * 100)} · ${m.activeProjects ?? 0} live initiative(s)${m.alerts ? ` · ✕ ${m.alerts} critical alert${m.alerts === 1 ? '' : 's'}` : ''}`;
  }
  if (lab === 'operations') {
    return m.service === undefined ? 'Not started' : `Service ${pct(m.service, 1)} · outlay ${money(m.totalCost ?? 0)} · backlog ${Math.round(m.backlog ?? 0)} units${m.alerts ? ` · ${m.alerts} event note(s) last week` : ''}`;
  }
  if (lab === 'core') {
    return m.netIncome === null || m.netIncome === undefined
      ? 'Not started'
      : `Cash ${money(m.cash ?? 0)} · net income ${money(m.netIncome)} · share ${pct(m.marketShare ?? 0, 1)}${m.alerts ? ` · ✕ ${m.alerts} critical alert${m.alerts === 1 ? '' : 's'}` : ''}`;
  }
  if (!m.reportedStatus) return 'Not started';
  const gap = m.trueStatus && m.reportedStatus !== m.trueStatus;
  return `Declared ${RAG[m.reportedStatus] ?? m.reportedStatus} · true ${m.trueStatus ? RAG[m.trueStatus] : '—'}${gap ? ' (gap)' : ''} · SPI ${(m.spi ?? 0).toFixed(2)} · credibility debt ${m.credibilityDebt ?? 0}`;
}

export default async function CohortPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const next = `/teach/cohorts/${id}`;
  const actor = await pageActor(next);
  const d = await load(next, () => cohortDetail(actor, id));
  const participants = d.members.filter((m) => m.role === 'participant');
  const scenarios = FULL_CATALOGUE.map((e) => ({ id: e.meta.id, title: e.meta.title, lab: e.lab, defaultDifficulty: e.meta.defaultDifficulty }));
  return (
    <div className="wrap" style={{ paddingTop: 40, paddingBottom: 80 }}>
      <p className="small">
        <Link href="/teach">Command centre</Link> / {d.cohort.name}
      </p>
      <div className="row-between">
        <div className="stack" style={{ gap: 4 }}>
          <h1>{d.cohort.name}</h1>
          <p className="small muted">
            Join code <span className="mono" style={{ fontSize: 16, color: 'var(--ink)' }}>{d.cohort.join_code}</span> · {participants.length} participant{participants.length === 1 ? '' : 's'} · {d.cohort.status}
          </p>
        </div>
        <a className="btn" href={`/api/cohorts/${d.cohort.id}/export`} download>
          Export results (CSV)
        </a>
      </div>

      <section className="section-tight stack-lg">
        <h2>Runs</h2>
        {d.runs.length ? (
          <div className="table-wrap panel" tabIndex={0} role="region" aria-label="Table (scrolls horizontally on narrow screens)">
            <table className="data">
              <thead>
                <tr>
                  <th scope="col">Participant or team</th>
                  <th scope="col">Assignment</th>
                  <th scope="col">Progress</th>
                  <th scope="col">Monitor (includes hidden position)</th>
                  <th scope="col" className="n">Register entries</th>
                  <th scope="col">Updated</th>
                  <th scope="col">Actions</th>
                </tr>
              </thead>
              <tbody>
                {d.runs.map((r) => {
                  const a = d.assignments.find((x) => x.id === r.assignment_id);
                  return (
                    <tr key={r.id}>
                      <th scope="row">{r.participant}</th>
                      <td className="small">{a?.title ?? '—'}</td>
                      <td className="num">
                        {r.current_period}/{r.total_periods} {r.status !== 'active' ? `· ${r.status}` : ''}
                      </td>
                      <td className="small">{monitorCells(r.lab, r.monitor as Monitor)}</td>
                      <td className="n">{r.registerEntries}</td>
                      <td className="small">{dateTime(String(r.updated_at))}</td>
                      <td>
                        <div className="stack" style={{ gap: 6 }}>
                          <span className="row">
                            <Link className="btn btn-sm" href={`/runs/${r.id}`}>
                              Inspect
                            </Link>
                            {r.status !== 'active' ? (
                              <Link className="btn btn-sm" href={`/runs/${r.id}/debrief`}>
                                Debrief
                              </Link>
                            ) : null}
                          </span>
                          {r.status === 'active' && a ? <InjectEvent target={{ runId: r.id }} events={a.instructorEvents} label={r.participant} /> : null}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="empty">No runs yet. Runs appear here as participants start their assignments.</p>
        )}
      </section>

      <section className="section-tight grid-2" style={{ alignItems: 'start' }}>
        <div className="stack-lg">
          <h2>Assignments</h2>
          {d.assignments.length ? (
            <ul className="list-ruled">
              {d.assignments.map((a) => (
                <li key={a.id} className="stack" style={{ gap: 8 }}>
                  <div className="row-between">
                    <b>{a.title}</b>
                    <span className="tiny muted">
                      {LAB_LABEL[a.lab as LabKey]} · {DIFFICULTY_LABEL[a.difficulty]} · {a.mode} · seed <span className="mono">{a.seed}</span> · {a.status}
                    </span>
                  </div>
                  <p className="small">
                    <Link href={`/teach/assignments/${a.id}/marking`}>Marking and release</Link>
                  </p>
                  {a.market ? (
                    <div className="small stack" style={{ gap: 4 }}>
                      <span className="muted">
                        Shared market · {a.market.teams.length ? a.market.teams.map((t) => `${t.label}${t.finished ? ' (finished)' : t.committed ? ' ✓' : ''}`).join(', ') : 'no team has started yet'}
                      </span>
                      {a.market.status === 'completed' ? <span className="small">Market complete. All teams have finished.</span> : a.market.playing > 0 ? <CloseRound key={`${a.id}-${a.market.deciding}`} assignmentId={a.id} deciding={a.market.deciding} committed={a.market.committed} playing={a.market.playing} /> : null}
                    </div>
                  ) : null}
                  {d.runs.some((r) => r.assignment_id === a.id && r.status === 'active') ? (
                    <div className="small">
                      <span className="muted">Inject into every active run of this assignment:</span>
                      <InjectEvent target={{ assignmentId: a.id }} events={a.instructorEvents} label={a.title} />
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : (
            <p className="small muted">No assignments yet.</p>
          )}
          <div className="panel stack">
            <h3>New assignment</h3>
            <CreateAssignment cohortId={d.cohort.id} scenarios={scenarios} />
          </div>
        </div>
        <div className="stack-lg">
          <h2>Participants and teams</h2>
          {participants.length ? (
            <div className="table-wrap" tabIndex={0} role="region" aria-label="Table (scrolls horizontally on narrow screens)">
              <table className="data">
                <thead>
                  <tr>
                    <th scope="col">Participant</th>
                    <th scope="col">Joined</th>
                    <th scope="col">Team and role</th>
                  </tr>
                </thead>
                <tbody>
                  {participants.map((m) => (
                    <tr key={m.user_id}>
                      <th scope="row">
                        {m.full_name ?? 'Participant'}
                        <div className="tiny muted">{m.email}</div>
                      </th>
                      <td className="small">{dateTime(String(m.joined_at))}</td>
                      <td>{d.teams.length ? <AssignTeam cohortId={d.cohort.id} userId={m.user_id} teamId={m.team_id} teamRole={m.team_role} teams={d.teams} label={m.full_name ?? 'participant'} /> : <span className="tiny muted">Create teams first</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="empty">
              No participants yet. Share the join code <span className="mono">{d.cohort.join_code}</span>.
            </p>
          )}
          <div className="panel stack">
            <h3>Teams {d.teams.length ? <span className="tiny muted">({d.teams.map((t) => t.name).join(', ')})</span> : null}</h3>
            <CreateTeams cohortId={d.cohort.id} />
            <p className="tiny muted">
              Executive roles (CORE and CAPSTONE team runs): once a team has a chief executive, each member changes only their own decision areas and only the chief executive commits. Areas of roles nobody holds fall to the chief executive. Without a chief executive, every member can edit everything.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
