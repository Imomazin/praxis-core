'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import type { GovernanceAction, PiDecisions, Rag } from '@/engine/pi/types';
import type { ScheduleRiskResult } from '@/engine/pi/cpm';
import type { Adapter, PiWorkspaceData, RegisterDraft } from './types';
import { Tabs, Timeline, Traces, Notices, RegisterForm, Stat, NumberField, ErrorNote } from './common';
import { Gantt, StakeholderMap, stance } from './PiVisuals';
import { LineChart, TableToggle } from '@/components/charts';
import { money, num, pct, DIFFICULTY_LABEL } from '@/lib/format';
import { ApiError } from './api';

type Tab = 'situation' | 'decide' | 'schedule' | 'evm' | 'stakeholders' | 'case';
type Section = 'intelligence' | 'risks' | 'resources' | 'governance' | 'report' | 'reasoning';

const ACTION_TEXT: Record<GovernanceAction, { title: string; text: string; costKey?: 'independentReviewCost' | 'replaceSupplierCost' | 'readinessProgrammeCost' | 'terminationCost' }> = {
  continue: { title: 'Continue as planned', text: 'No governance intervention this period.' },
  're-baseline': { title: 'Re-baseline', text: 'Reset the approved schedule and budget to the current forecast. Makes reporting honest again but spends credibility with the sponsor; repeated re-baselining costs more.' },
  'reduce-scope': { title: 'Reduce scope', text: 'Defer optional scope to a later phase. Removes work and cost but loses benefits and may upset the stakeholders who wanted it.' },
  'change-approach': { title: 'Move to a phased go-live', text: 'Pilot first, then roll out. Adds cutover and hypercare work but sharply reduces go-live incident risk.' },
  'replace-supplier': { title: 'Replace the implementation partner', text: 'Exit and onboard a new partner. Addresses supplier capacity problems at a high cost and a temporary productivity drop.', costKey: 'replaceSupplierCost' },
  escalate: { title: 'Escalate', text: 'Take an issue to a senior stakeholder. Can unblock them, but spends political capital with the sponsor.' },
  'independent-review': { title: 'Commission an independent review', text: 'Work pauses for the period while reviewers establish the true position. Reported progress is corrected and serious threats are surfaced.', costKey: 'independentReviewCost' },
  'readiness-programme': { title: 'Fund a business readiness programme', text: 'Training, super-users and communications. Raises readiness and eases resistance.', costKey: 'readinessProgrammeCost' },
  terminate: { title: 'Recommend termination', text: 'Stop the programme now. Ends the simulation; benefits not yet realised are lost.', costKey: 'terminationCost' },
};

const RAG_TEXT: Record<Rag, { word: string; icon: string }> = {
  green: { word: 'Green · on track', icon: '✓' },
  amber: { word: 'Amber · at risk', icon: '!' },
  red: { word: 'Red · off track', icon: '✕' },
};

function clone<T>(v: T): T {
  return JSON.parse(JSON.stringify(v));
}

