import { FULL_CATALOGUE } from '@/server/catalogue';
import Link from 'next/link';
import { LABS } from '@/lib/labs';
import { health } from '@/server/health';

import { EnginePreviewLazy } from '@/home/EnginePreviewLazy';
import { CommandHeroArt } from '@/home/CommandHeroArt';

export const dynamic = 'force-dynamic';

export default async function Home() {
  const { ready } = await health();
  const count = (lab: string) => FULL_CATALOGUE.filter((e) => e.lab === lab).length;
  return (
    <>
      <div className="cmd lab-capstone">
        <section className="cmd-hero" aria-labelledby="hero-h">
          <div className="inner">
            <div className="stack-lg">
              <span className="cmd-eyebrow"><b>Ambidexters · PRAXIS</b> · experiential management laboratory</span>
              <h1 id="hero-h">
                Take command of <em>one company</em>. Live with every decision.
              </h1>
              <p className="lede">
                Commit to a strategy, win the board&rsquo;s approval, run initiatives whose reports drift from the truth, and steer the whole enterprise through eight quarters. Every number reconciles, and afterwards you see exactly what was hidden and why it went the way it did.
              </p>
              <div className="row">
                <Link className="btn btn-lab btn-lg" href="/scenarios/capstone-kestrel">
                  {ready ? 'Enter the capstone' : 'Explore the capstone'}
                </Link>
                <Link className="btn btn-lg" href="/demo/core-kestrel">
                  Try PRAXIS CORE, no account needed
                </Link>
                <Link className="btn btn-ghost btn-lg" href="/teaching">
                  For instructors
                </Link>
              </div>
              <p className="tiny muted">{ready ? 'The capstone needs an account because its hidden state stays on the server.' : 'Capstone play is temporarily unavailable until institutional setup is complete.'} PRAXIS CORE and PI run as browser demonstrations.</p>
            </div>
            <CommandHeroArt />
          </div>
        </section>
        <section className="cmd-pillars" aria-label="What the capstone involves">
          <article className="cmd-pillar"><span className="cmd-eyebrow"><b>01</b> Boardroom</span><h3>A board that has to be persuaded</h3><p>Commit to a competitive posture. Initiatives above the delegated limit need board approval, which depends on its confidence in you.</p></article>
          <article className="cmd-pillar"><span className="cmd-eyebrow"><b>02</b> Programmes</span><h3>Projects that behave like projects</h3><p>Costs and durations are uncertain, teams report optimistically, and benefits arrive only after completion. Audits cost attention.</p></article>
          <article className="cmd-pillar"><span className="cmd-eyebrow"><b>03</b> Intelligence</span><h3>Facts, forecasts and rumours</h3><p>Every inbox item is labelled by kind and reliability. You cannot investigate everything; findings arrive a quarter later.</p></article>
          <article className="cmd-pillar"><span className="cmd-eyebrow"><b>04</b> Debrief</span><h3>The reveal</h3><p>When the campaign ends, see true costs against business cases, which rumours were false, and how the board judged you, quarter by quarter.</p></article>
        </section>
      </div>

      <section className="section">
        <div className="wrap stack-lg">
          <div className="row-between">
            <h2>The laboratories</h2>
            <Link className="small" href="/status#labs">
              What is built and what is not
            </Link>
          </div>
          <ol className="lab-index">
            {LABS.map((l) => (
              <li key={l.key} className={`lab-${l.key}`} data-status={l.status}>
                <span className="code">{l.code}</span>
                <div className="body">
                  <div>
                    <span className="name">{l.name}</span>
                    <h3>{l.title}</h3>
                  </div>
                  <p className="ink2">{l.summary}</p>
                  <div className="stack" style={{ gap: 8, alignItems: 'start' }}>
                    {l.status === 'available' && l.href ? (
                      <>
                        <span className={l.key === 'capstone' && !ready ? 'tag tag-warn' : 'tag tag-good'}>{l.key === 'capstone' && !ready ? 'Institutional setup required' : ready ? 'Available' : 'Formative demonstration available'} · {count(l.key)} scenario{count(l.key) === 1 ? '' : 's'}</span>
                        <Link className="btn btn-sm btn-lab" href={l.href}>
                          Enter the laboratory
                        </Link>
                      </>
                    ) : l.status === 'practice' && l.href ? (
                      <>
                        <span className="tag tag-warn">{ready ? 'Formative and saved runs' : 'Formative practice'} · 3 scenarios</span>
                        <Link className="btn btn-sm btn-lab" href={l.href}>Enter the laboratory</Link>
                      </>
                    ) : (
                      <span className="tag">In development</span>
                    )}
                  </div>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="section" style={{ background: 'var(--paper-sunk)' }}>
        <div className="wrap grid-2" style={{ alignItems: 'center' }}>
          <div className="stack">
            <span className="kicker plain">Try one decision</span>
            <h2>A price, a marketing budget, and 120 possible quarters</h2>
            <p className="lede">
              The same engine that runs saved, assessed runs. Move the sliders and simulate: you see a range of outcomes, because demand and competitors are uncertain, and because a good decision can still meet a bad quarter.
            </p>
          </div>
          <EnginePreviewLazy />
        </div>
      </section>

      <section className="section">
        <div className="wrap stack-lg">
          <div className="row-between">
            <h2>After you decide</h2>
            <Link className="small" href="/method">
              How the simulations work
            </Link>
          </div>
          <div className="method-grid">
            <div>
              <h3>Mechanism traces</h3>
              <p className="small ink2">Each period records what bound, fired or fed back: a capacity limit, a supplier disruption, a stakeholder losing trust. Explanations come from the engine, not from a narrator.</p>
            </div>
            <div>
              <h3>Counterfactual branches</h3>
              <p className="small ink2">After the run, change one decision in any period and replay the rest in the same random world. The original is never altered.</p>
            </div>
            <div>
              <h3>Decision quality, not just outcome</h3>
              <p className="small ink2">Your decisions are replayed in other random worlds. A sound strategy that met bad luck is shown as exactly that.</p>
            </div>
            <div>
              <h3>Exact replay</h3>
              <p className="small ink2">Every run is a pure function of its seed, scenario version and decisions. Any period can be rebuilt and verified against its stored fingerprint.</p>
            </div>
          </div>
        </div>
      </section>

      <section className="section-tight" style={{ borderTop: '1px solid var(--rule)' }}>
        <div className="wrap row-between">
          <p className="small ink2 measure">
            PRAXIS is in active development. The status page lists what is implemented and tested, which integrations are live, and what is planned. Scenario organisations are fictional.
          </p>
          <Link className="btn btn-sm" href="/status">
            Implementation status
          </Link>
        </div>
      </section>
    </>
  );
}
