import type { Metadata } from 'next';

export const metadata: Metadata = { title: 'Privacy and data' };

export default function Privacy() {
  return (
    <div className="wrap" style={{ paddingTop: 48, paddingBottom: 80 }}>
      <div className="stack-lg" style={{ maxWidth: 760 }}>
        <div className="stack">
          <span className="kicker plain">Transparency</span>
          <h1>Privacy and data</h1>
          <p className="lede">A plain description of what PRAXIS stores and why. This page describes the software as built; it is not a substitute for your institution’s own data-protection assessment.</p>
        </div>
        <section className="stack ledger-line">
          <h2 style={{ fontSize: 24 }}>What is stored</h2>
          <ul>
            <li><b>Account:</b> name, email address and a bcrypt hash of your password. Passwords are never stored or logged in plain text.</li>
            <li><b>Sessions:</b> a random session token, stored only as a keyed hash on the server, with an expiry of 14 days.</li>
            <li><b>Runs:</b> the simulation state after each period, every decision you commit and anything you write in the decision register.</li>
            <li><b>Cohorts:</b> which cohorts and teams you belong to. Facilitators of a cohort can see participants’ names, email addresses, runs and registers in that cohort.</li>
            <li><b>Security records:</b> an append-only audit log of significant actions (for example, creating a run or injecting an event), and failed sign-in attempts for rate limiting.</li>
          </ul>
        </section>
        <section className="stack ledger-line">
          <h2 style={{ fontSize: 24 }}>Cookies and browser storage</h2>
          <ul>
            <li>One session cookie (<span className="mono">praxis_session</span>), HttpOnly and SameSite=Lax, set only when you sign in.</li>
            <li>Your light or dark theme choice, in your browser’s local storage.</li>
            <li>Demonstration runs, in the browser tab’s session storage. They are discarded when the tab closes and never sent to the server.</li>
          </ul>
          <p>There are no analytics, advertising or third-party tracking cookies.</p>
        </section>
        <section className="stack ledger-line">
          <h2 style={{ fontSize: 24 }}>How behaviour is used</h2>
          <p>Decisions and register entries are used to run the simulation, to produce your debrief and, if you are in a cohort, to give your facilitator suggested assessment evidence. PRAXIS does not infer personality, psychological characteristics or protected attributes from what you do.</p>
        </section>
        <section className="stack ledger-line">
          <h2 style={{ fontSize: 24 }}>Research</h2>
          <p>The database can record research consent and retention periods per workspace, but consent capture and research export are not built yet. No data is used for research today.</p>
        </section>
        <section className="stack ledger-line">
          <h2 style={{ fontSize: 24 }}>Questions and deletion</h2>
          <p>If you joined through a course, contact your facilitator or your institution first. Otherwise contact Ambidexters, the provider of PRAXIS. Self-service account deletion is not built yet.</p>
        </section>
      </div>
    </div>
  );
}
