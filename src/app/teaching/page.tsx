import type { Metadata } from 'next';
import Link from 'next/link';
import { currentActor } from '@/server/actor';
import { health } from '@/server/health';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'For instructors' };

const STEPS: [string, string][] = [
  ['Create a teaching workspace', 'Sign in and open the command centre. A workspace holds your cohorts and their data; you are its administrator.'],
  ['Create a cohort and share the code', 'Each cohort has an eight-character join code. Participants create an account and enter it on their dashboard.'],
  ['Assign a scenario', 'Choose the scenario, the difficulty and whether participants play individually or as teams. Assignments can use shared seeds or a shared capstone market. Team-private outcomes may differ while market conditions are shared.'],
  ['Monitor with the hidden position in view', 'The command centre shows each run’s progress beside what participants cannot see: the true project status, competitor shares, threat levels and the credibility gap.'],
  ['Inject events', 'Queue an instructor event into one run or a whole assignment. It takes effect in the next period and is recorded, so runs remain exactly replayable.'],
  ['Debrief and export', 'When runs end, each participant’s debrief reveals what was hidden, attributes results to decisions and separates decision quality from luck. Export results and register completeness as CSV for your own records.'],
];

export default async function Teaching() {
  const [actor, { ready }] = await Promise.all([currentActor(), health()]);
  const teaches = actor?.memberships.some((m) => !m.isPersonal && (m.role === 'facilitator' || m.role === 'admin'));
  return (
    <div className="wrap" style={{ paddingTop: 48, paddingBottom: 80 }}>
      <div className="grid-2" style={{ alignItems: 'start' }}>
        <div className="stack-lg">
          <div className="stack">
            <span className="kicker plain">For instructors</span>
            <h1>Teach with consequences you can explain</h1>
            <p className="lede">PRAXIS gives participants a world that responds, and gives you the evidence to discuss why: decision registers written before outcomes were known, mechanism traces, attribution and counterfactuals.</p>
          </div>
          <ol className="lab-index" style={{ borderTopWidth: 1 }}>
            {STEPS.map(([t, d], i) => (
              <li key={t} style={{ gridTemplateColumns: '48px 1fr' }}>
                <span className="code">{String(i + 1).padStart(2, '0')}</span>
                <div className="stack" style={{ gap: 4 }}>
                  <h3 style={{ fontSize: 20 }}>{t}</h3>
                  <p className="small ink2">{d}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
        <aside className="stack-lg">
          <div className="panel stack">
            <h2 style={{ fontSize: 20 }}>Get started</h2>
            {!ready ? (
              <p className="notice notice-warning">Institutional features are not ready on this deployment. <Link href="/status">Check status</Link>.</p>
            ) : teaches ? (
              <Link className="btn btn-primary" href="/teach">
                Open the command centre
              </Link>
            ) : actor ? (
              <Link className="btn btn-primary" href="/teach">
                Create a teaching workspace
              </Link>
            ) : (
              <div className="row">
                <Link className="btn btn-primary" href="/register?next=/teach">
                  Create an account
                </Link>
                <Link className="btn" href="/sign-in?next=/teach">
                  Sign in
                </Link>
              </div>
            )}
            <p className="small muted">Before using PRAXIS for assessment, read the method page, especially the limits: suggested scores require your review, and hidden truths are fixed within a scenario version.</p>
          </div>
          <div className="panel stack small">
            <h2 style={{ fontSize: 20 }}>Not available yet</h2>
            <ul>
              <li>LMS integration (LTI) and grade passback</li>
              <li>Single sign-on for institutions</li>
              <li>Live team presence; CORE and CAPSTONE have executive roles</li>
              <li>Grade passback and per-dimension official marks</li>
              <li>Authoring your own scenarios</li>
            </ul>
            <p>
              <Link href="/status">Full implementation status</Link>
            </p>
          </div>
        </aside>
      </div>
    </div>
  );
}
