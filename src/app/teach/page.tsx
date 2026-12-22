import type { Metadata } from 'next';
import Link from 'next/link';
import { pageActor, load } from '@/server/pages';
import { listCohorts } from '@/server/cohorts';
import { CreateInstitution, CreateCohort } from '@/components/TeachActions';
import { listWorkspaceStaff } from '@/server/staff';
import { StaffAccess } from '@/components/StaffAccess';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Command centre' };

export default async function Teach() {
  const actor = await pageActor('/teach');
  const { facilitating } = await load('/teach', () => listCohorts(actor));
  const orgs = Array.from(new Map(actor.memberships.filter((m) => !m.isPersonal && (m.role === 'facilitator' || m.role === 'admin')).map((m) => [m.organisationId, { id: m.organisationId, name: m.organisationName }])).values());
  const adminOrgs = orgs.filter(o => actor.memberships.some(m => m.organisationId === o.id && m.role === 'admin'));
  const staff = await load('/teach', () => listWorkspaceStaff(actor));
  return (
    <div className="wrap" style={{ paddingTop: 40, paddingBottom: 80 }}>
      <div className="stack" style={{ gap: 4 }}>
        <span className="kicker plain">Instructor command centre</span>
        <h1>Cohorts and assignments</h1>
        <p className="lede">Set up cohorts, assign scenarios at a chosen difficulty, monitor runs with the hidden position in view, inject events and export results.</p>
      </div>

      {orgs.length ? (
        <section className="section-tight grid-2" style={{ alignItems: 'start' }}>
          <div className="stack-lg">
            <h2>Your cohorts</h2>
            {facilitating.length ? (
              <ul className="list-ruled">
                {facilitating.map((c) => (
                  <li key={c.id} className="row-between">
                    <span className="stack" style={{ gap: 2 }}>
                      <Link href={`/teach/cohorts/${c.id}`}>
                        <b>{c.name}</b>
                      </Link>
                      <span className="tiny muted">
                        {c.organisation_name} · {c.participants} participant{c.participants === 1 ? '' : 's'} · {c.assignments} assignment{c.assignments === 1 ? '' : 's'} · {c.status}
                      </span>
                    </span>
                    <span className="stack" style={{ gap: 2, alignItems: 'end' }}>
                      <span className="tiny muted">Join code</span>
                      <span className="mono">{c.join_code}</span>
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="empty">No cohorts yet. Create the first one.</p>
            )}
          </div>
          <div className="stack-lg">
            <div className="panel stack">
              <h2 style={{ fontSize: 20 }}>New cohort</h2>
              <CreateCohort organisations={orgs} />
            </div>
            {adminOrgs.length ? <StaffAccess organisations={adminOrgs} staff={staff} /> : null}
            <details className="panel disclosure">
              <summary>Create another teaching workspace</summary>
              <div style={{ marginTop: 12 }}>
                <CreateInstitution />
              </div>
            </details>
          </div>
        </section>
      ) : (
        <section className="section-tight grid-2" style={{ alignItems: 'start' }}>
          <div className="panel stack">
            <h2 style={{ fontSize: 20 }}>Create a teaching workspace</h2>
            <p className="small muted">Cohorts, assignments and participant data belong to a teaching workspace. You will be its administrator and a facilitator; participants join with a code and see only their own work.</p>
            <CreateInstitution />
          </div>
          <div className="stack small">
            <h2 style={{ fontSize: 20 }}>What you can do here</h2>
            <ul>
              <li>Assign any library scenario at a chosen difficulty, individually or in teams, with a shared seed so everyone faces the same world.</li>
              <li>See each run’s hidden position (true project status, competitor shares, threat levels) beside what participants see.</li>
              <li>Inject instructor events into the next period, recorded so runs stay exactly replayable.</li>
              <li>Export results and register completeness as CSV.</li>
            </ul>
            <p>
              <Link href="/teaching">Read the instructor guide</Link>
            </p>
          </div>
        </section>
      )}
    </div>
  );
}
