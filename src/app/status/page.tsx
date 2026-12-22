import type { Metadata } from 'next';
import Link from 'next/link';
import { health } from '@/server/health';
import { LABS } from '@/lib/labs';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Implementation and integration status' };

type S = 'live' | 'implemented' | 'partial' | 'not-started' | 'unverified';
const TAG: Record<S, { cls: string; text: string }> = {
  live: { cls: 'tag-good', text: '✓ Live' },
  implemented: { cls: 'tag-good', text: '✓ Implemented and tested' },
  partial: { cls: 'tag-warn', text: '! Partial' },
  'not-started': { cls: '', text: 'Not started' },
  unverified: { cls: 'tag-warn', text: '? Unverified' },
};

const FEATURES: { area: string; status: S; note: string }[] = [
  { area: 'Simulation kernel', status: 'implemented', note: 'Named random streams, event system, double-entry ledger and difficulty profiles, with automated tests for determinism and accounting identities.' },
  { area: 'PRAXIS CORE engine', status: 'implemented', note: 'Three business archetypes, four scenarios, attribution, counterfactuals, Monte Carlo previews and luck analysis.' },
  { area: 'PRAXIS PI engine', status: 'implemented', note: 'Critical path, earned value, hidden true progress, signals, assumptions, stakeholders, governance, benefits and assessment. Two scenarios: healthcare and freight infrastructure.' },
  { area: 'PRAXIS CAPSTONE engine', status: 'implemented', note: 'Kestrel campaign over eight quarters, board approval, initiative projects, intelligence, one-quarter previews, shared markets and open-loop counterfactual branches. Requires a ready institutional deployment.' },
  { area: 'PRAXIS OPERATIONS engine', status: 'partial', note: 'Three formative and saved-run scenarios with inventory flow, cost, modelled emissions, replay and paired policy experiments. Team role rights and moderated summative assessment are not available for Operations.' },
  { area: 'Persistence and replay', status: 'implemented', note: 'Server-side state with immutable per-period snapshots, idempotent submissions, optimistic concurrency and hash-verified replay.' },
  { area: 'Accounts and tenancy', status: 'implemented', note: 'Email and password accounts, personal and teaching workspaces, roles, cohort isolation and an append-only audit log.' },
  { area: 'Instructor command centre', status: 'implemented', note: 'Cohorts, join codes, assignments, teams, run monitoring with the hidden position, event injection and CSV export.' },
  { area: 'Team play', status: 'partial', note: 'CORE and CAPSTONE support executive decision rights, conflict-safe team drafts and CEO submission. Shared-market capstone rounds clear together; team state refreshes by polling. Live presence is not built.' },
  { area: 'Assessment', status: 'partial', note: 'Evidence-linked suggested scores; first marking, optional blind second marking, moderation and administrator grade release are implemented. Suggested scores never become official marks automatically. Institutional deployment and student validation are still required.' },
  { area: 'Research mode', status: 'partial', note: 'Consent and retention fields exist in the database. Consent capture and de-identified export are not built yet.' },
  { area: 'AI coaching layer', status: 'not-started', note: 'Planned as a separate advisory layer that can never change simulation state. Nothing in the current product uses a language model.' },
  { area: 'Scenario authoring (STUDIO)', status: 'not-started', note: 'Scenarios are versioned code today.' },
];

const INTEGRATIONS: { name: string; status: S; note: string }[] = [
  { name: 'PostgreSQL (Neon)', status: 'live', note: 'Primary database for accounts and runs, connected on this deployment.' },
  { name: 'Hosting (Vercel)', status: 'unverified', note: 'The repository is connected to Vercel. Production deployment of this release has not yet been verified.' },
  { name: 'Supabase', status: 'unverified', note: 'An earlier Supabase project exists. Its availability and configuration have not been verified, and this release does not use it.' },
  { name: 'Single sign-on (SAML / OIDC)', status: 'not-started', note: 'Not built. Accounts use email and password.' },
  { name: 'LMS (LTI 1.3)', status: 'not-started', note: 'Not built. Grade passback is not available.' },
  { name: 'Email delivery', status: 'not-started', note: 'Not built. There is no password-reset email yet.' },
  { name: 'Payments and billing', status: 'not-started', note: 'Not built. No payment is taken anywhere in PRAXIS.' },
  { name: 'Analytics and tracking', status: 'not-started', note: 'None. PRAXIS sets no analytics or advertising cookies.' },
];

