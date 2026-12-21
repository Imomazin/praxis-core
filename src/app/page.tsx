import Link from 'next/link';
import { LABS } from '@/lib/labs';
import { CATALOGUE } from '@/engine/registry';
import { EnginePreviewLazy } from '@/home/EnginePreviewLazy';

export default function Home() {
  const count = (lab: string) => CATALOGUE.filter((e) => e.lab === lab).length;
  return (
    <>
      <section className="hero-home">
        <div className="wrap stack-lg">
          <span className="kicker plain">Ambidexters · PRAXIS · experiential management laboratory</span>
          <h1>
            Run the organisation. Then see <em>exactly why</em> it went the way it did.
          </h1>
          <p className="lede">
            Make interdependent decisions under uncertainty, in a model where every number reconciles. Afterwards, trace the mechanisms, branch from any period to test an alternative, and separate the quality of your decisions from the luck of the draw.
          </p>
          <div className="row">
            <Link className="btn btn-primary btn-lg" href="/demo/core-kestrel">
              Try PRAXIS CORE, no account needed
            </Link>
            <Link className="btn btn-lg" href="/demo/pi-northbridge">
              Try PRAXIS PI
            </Link>
            <Link className="btn btn-ghost btn-lg" href="/teaching">
              For instructors
            </Link>
          </div>
        </div>
      </section>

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
                        <span className="tag tag-good">✓ Available · {count(l.key)} scenario{count(l.key) === 1 ? '' : 's'}</span>
                        <Link className="btn btn-sm btn-lab" href={l.href}>
                          Enter the laboratory
                        </Link>
                      </>
                    ) : l.status === 'practice' && l.href ? (
                      <>
                        <span className="tag tag-warn">Formative practice · 3 scenarios</span>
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