export function PiWorkspace({ initial, adapter }: { initial: PiWorkspaceData; adapter: Adapter }) {
  const [data, setData] = useState(initial);
  const [d, setD] = useState<PiDecisions>(initial.draft);
  const [reg, setReg] = useState<RegisterDraft>(initial.draftRegister[0] ?? { category: 'governance', action: {} });
  const [tab, setTab] = useState<Tab>(initial.view.history.length ? 'situation' : 'decide');
  const [selected, setSelected] = useState<number | null>(null);
  const [busy, setBusy] = useState<'submit' | 'preview' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [risk, setRisk] = useState<ScheduleRiskResult | null>(null);
  const [saveState, setSaveState] = useState<'saved' | 'dirty' | 'saving' | 'conflict'>('saved');
  const [announce, setAnnounce] = useState('');
  const rowVersion = useRef(initial.run.rowVersion);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const { view, config, meta, run } = data;
  const cur = config.currencySymbol;
  const H = view.history;
  const finished = data.finished;
  const canDecide = !finished && (data.access === 'owner' || data.access === 'team' || data.access === 'demo');
  const nextPeriod = view.period + 1;
  const labels = useMemo(() => Array.from({ length: view.totalPeriods }, (_, i) => `P${i + 1}`), [view.totalPeriods]);
  const rec = selected ? H[selected - 1] : H.at(-1);
  const weekOf = (p: number) => `weeks ${(p - 1) * config.periodWeeks + 1}–${p * config.periodWeeks}`;

  const persist = useCallback(
    async (dd: PiDecisions, rr: RegisterDraft) => {
      if (adapter.mode !== 'server' || !canDecide) return;
      setSaveState('saving');
      try {
        const r = await adapter.saveDraft(dd, [rr], rowVersion.current);
        rowVersion.current = r.rowVersion;
        setSaveState('saved');
      } catch (e) {
        if (e instanceof ApiError && e.status === 409) setSaveState('conflict');
        else {
          setSaveState('dirty');
          setError(e instanceof Error ? e.message : 'Could not save the draft.');
        }
      }
    },
    [adapter, canDecide],
  );
  const touch = (dd: PiDecisions, rr: RegisterDraft) => {
    if (adapter.mode !== 'server') return;
    setSaveState('dirty');
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => persist(dd, rr), 1200);
  };
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);
  const update = (fn: (x: PiDecisions) => void) => {
    const next = clone(d);
    fn(next);
    setD(next);
    touch(next, reg);
  };
  const updateReg = (r: RegisterDraft) => {
    setReg(r);
    touch(d, r);
  };

  const used = d.investigateSignals.length + d.testAssumptions.reduce((a, id) => a + (config.assumptions.find((x) => x.id === id)?.test.attention ?? 0), 0) + Object.values(d.engagement).reduce((a, b) => a + b, 0);
  const budget = view.attentionPoints;
  const left = budget - used;

  const runRisk = async () => {
    setBusy('preview');
    setError(null);
    try {
      const r = await adapter.preview(d);
      if (r.lab === 'pi') setRisk(r.scheduleRisk);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Schedule risk analysis failed.');
    } finally {
      setBusy(null);
    }
  };

  const commit = async () => {
    setBusy('submit');
    setError(null);
    try {
      if (timer.current) clearTimeout(timer.current);
      const hasContent = Boolean(reg.rationale?.trim() || reg.assumptions?.length || reg.expectedConsequences?.trim());
      const entry: RegisterDraft = { ...reg, category: 'governance', action: { governance: d.governance, report: d.report, investigate: d.investigateSignals.length, tests: d.testAssumptions, mitigate: d.mitigate } };
      const out = (await adapter.submit(nextPeriod, d, hasContent ? [entry] : [])) as PiWorkspaceData;
      setData(out);
      setD(out.draft);
      setReg({ category: 'governance', action: {} });
      rowVersion.current = out.run.rowVersion;
      setSaveState('saved');
      setRisk(null);
      setSelected(null);
      setConfirming(false);
      setTab('situation');
      setAnnounce(`Period ${nextPeriod} is complete.`);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Submission failed.');
      if (e instanceof ApiError && e.status === 409) setSaveState('conflict');
    } finally {
      setBusy(null);
    }
  };

  const ev = rec?.evmReported;
  const tabs: { id: Tab; label: string; count?: number }[] = [
    { id: 'situation', label: rec ? `Situation · P${rec.period}` : 'Mobilisation' },
    ...(canDecide ? [{ id: 'decide' as Tab, label: `Decide P${nextPeriod}` }] : []),
    { id: 'schedule', label: 'Schedule' },
    { id: 'evm', label: 'Earned value' },
    { id: 'stakeholders', label: 'Stakeholders' },
    { id: 'case', label: 'Business case' },
  ];
  const newSignals = rec ? view.signals.filter((g) => g.period === rec.period) : view.signals;

  return (
    <div className="lab-pi">
      <div aria-live="polite" className="sr-only">
        {announce}
      </div>
      <section className="ws-head">
        <div className="wrap-wide inner">
          <div className="row-between">
            <div className="stack" style={{ gap: 4 }}>
              <span className="kicker">PRAXIS PI · {config.sector}</span>
              <h1 style={{ fontSize: 'clamp(26px, 3vw, 34px)' }}>{config.projectName}</h1>
              <p className="small muted">
                {config.organisation} · {DIFFICULTY_LABEL[run.difficulty]} · week {view.week} of a {config.periods * config.periodWeeks}-week window · seed <span className="mono">{run.seed}</span> · engine {run.engineVersion}
              </p>
            </div>
            <div className="row">
              {data.access === 'demo' ? <span className="tag tag-warn">Demonstration · not saved</span> : run.isPractice ? <span className="tag">Practice run</span> : <span className="tag tag-info">Assigned run</span>}
              {data.access === 'facilitator' ? <span className="tag tag-info">Facilitator view</span> : null}
              <span className={`tag ${view.status === 'active' ? 'tag-lab' : view.status === 'terminated' ? 'tag-crit' : 'tag-good'}`}>
                <span className="dot" />
                {view.status === 'active' ? `Period ${nextPeriod} open (${weekOf(nextPeriod)})` : view.status === 'terminated' ? `Terminated by ${view.terminatedBy}` : 'Completed'}
              </span>
            </div>
          </div>
          <Timeline labels={labels} completed={view.period} selected={selected} onSelect={(p) => { setSelected(p); setTab(p ? 'situation' : canDecide ? 'decide' : 'situation'); }} finished={finished} />
          {selected ? (
            <p className="small notice notice-info" style={{ margin: 0 }}>
              Reviewing period {selected} as it was reported. <button className="link-btn" type="button" onClick={() => setSelected(null)}>Return to the current period</button>
            </p>
          ) : null}
          {finished ? (
            <div className="notice notice-positive row-between">
              <span>
                <strong>The programme window has closed.</strong> The debrief reveals the true project behind the reports, when each threat was knowable and how your governance calls compare with alternatives in the same world.
              </span>
              <Link className="btn btn-lab" href={adapter.debriefHref}>
                Open the debrief
              </Link>
            </div>
          ) : null}
        </div>
      </section>

      <div className="wrap-wide ws-body">
        <div style={{ minWidth: 0 }}>
          <Tabs tabs={tabs} value={tab} onChange={setTab} label="Workspace sections" />
          <div style={{ paddingTop: 20 }} role="tabpanel" aria-label={tabs.find((t) => t.id === tab)?.label}>
            {tab === 'situation' ? (
              rec && ev ? (
                <div className="stack-lg fade-in" key={rec.period}>
                  <div className="stats" style={{ ['--cols' as string]: 6 }}>
                    <Stat label="Reported complete" value={pct(ev.percentComplete)} />
                    <Stat label="Schedule performance (SPI)" value={ev.spi.toFixed(2)} />
                    <Stat label="Cost performance (CPI)" value={ev.cpi.toFixed(2)} />
                    <Stat label="Actual cost to date" value={money(ev.ac, cur)} />
                    <Stat label="Forecast go-live" value={`wk ${num(rec.forecast.reportedFinishWeek)}`}>
                      <span className="tiny muted">approved wk {rec.forecast.baselineGoLiveWeek}</span>
                    </Stat>
                    <Stat label="Business readiness" value={pct(rec.readiness)} />
                  </div>
                  <p className="tiny muted">These figures are built from the team’s own progress reports. Reports can be optimistic; signals, tests and reviews are how you find out.</p>
                  <Notices notices={rec.notices} />
                  <div className="grid-2">
                    <div className="panel">
                      <div className="panel-head">
                        <h3>New signals</h3>
                        <span className="tiny muted">Some matter; many are noise.</span>
                      </div>
                      {newSignals.length ? (
                        <div>
                          {newSignals.map((g) => (
                            <div className="signal" key={g.id}>
                              <span className="src">{g.source}</span>
                              <div className="small">
                                {g.text}
                                {g.finding ? <div className="muted" style={{ marginTop: 4 }}>Finding: {g.finding}</div> : null}
                              </div>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <p className="small muted">Nothing new reached you this period.</p>
                      )}
                    </div>
                    <div className="panel">
                      <div className="panel-head">
                        <h3>Findings</h3>
                        <span className="tiny muted">From investigations, assumption tests and reviews.</span>
                      </div>
                      {rec.findings.length ? (
                        <ul className="list-ruled small">
                          {rec.findings.map((f, i) => (
                            <li key={i}>
                              <span className="tag" style={{ marginRight: 6 }}>{f.kind === 'assumption' ? 'Assumption test' : f.kind === 'review' ? 'Review' : 'Investigation'}</span>
                              {f.text}
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="small muted">No findings this period.</p>
                      )}
                    </div>
                  </div>
                  <div className="panel">
                    <div className="panel-head">
                      <h3>What happened, and why</h3>
                      <span className="tiny muted">Mechanism traces from the engine.</span>
                    </div>
                    <Traces traces={rec.traces} />
                  </div>
                </div>
              ) : (
                <div className="stack-lg fade-in">
                  <div className="ledger-line stack">
                    <h2>The brief</h2>
                    {meta.participantBrief.map((p, i) => (
                      <p key={i} className="measure">
                        {p}
                      </p>
                    ))}
                  </div>
                  <div className="stats" style={{ ['--cols' as string]: 4 }}>
                    <Stat label="Approved budget" value={money(view.baseline.bac, cur)} />
                    <Stat label="Contingency" value={money(view.contingencyRemaining, cur)} />
                    <Stat label="Approved go-live" value={`week ${view.baseline.goLiveWeek}`} />
                    <Stat label="Attention each period" value={`${budget} points`} />
                  </div>
                  <div className="panel">
                    <h3>Learning objectives</h3>
                    <ul style={{ marginTop: 8 }}>
                      {meta.learningObjectives.map((o, i) => (
                        <li key={i}>{o}</li>
                      ))}
                    </ul>
                  </div>
                </div>
              )
            ) : null}

            {tab === 'decide' && canDecide ? <PiDecisionForm d={d} update={update} data={data} reg={reg} setReg={updateReg} left={left} /> : null}

            {tab === 'schedule' ? (
              <div className="stack-lg fade-in">
                <div className="panel">
                  <div className="panel-head">
                    <h3>Programme schedule</h3>
                    <span className="tiny muted">Forecast bars use reported progress and planned team sizes.</span>
                  </div>
                  <Gantt config={config} view={view} />
                </div>
              </div>
            ) : null}

            {tab === 'evm' ? <EvmView data={data} /> : null}

            {tab === 'stakeholders' ? (
              <div className="stack-lg fade-in">
                <div className="panel">
                  <div className="panel-head">
                    <h3>Stakeholder map</h3>
                    <span className="tiny muted">Stance reflects what you have observed. Some stakeholders only speak candidly to people they trust.</span>
                  </div>
                  <StakeholderMap config={config} view={view} />
                </div>
                <div className="grid-2">
                  {config.stakeholders.map((k) => {
                    const sv = view.stakeholders[k.id];
                    const s = stance(sv.support);
                    return (
                      <div key={k.id} className="panel panel-tight">
                        <div className="row-between">
                          <b>{k.name}</b>
                          <span className="small">
                            {s.icon} {s.word}
                            {sv.blocking ? <span className="tag tag-crit" style={{ marginLeft: 6 }}>✕ Blocking</span> : null}
                          </span>
                        </div>
                        <div className="tiny muted">{k.role} · {k.organisation}</div>
                        <p className="small" style={{ marginTop: 6 }}>{k.description}</p>
                        <p className="tiny muted">Cares about: {k.concerns.join(', ')}</p>
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : null}

            {tab === 'case' ? <BusinessCase data={data} /> : null}
          </div>
        </div>

        <aside className="ws-rail" aria-label="Decision support">
          {canDecide ? (
            <>
              <div className="panel panel-tight stack">
                <div className="row-between">
                  <h3 style={{ fontSize: 16 }}>Attention</h3>
                  <span className={`small num ${left < 0 ? 'delta-bad' : ''}`}>
                    {used} of {budget} points
                  </span>
                </div>
                <div className="meter" role="meter" aria-valuemin={0} aria-valuemax={budget} aria-valuenow={Math.min(used, budget)} aria-label="Attention points used">
                  <span style={{ width: `${Math.min(100, (used / budget) * 100)}%` }} />
                </div>
                <p className="tiny muted">Investigations, assumption tests and stakeholder engagement all compete for the same limited attention.{left < 0 ? ' You are over budget: the last items will be dropped when the period runs.' : ''}</p>
              </div>
              <div className="panel panel-tight stack">
                <div className="row-between">
                  <h3 style={{ fontSize: 16 }}>Commit period {nextPeriod}</h3>
                  {adapter.mode === 'server' ? (
                    <span className="tiny muted" aria-live="polite">
                      {saveState === 'saving' ? 'Saving draft…' : saveState === 'dirty' ? 'Unsaved changes' : saveState === 'conflict' ? 'Changed elsewhere' : 'Draft saved'}
                    </span>
                  ) : null}
                </div>
                {saveState === 'conflict' ? (
                  <div className="notice notice-warning small">
                    A team member changed these decisions or the period moved on. <button className="link-btn" type="button" onClick={() => window.location.reload()}>Reload the latest version</button>
                  </div>
                ) : null}
                <p className="small">
                  You will report <span className={`rag rag-${d.report.status}`}>{RAG_TEXT[d.report.status].icon} {RAG_TEXT[d.report.status].word}</span> with go-live in period {d.report.forecastGoLivePeriod}
                  {d.governance.action !== 'continue' ? <> and act: <b>{ACTION_TEXT[d.governance.action].title.toLowerCase()}</b></> : null}.
                </p>
                {confirming ? (
                  <div className="row">
                    <button type="button" className="btn btn-lab" onClick={commit} disabled={busy !== null}>
                      {busy === 'submit' ? <span className="spinner" aria-hidden="true" /> : null}
                      Confirm and run period {nextPeriod}
                    </button>
                    <button type="button" className="btn btn-ghost" onClick={() => setConfirming(false)} disabled={busy !== null}>
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button type="button" className="btn btn-primary" onClick={() => setConfirming(true)} disabled={busy !== null || saveState === 'conflict'}>
                    Commit decisions for period {nextPeriod}
                  </button>
                )}
                <ErrorNote error={error} />
              </div>
              <div className="panel panel-tight stack">
                <div className="row-between">
                  <h3 style={{ fontSize: 16 }}>Schedule risk</h3>
                  <button type="button" className="btn btn-sm" onClick={runRisk} disabled={busy !== null}>
                    {busy === 'preview' ? <span className="spinner" aria-hidden="true" /> : null}
                    {risk ? 'Re-run' : 'Run 400 schedules'}
                  </button>
                </div>
                <p className="tiny muted">Monte Carlo analysis of the remaining network to go-live, using reported progress, planned team sizes, estimating ranges and the threats you have identified. It cannot see what you have not found.</p>
                {risk && risk.replicates ? (
                  <>
                    <ul className="list-plain small stack" style={{ gap: 2 }}>
                      <li>Median go-live: <b className="num">week {num(risk.p50)}</b></li>
                      <li>80% confident by: <b className="num">week {num(risk.p80)}</b></li>
                      <li>Chance of meeting approved week {view.baseline.goLiveWeek}: <b className="num">{pct(risk.probabilityOfTarget ?? 0)}</b></li>
                    </ul>
                    <LineChart
                      title="Probability of go-live by week"
                      xLabels={risk.cdf.map((c) => `wk ${c.week}`)}
                      series={[{ id: 'cdf', label: 'Probability of go-live by this week', slot: 1, values: risk.cdf.map((c) => c.probability) }]}
                      format={(v) => pct(v)}
                      height={150}
                      yMin={0}
                    />
                    <TableToggle
                      caption="Criticality index"
                      head={['Activity', 'Share of simulations on the critical path']}
                      rows={Object.entries(risk.criticality)
                        .sort((a, b) => b[1] - a[1])
                        .map(([id, v]) => [`${config.activities.find((a) => a.id === id)?.code ?? id} ${config.activities.find((a) => a.id === id)?.name ?? ''}`, pct(v)])}
                    />
                  </>
                ) : risk ? (
                  <p className="small muted">Go-live has already happened.</p>
                ) : null}
              </div>
            </>
          ) : null}
          <div className="panel panel-tight stack">
            <h3 style={{ fontSize: 16 }}>Event log</h3>
            {view.events.log.length ? (
              <ul className="list-ruled small">
                {view.events.log.slice(-6).reverse().map((e, i) => (
                  <li key={i}>
                    <span className="mono tiny muted">P{e.period}</span> <b>{e.title}</b>
                    <div className="muted">{e.description}</div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="small muted">No public events yet.</p>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Decisions
// ---------------------------------------------------------------------------

function PiDecisionForm({ d, update, data, reg, setReg, left }: { d: PiDecisions; update: (fn: (x: PiDecisions) => void) => void; data: PiWorkspaceData; reg: RegisterDraft; setReg: (r: RegisterDraft) => void; left: number }) {
  const { config, view } = data;
  const cur = config.currencySymbol;
  const [section, setSection] = useState<Section>('intelligence');
  const open = view.signals.filter((g) => !g.investigated);
  const toggle = (arr: string[], id: string, on: boolean) => (on ? [...new Set([...arr, id])] : arr.filter((x) => x !== id));
  const pending = view.changeRequests.filter((c) => c.status === 'pending');
  const avail = new Map(view.actions.map((a) => [a.action, a]));
  const identified = Object.values(view.threats).filter((t) => t.identified);
  return (
    <div className="stack-lg fade-in">
      <Tabs
        label="Decision areas"
        value={section}
        onChange={setSection}
        tabs={[
          { id: 'intelligence', label: 'Intelligence', count: open.length || undefined },
          { id: 'risks', label: 'Threats', count: identified.length || undefined },
          { id: 'resources', label: 'Resources' },
          { id: 'governance', label: 'Governance', count: pending.length || undefined },
          { id: 'report', label: 'Steering report' },
          { id: 'reasoning', label: 'Reasoning' },
        ]}
      />

      {section === 'intelligence' ? (
        <div className="stack-lg">
          <div className="decision-group">
            <div className="row-between">
              <h3>Signals to investigate</h3>
              <span className="small muted">1 attention point each · {Math.max(0, left)} left</span>
            </div>
            {open.length ? (
              <div className="stack" style={{ marginTop: 10 }}>
                {open.map((g) => {
                  const on = d.investigateSignals.includes(g.id);
                  return (
                    <label key={g.id} className="choice">
                      <input type="checkbox" checked={on} disabled={!on && left < 1} onChange={(e) => update((x) => void (x.investigateSignals = toggle(x.investigateSignals, g.id, e.target.checked)))} />
                      <span className="small">
                        <span className="src tiny muted" style={{ textTransform: 'uppercase', letterSpacing: '.06em' }}>
                          {g.source} · P{g.period}
                        </span>
                        <br />
                        {g.text}
                      </span>
                    </label>
                  );
                })}
              </div>
            ) : (
              <p className="small muted" style={{ marginTop: 8 }}>No uninvestigated signals.</p>
            )}
          </div>
          <div className="decision-group">
            <h3>Assumptions in the business case</h3>
            <div className="table-wrap" tabIndex={0} role="region" aria-label="Table (scrolls horizontally on narrow screens)" style={{ marginTop: 10 }}>
              <table className="data">
                <thead>
                  <tr>
                    <th scope="col">Assumption</th>
                    <th scope="col">Criticality</th>
                    <th scope="col">Status</th>
                    <th scope="col">Test</th>
                  </tr>
                </thead>
                <tbody>
                  {config.assumptions.map((a) => {
                    const st = view.assumptions[a.id];
                    const on = d.testAssumptions.includes(a.id);
                    return (
                      <tr key={a.id}>
                        <th scope="row" style={{ maxWidth: 340 }}>
                          {a.statement}
                          <div className="tiny muted">Owner: {a.owner}</div>
                        </th>
                        <td>{a.criticality}</td>
                        <td>
                          {st.tested ? (
                            st.finding === 'invalid' ? <span className="tag tag-crit">✕ Evidence against</span> : st.finding === 'valid' ? <span className="tag tag-good">✓ Supported</span> : <span className="tag tag-warn">? Inconclusive</span>
                          ) : (
                            <span className="muted small">Untested</span>
                          )}
                        </td>
                        <td>
                          {st.tested ? (
                            <span className="tiny muted">Tested in P{st.testedPeriod}</span>
                          ) : (
                            <label className="check small">
                              <input type="checkbox" checked={on} disabled={!on && left < a.test.attention} onChange={(e) => update((x) => void (x.testAssumptions = toggle(x.testAssumptions, a.id, e.target.checked)))} />
                              {a.test.name} ({a.test.attention} pt{a.test.attention > 1 ? 's' : ''}
                              {a.test.cost ? `, ${money(a.test.cost, cur)}` : ''})
                            </label>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
          <div className="decision-group">
            <h3>Stakeholder engagement</h3>
            <p className="small muted">Attention spent with a stakeholder builds support and trust over time. Trust opens candid conversations.</p>
            <div className="decision-grid" style={{ marginTop: 10 }}>
              {config.stakeholders.map((k) => {
                const sv = view.stakeholders[k.id];
                const s = stance(sv.support);
                return (
                  <NumberField
                    key={k.id}
                    label={k.name}
                    suffix="points"
                    min={0}
                    max={Math.max(0, (d.engagement[k.id] ?? 0) + Math.max(0, left))}
                    value={d.engagement[k.id] ?? 0}
                    onChange={(v) => update((x) => void (x.engagement[k.id] = Math.max(0, Math.round(v))))}
                    hint={`${k.role}. ${s.icon} ${s.word}${sv.blocking ? ', blocking' : ''}.`}
                  />
                );
              })}
            </div>
          </div>
        </div>
      ) : null}

      {section === 'risks' ? (
        <div className="decision-group">
          <h3>Identified threats</h3>
          {identified.length ? (
            <div className="stack" style={{ marginTop: 10 }}>
              {identified.map((t) => {
                const det = view.threatDetails[t.id];
                const on = d.mitigate.includes(t.id);
                const maxed = t.mitigations >= 2;
                return (
                  <div key={t.id} className="panel panel-tight">
                    <div className="row-between">
                      <b>{det?.name ?? t.id}</b>
                      <span className="row">
                        <span className="tag">{det?.category}</span>
                        {t.materialised ? <span className="tag tag-crit">✕ Materialised</span> : <span className="tag tag-warn">! Identified P{t.identifiedPeriod}</span>}
                      </span>
                    </div>
                    <p className="small" style={{ marginTop: 6 }}>{det?.description}</p>
                    {t.estimate ? <p className="tiny muted">Last assessed severity: {pct(t.estimate.level)} (period {t.estimate.period}).</p> : <p className="tiny muted">Severity not yet assessed. An investigation or review would estimate it.</p>}
                    {det ? (
                      <label className="check small" style={{ marginTop: 6 }}>
                        <input type="checkbox" checked={on} disabled={maxed} onChange={(e) => update((x) => void (x.mitigate = toggle(x.mitigate, t.id, e.target.checked)))} />
                        {maxed ? 'Mitigation already funded twice' : `Fund mitigation: ${det.mitigation.name} (${money(det.mitigation.cost, cur)})`}
                      </label>
                    ) : null}
                    {det ? <p className="tiny muted">{det.mitigation.description}</p> : null}
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="small muted" style={{ marginTop: 8 }}>No threats have been identified yet. That does not mean none exist.</p>
          )}
        </div>
      ) : null}

      {section === 'resources' ? (
        <div className="decision-group">
          <h3>Team sizes</h3>
          <p className="small muted">Set the target full-time equivalents for each team. Increases arrive after the hiring lag and need onboarding; reductions take effect immediately.</p>
          <div className="table-wrap" tabIndex={0} role="region" aria-label="Table (scrolls horizontally on narrow screens)" style={{ marginTop: 10 }}>
            <table className="data">
              <thead>
                <tr>
                  <th scope="col">Team</th>
                  <th scope="col" className="n">Now (FTE)</th>
                  <th scope="col" className="n">Arriving</th>
                  <th scope="col" className="n">Onboarding</th>
                  <th scope="col" className="n">Weekly rate</th>
                  <th scope="col" className="n">Target FTE</th>
                </tr>
              </thead>
              <tbody>
                {config.pools.map((p) => {
                  const st = view.pools[p.id];
                  return (
                    <tr key={p.id}>
                      <th scope="row">
                        {p.name}
                        <div className="tiny muted">{p.description}</div>
                      </th>
                      <td className="n">{num(st.fte, 1)}</td>
                      <td className="n">{num(st.pipeline.reduce((a, b) => a + b, 0), 1)}</td>
                      <td className="n">{num(st.onboarding, 1)}</td>
                      <td className="n">{money(p.ratePerWeek, cur)}</td>
                      <td className="n" style={{ width: 120 }}>
                        <label className="sr-only" htmlFor={`fte-${p.id}`}>Target FTE for {p.name}</label>
                        <input id={`fte-${p.id}`} className="input num" type="number" min={0} max={p.maxFte} step={0.5} value={d.staffing[p.id]} onChange={(e) => update((x) => void (x.staffing[p.id] = Math.max(0, Math.min(p.maxFte, Number(e.target.value) || 0))))} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {section === 'governance' ? (
        <div className="stack-lg">
          <fieldset className="decision-group" style={{ border: 0, margin: 0 }}>
            <legend>
              <h3>Governance action</h3>
            </legend>
            <div className="grid-2" style={{ marginTop: 10, gap: 10 }}>
              {(Object.keys(ACTION_TEXT) as GovernanceAction[]).map((a) => {
                const av = avail.get(a);
                const info = ACTION_TEXT[a];
                const cost = info.costKey ? config.governance[info.costKey] : 0;
                return (
                  <label key={a} className="choice">
                    <input type="radio" name="gov-action" value={a} checked={d.governance.action === a} disabled={!av?.available} onChange={() => update((x) => void (x.governance = { action: a, ...(a === 'escalate' ? { escalateTo: config.stakeholders[0].id } : {}), ...(a === 'reduce-scope' ? { scopeItems: [] } : {}) }))} />
                    <span className="small">
                      <b>{info.title}</b>
                      {cost ? <span className="muted"> · {money(cost, cur)}</span> : null}
                      <br />
                      <span className="muted">{av?.available ? info.text : av?.reason}</span>
                    </span>
                  </label>
                );
              })}
            </div>
            {d.governance.action === 'reduce-scope' ? (
              <div className="stack" style={{ marginTop: 12 }}>
                <span className="label">Scope to defer</span>
                {config.scopeItems
                  .filter((s) => !view.scopeRemoved.includes(s.id))
                  .map((s) => (
                    <label key={s.id} className="check small">
                      <input type="checkbox" checked={d.governance.scopeItems?.includes(s.id) ?? false} onChange={(e) => update((x) => void (x.governance.scopeItems = toggle(x.governance.scopeItems ?? [], s.id, e.target.checked)))} />
                      <span>
                        <b>{s.name}.</b> {s.description} Benefit given up: about {pct(s.benefitLoss)}.
                      </span>
                    </label>
                  ))}
                {!d.governance.scopeItems?.length ? <p className="tiny muted">Choose at least one item, or the action will be treated as “continue”.</p> : null}
              </div>
            ) : null}
            {d.governance.action === 'escalate' ? (
              <div className="field" style={{ marginTop: 12, maxWidth: 360 }}>
                <label htmlFor="esc">Escalate to</label>
                <select id="esc" className="select" value={d.governance.escalateTo} onChange={(e) => update((x) => void (x.governance.escalateTo = e.target.value))}>
                  {config.stakeholders.map((k) => (
                    <option key={k.id} value={k.id}>
                      {k.name} ({k.role})
                    </option>
                  ))}
                </select>
              </div>
            ) : null}
          </fieldset>
          <div className="decision-group">
            <h3>Change requests</h3>
            {pending.length ? (
              <div className="stack" style={{ marginTop: 10 }}>
                {pending.map((c) => {
                  const det = view.changeRequestDetails[c.id];
                  return (
                    <div key={c.id} className="panel panel-tight">
                      <div className="row-between">
                        <b>{det?.title}</b>
                        <span className="tiny muted">
                          Raised P{c.raisedPeriod} by {config.stakeholders.find((k) => k.id === det?.raisedBy)?.name}
                          {c.deferrals ? ` · deferred ${c.deferrals}×` : ''}
                        </span>
                      </div>
                      <p className="small" style={{ marginTop: 4 }}>{det?.description}</p>
                      <div className="row" role="radiogroup" aria-label={`Decision on ${det?.title}`} style={{ marginTop: 6 }}>
                        {(['approve', 'reject', 'defer'] as const).map((v) => (
                          <label key={v} className="check small">
                            <input type="radio" name={`cr-${c.id}`} checked={(d.changeRequests[c.id] ?? 'defer') === v} onChange={() => update((x) => void (x.changeRequests[c.id] = v))} />
                            {v === 'approve' ? 'Approve' : v === 'reject' ? 'Reject' : 'Defer'}
                          </label>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="small muted" style={{ marginTop: 8 }}>No change requests are waiting for a decision.</p>
            )}
          </div>
          <div className="decision-group">
            <h3>Contingency</h3>
            <div className="decision-grid" style={{ marginTop: 10 }}>
              <NumberField label="Request release of contingency" suffix={cur} step={10000} min={0} max={view.contingencyRemaining} value={d.contingencyRequest} onChange={(v) => update((x) => void (x.contingencyRequest = Math.max(0, Math.min(view.contingencyRemaining, v))))} hint={`${money(view.contingencyRemaining, cur)} unreleased. Finance may refuse if support is low.`} />
            </div>
          </div>
        </div>
      ) : null}

      {section === 'report' ? (
        <div className="stack-lg">
          <fieldset className="decision-group" style={{ border: 0, margin: 0 }}>
            <legend>
              <h3>Status you declare to the steering group</h3>
            </legend>
            <p className="small muted">Your declared status is compared later with the true position at the time. Optimism now becomes a credibility problem later.</p>
            <div className="row" style={{ marginTop: 10 }}>
              {(['green', 'amber', 'red'] as Rag[]).map((r) => (
                <label key={r} className="choice" style={{ minWidth: 180 }}>
                  <input type="radio" name="rag" checked={d.report.status === r} onChange={() => update((x) => void (x.report.status = r))} />
                  <span className={`rag rag-${r}`}>
                    {RAG_TEXT[r].icon} {RAG_TEXT[r].word}
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
          <div className="decision-group">
            <h3>The forecast you stand behind</h3>
            <div className="decision-grid" style={{ marginTop: 10 }}>
              <NumberField label="Go-live period" min={1} max={config.periods * 3} value={d.report.forecastGoLivePeriod} onChange={(v) => update((x) => void (x.report.forecastGoLivePeriod = Math.max(1, Math.round(v))))} hint={`Approved: period ${Math.ceil(view.baseline.goLiveWeek / config.periodWeeks)} (week ${view.baseline.goLiveWeek}). Your forecasts are scored for calibration.`} />
              <NumberField label="Forecast total cost" suffix={cur} step={10000} min={0} value={Math.round(d.report.forecastCost)} onChange={(v) => update((x) => void (x.report.forecastCost = Math.max(0, v)))} hint={`Approved budget ${money(view.baseline.bac, cur)}.`} />
            </div>
          </div>
        </div>
      ) : null}

      {section === 'reasoning' ? (
        <RegisterForm
          value={reg}
          onChange={setReg}
          category="governance"
          examples={{ assumption: 'e.g. The supplier’s weekly report is reliable', alternative: 'e.g. Commission an independent review now' }}
          predictionNote="Your go-live forecast in the steering report is the prediction checked for calibration in this laboratory."
        />
      ) : null}
      {section !== 'reasoning' ? (
        <p className="small muted">
          Record why: the <button type="button" className="link-btn" onClick={() => setSection('reasoning')}>Reasoning</button> section captures your rationale and assumptions before the period runs.
        </p>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Earned value and business case
// ---------------------------------------------------------------------------

function EvmView({ data }: { data: PiWorkspaceData }) {
  const { view, config } = data;
  const H = view.history;
  const cur = config.currencySymbol;
  if (!H.length) return <p className="empty">Earned value appears after the first period.</p>;
  const x = H.map((h) => `P${h.period}`);
  return (
    <div className="stack-lg fade-in">
      <div className="panel">
        <div className="panel-head">
          <h3>Planned value, earned value and actual cost</h3>
          <span className="tiny muted">Cumulative. Earned value uses reported progress.</span>
        </div>
        <LineChart
          title="Cumulative planned value, earned value and actual cost"
          xLabels={x}
          series={[
            { id: 'pv', label: 'Planned value', slot: 1, values: H.map((h) => h.evmReported.pv) },
            { id: 'ev', label: 'Earned value', slot: 3, values: H.map((h) => h.evmReported.ev) },
            { id: 'ac', label: 'Actual cost', slot: 2, values: H.map((h) => h.evmReported.ac) },
          ]}
          format={(v) => money(v, cur)}
          reference={{ value: view.baseline.bac, label: 'Budget at completion' }}
          yMin={0}
        />
      </div>
      <div className="grid-2">
        <div className="panel">
          <h3>Performance indices</h3>
          <LineChart
            title="Schedule and cost performance indices"
            xLabels={x}
            series={[
              { id: 'spi', label: 'SPI', slot: 1, values: H.map((h) => h.evmReported.spi) },
              { id: 'cpi', label: 'CPI', slot: 2, values: H.map((h) => h.evmReported.cpi) },
            ]}
            format={(v) => v.toFixed(2)}
            reference={{ value: 1, label: 'On plan' }}
          />
        </div>
        <div className="panel">
          <h3>Estimate at completion</h3>
          <LineChart title="Estimate at completion by period" xLabels={x} series={[{ id: 'eac', label: 'Estimate at completion', slot: 1, values: H.map((h) => h.evmReported.eac) }]} format={(v) => money(v, cur)} reference={{ value: view.baseline.bac, label: 'Budget' }} />
        </div>
      </div>
      <div className="table-wrap panel" tabIndex={0} role="region" aria-label="Table (scrolls horizontally on narrow screens)">
        <table className="data">
          <caption>Earned value by period (reported basis)</caption>
          <thead>
            <tr>
              <th scope="col">Period</th>
              <th scope="col" className="n">PV</th>
              <th scope="col" className="n">EV</th>
              <th scope="col" className="n">AC</th>
              <th scope="col" className="n">SPI</th>
              <th scope="col" className="n">CPI</th>
              <th scope="col" className="n">SPI(t)</th>
              <th scope="col" className="n">EAC</th>
              <th scope="col" className="n">TCPI</th>
            </tr>
          </thead>
          <tbody>
            {H.map((h) => (
              <tr key={h.period}>
                <th scope="row">{h.label}</th>
                <td className="n">{money(h.evmReported.pv, cur)}</td>
                <td className="n">{money(h.evmReported.ev, cur)}</td>
                <td className="n">{money(h.evmReported.ac, cur)}</td>
                <td className="n">{h.evmReported.spi.toFixed(2)}</td>
                <td className="n">{h.evmReported.cpi.toFixed(2)}</td>
                <td className="n">{h.evmReported.spiT.toFixed(2)}</td>
                <td className="n">{money(h.evmReported.eac, cur)}</td>
                <td className="n">{Number.isFinite(h.evmReported.tcpi) ? h.evmReported.tcpi.toFixed(2) : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function BusinessCase({ data }: { data: PiWorkspaceData }) {
  const { view, config } = data;
  const cur = config.currencySymbol;
  const b = config.benefits;
  return (
    <div className="stack-lg fade-in">
      <div className="stats" style={{ ['--cols' as string]: 4 }}>
        <Stat label="Approved budget" value={money(view.baseline.bac, cur)}>
          <span className="tiny muted">baseline v{view.baseline.version}{view.rebaselines ? ` · re-baselined ${view.rebaselines}×` : ''}</span>
        </Stat>
        <Stat label="Actual cost to date" value={money(view.actualCost, cur)} />
        <Stat label="Contingency released / left" value={`${money(view.contingencyReleased, cur)} / ${money(view.contingencyRemaining, cur)}`} />
        <Stat label="Benefits realised" value={money(view.benefitsRealised, cur)}>
          <span className="tiny muted">adoption {pct(view.adoption)}</span>
        </Stat>
      </div>
      <div className="grid-2">
        <div className="panel">
          <h3>The benefits case</h3>
          <p className="small" style={{ marginTop: 6 }}>{b.description}</p>
          <ul className="list-plain small stack" style={{ gap: 2, marginTop: 8 }}>
            <li>At full adoption: <b className="num">{money(b.perPeriodAtFullAdoption, cur)}</b> per period</li>
            <li>Appraisal horizon after go-live: <b className="num">{b.appraisalPeriods}</b> periods</li>
            <li>Approach: <b>{view.approach === 'phased' ? 'phased (pilot first)' : 'big-bang cutover'}</b></li>
            <li>Go-live: <b>{view.goLive.period ? `period ${view.goLive.period}${view.goLive.incident ? ', with a serious incident' : ''}` : 'not yet'}</b></li>
          </ul>
          <p className="tiny muted" style={{ marginTop: 8 }}>Benefits depend on the assumptions behind them. Untested assumptions are risks to the case, not facts.</p>
        </div>
        <div className="panel">
          <h3>Scope and change</h3>
          <ul className="list-ruled small" style={{ marginTop: 6 }}>
            {config.scopeItems.map((s) => (
              <li key={s.id}>
                <div className="row-between">
                  <b>{s.name}</b>
                  {view.scopeRemoved.includes(s.id) ? <span className="tag tag-warn">Deferred</span> : <span className="tag">In scope</span>}
                </div>
                <div className="muted">{s.description}</div>
              </li>
            ))}
            {view.changeRequests
              .filter((c) => c.status !== 'pending')
              .map((c) => (
                <li key={c.id}>
                  <div className="row-between">
                    <b>{view.changeRequestDetails[c.id]?.title}</b>
                    <span className={`tag ${c.status === 'approved' ? 'tag-good' : 'tag-crit'}`}>{c.status === 'approved' ? '✓ Approved' : '✕ Rejected'} P{c.decidedPeriod}</span>
                  </div>
                </li>
              ))}
          </ul>
        </div>
      </div>
    </div>
  );
}