export default async function Status() {
  const h = await health();
  const ready = h.ready;
  const db = h.database === 'connected' ? TAG.live : h.database === 'unreachable' ? { cls: 'tag-crit', text: '✕ Unreachable' } : { cls: 'tag-warn', text: '! Not configured' };
  return (
    <div className="wrap" style={{ paddingTop: 48, paddingBottom: 80 }}>
      <div className="stack" style={{ maxWidth: 760 }}>
        <span className="kicker plain">Transparency</span>
        <h1>Implementation and integration status</h1>
        <p className="lede">What is built and tested, what is partial, and what is not started. Nothing on this page is aspirational: Implemented describes code and recorded test evidence. Institutional readiness below is checked on this deployment.</p>
      </div>

      <section className="section-tight">
        <div role="status" className={ready ? 'notice' : 'notice notice-warning'}>{ready ? 'Institutional prerequisites ready. This is not a substitute for an end-to-end class test.' : 'Institutional accounts, saved runs and capstone play are not ready on this deployment. Formative browser demonstrations remain available.'}</div>
        <div className="stats" style={{ ['--cols' as string]: 3 }}>
          <div className="stat">
            <div className="label">Database on this deployment</div>
            <div style={{ marginTop: 8 }}>
              <span className={`tag ${db.cls}`}>{db.text}</span>
            </div>
          </div>
          <div className="stat">
            <div className="label">Engine version</div>
            <div className="value">{h.engineVersion}</div>
          </div>
          <div className="stat">
            <div className="label">Schema migrations applied</div>
            <div className="value">{h.migrations ?? '—'} / {h.requiredMigrations}
            <div className="tiny muted">Schema: {h.schema}; session configuration: {h.sessionConfigured ? 'ready' : 'missing or invalid'}</div></div>
          </div>
        </div>
        <p className="tiny muted" style={{ marginTop: 8 }}>
          Checked when this page was loaded. Machine-readable at <span className="mono">/api/health</span> and <span className="mono">/api/ready</span>.
        </p>
      </section>

      <section className="section-tight stack-lg" id="labs">
        <h2>Laboratories</h2>
        <div className="table-wrap" tabIndex={0} role="region" aria-label="Table (scrolls horizontally on narrow screens)">
          <table className="data">
            <thead>
              <tr>
                <th scope="col">Laboratory</th>
                <th scope="col">Status</th>
                <th scope="col">Notes</th>
              </tr>
            </thead>
            <tbody>
              {LABS.map((l) => (
                <tr key={l.key}>
                  <th scope="row">
                    {l.name}
                    <div className="tiny muted">{l.title}</div>
                  </th>
                  <td>{l.key === 'capstone' && !ready ? <span className="tag tag-warn">Institutional setup required</span> : l.status === 'available' ? <span className="tag tag-good">{ready ? 'Available' : 'Formative demonstration available'}</span> : l.status === 'practice' ? <span className="tag tag-warn">{ready ? 'Formative and saved runs' : 'Formative practice'}</span> : <span className="tag">In development</span>}</td>
                  <td className="small">
                    {l.summary} {l.href ? <Link href={l.href}>Enter</Link> : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="section-tight stack-lg">
        <h2>Capabilities</h2>
        <div className="table-wrap" tabIndex={0} role="region" aria-label="Table (scrolls horizontally on narrow screens)">
          <table className="data">
            <thead>
              <tr>
                <th scope="col">Area</th>
                <th scope="col">Status</th>
                <th scope="col">Notes</th>
              </tr>
            </thead>
            <tbody>
              {FEATURES.map((f) => (
                <tr key={f.area}>
                  <th scope="row">{f.area}</th>
                  <td>
                    <span className={`tag ${TAG[f.status].cls}`}>{TAG[f.status].text}</span>
                  </td>
                  <td className="small">{f.note}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="section-tight stack-lg">
        <h2>Integrations</h2>
        <div className="table-wrap" tabIndex={0} role="region" aria-label="Table (scrolls horizontally on narrow screens)">
          <table className="data">
            <thead>
              <tr>
                <th scope="col">Service</th>
                <th scope="col">Status</th>
                <th scope="col">Notes</th>
              </tr>
            </thead>
            <tbody>
              {INTEGRATIONS.map((f) => (f.name.startsWith('PostgreSQL') && !h.ready ? { ...f, status: 'unverified' as S, note: 'Institutional prerequisites are incomplete. Accounts and saved runs are unavailable here.' } : f)).map((f) => (
                <tr key={f.name}>
                  <th scope="row">{f.name}</th>
                  <td>
                    <span className={`tag ${TAG[f.status].cls}`}>{TAG[f.status].text}</span>
                  </td>
                  <td className="small">{f.note}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
