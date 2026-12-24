'use client';

import { useId, useState } from 'react';
import { LineChart } from '@/components/charts';
import {
  OPERATIONS_SCENARIOS, OPERATIONS_VERSION, initialOperations, defaultOperations, stepOperations,
  operationsMetrics, branchOperations, comparePolicies, type OperationsScenario,
  type OperationsDecision, type OperationsState,
} from '@/engine/operations/model';
import styles from './operations.module.css';

const integer = (v: number) => Math.round(v).toLocaleString('en-GB');
const money = (v: number) => (v < 0 ? '-' : '') + '£' + integer(Math.abs(v));
const percent = (v: number) => (v * 100).toFixed(1) + '%';
const pp = (v: number) => (v > 0 ? '+' : '') + (v * 100).toFixed(1) + ' pp';
type Comparison = ReturnType<typeof comparePolicies>;
const DEFAULT_SEED = 20471;

export function Controls({ scenario, value, onChange, disabled }: { scenario: OperationsScenario; value: OperationsDecision; onChange: (d: OperationsDecision) => void; disabled?: boolean }) {
  const id = useId();
  const fields: { key: keyof OperationsDecision; label: string; max: number; step: number; ratio?: boolean; hint: string }[] = [
    { key: 'order', label: 'Standard purchase order', max: scenario.demand * 3, step: 1, hint: 'Units ordered now, delivered after supplier lead time.' },
    { key: 'secondaryShare', label: 'Secondary supplier share', max: 1, step: .05, ratio: true, hint: 'Shorter lead time and lower modelled carbon, higher price.' },
    { key: 'express', label: 'Express order', max: scenario.demand, step: 1, hint: 'Expensive one-week delivery; subject to rare delays.' },
    { key: 'production', label: 'Production target', max: scenario.capacity * 2, step: 1, hint: 'Actual output depends on components, equipment and defects.' },
    { key: 'overtime', label: 'Overtime capacity', max: .5, step: .05, ratio: true, hint: 'Increases capacity, fatigue, cost and quality risk.' },
    { key: 'maintenance', label: 'Maintenance intensity', max: 1, step: .05, ratio: true, hint: 'Uses capacity now; improves subsequent equipment condition.' },
    { key: 'inspection', label: 'Quality control intensity', max: 1, step: .05, ratio: true, hint: 'Reduces the modelled defect rate at a cost.' },
  ];
  return <fieldset className={styles.controls} disabled={disabled}>
    <legend className="sr-only">Weekly decision settings</legend>
    {fields.map(f => <div key={f.key} className={styles.control}>
      <div className={styles.controlLabel}><label htmlFor={id + f.key}>{f.label}</label><output htmlFor={id + f.key}>{f.ratio ? percent(value[f.key]) : integer(value[f.key]) + ' units'}</output></div>
      <input id={id + f.key} type="range" min={0} max={f.max} step={f.step} value={value[f.key]} onChange={e => onChange({ ...value, [f.key]: Number(e.target.value) })} aria-describedby={id + f.key + '-hint'} aria-valuetext={f.ratio ? percent(value[f.key]) : integer(value[f.key]) + ' units'} />
      <span id={id + f.key + '-hint'} className="tiny muted">{f.hint}</span>
    </div>)}
  </fieldset>;
}
export function Metric({ title, value, detail }: { title: string; value: string; detail: string }) {
  return <div className={styles.metric}><span>{title}</span><strong>{value}</strong><small>{detail}</small></div>;
}
export function Flow({ scenario: s, state }: { scenario: OperationsScenario; state: OperationsState }) {
  const last = state.history.at(-1);
  const nodes = [
    { name: 'Inbound supply', value: state.pipeline.reduce((n, p) => n + p.units, 0), unit: 'units in transit', detail: `Primary ${s.primaryLead} wk · secondary ${s.secondaryLead} wk` },
    { name: 'Components', value: state.raw, unit: 'units on hand', detail: last ? `${integer(last.received)} received this week` : 'Opening inventory' },
    { name: 'Assembly', value: last?.good ?? 0, unit: 'good units produced', detail: `${percent(state.condition)} equipment condition` },
    { name: 'Finished goods', value: state.stock, unit: 'units on hand', detail: last ? `${integer(last.shipped)} shipped this week` : 'Opening inventory' },
    { name: 'Customers', value: state.backlog, unit: 'units backordered', detail: last ? `${integer(last.demand)} new orders this week` : 'No outstanding orders' },
  ];
  return <section className={styles.flow} aria-label="Supply network state">
    {nodes.map((n, i) => <div className={styles.flowNode} key={n.name}>
      <span className={styles.flowLabel}>{n.name}</span><strong>{integer(n.value)}</strong><span>{n.unit}</span><small>{n.detail}</small>
      {i < nodes.length - 1 && <span className={styles.connector} aria-hidden="true">→</span>}
    </div>)}
  </section>;
}
function DeltaTable({ original, branch }: { original: OperationsState; branch: OperationsState }) {
  const a = operationsMetrics(original), b = operationsMetrics(branch);
  return <div className="table-wrap" tabIndex={0} role="region" aria-label="Table (scrolls horizontally on narrow screens)"><table className="data">
    <caption className="sr-only">Same-world original and counterfactual comparison</caption>
    <thead><tr><th scope="col">Measure</th><th scope="col">Original</th><th scope="col">Alternative</th><th scope="col">Change</th></tr></thead>
    <tbody>
      <tr><th scope="row">Immediate service</th><td>{percent(a.service)}</td><td>{percent(b.service)}</td><td>{pp(b.service-a.service)}</td></tr>
      <tr><th scope="row">Operating outlays</th><td>{money(a.totalCost)}</td><td>{money(b.totalCost)}</td><td>{money(b.totalCost-a.totalCost)}</td></tr>
      <tr><th scope="row">Modelled emissions</th><td>{integer(a.carbon)} kg</td><td>{integer(b.carbon)} kg</td><td>{integer(b.carbon-a.carbon)} kg</td></tr>
      <tr><th scope="row">Cancelled demand</th><td>{integer(a.cancelled)}</td><td>{integer(b.cancelled)}</td><td>{integer(b.cancelled-a.cancelled)}</td></tr>
      <tr><th scope="row">Ending backlog</th><td>{integer(a.backlog)}</td><td>{integer(b.backlog)}</td><td>{integer(b.backlog-a.backlog)}</td></tr>
    </tbody>
  </table></div>;
}
function PolicyTable({ result: r }: { result: Comparison }) {
  return <div className="stack">
    <p className="small ink2">{r.n} paired random worlds. Each policy is repeated every week for the full scenario. The ranges are simulated 10th to 90th percentiles, not empirical confidence intervals.</p>
    <div className="table-wrap" tabIndex={0} role="region" aria-label="Table (scrolls horizontally on narrow screens)"><table className="data">
      <caption className="sr-only">Paired policy experiment results</caption>
      <thead><tr><th scope="col">Measure</th><th scope="col">Default mean (P10–P90)</th><th scope="col">Your policy mean (P10–P90)</th><th scope="col">Mean paired change</th></tr></thead>
      <tbody>
        <tr><th scope="row">Immediate service</th><td>{percent(r.first.service.mean)} ({percent(r.first.service.p10)}–{percent(r.first.service.p90)})</td><td>{percent(r.second.service.mean)} ({percent(r.second.service.p10)}–{percent(r.second.service.p90)})</td><td>{pp(r.paired.service.mean)}</td></tr>
        <tr><th scope="row">Operating outlays</th><td>{money(r.first.cost.mean)} ({money(r.first.cost.p10)}–{money(r.first.cost.p90)})</td><td>{money(r.second.cost.mean)} ({money(r.second.cost.p10)}–{money(r.second.cost.p90)})</td><td>{money(r.paired.cost.mean)}</td></tr>
        <tr><th scope="row">Emissions (kg)</th><td>{integer(r.first.carbon.mean)} ({integer(r.first.carbon.p10)}–{integer(r.first.carbon.p90)})</td><td>{integer(r.second.carbon.mean)} ({integer(r.second.carbon.p10)}–{integer(r.second.carbon.p90)})</td><td>{integer(r.paired.carbon.mean)}</td></tr>
        <tr><th scope="row">All three targets met</th><td>{percent(r.firstTargetRate)}</td><td>{percent(r.secondTargetRate)}</td><td>{pp(r.secondTargetRate-r.firstTargetRate)}</td></tr>
      </tbody>
    </table></div>
  </div>;
}

export function OperationsLab({ initialScenarioId }: { initialScenarioId?: string }) {
  const initial = OPERATIONS_SCENARIOS.find(x => x.id === initialScenarioId) ?? OPERATIONS_SCENARIOS[0];
  const [scenarioId, setScenarioId] = useState(initial.id);
  const [seed, setSeed] = useState(DEFAULT_SEED);
  const [state, setState] = useState(() => initialOperations(initial, DEFAULT_SEED));
  const [decision, setDecision] = useState(() => defaultOperations(initial));
  const [branchWeek, setBranchWeek] = useState(1);
  const [branch, setBranch] = useState<{ week: number; state: OperationsState } | null>(null);
  const [comparison, setComparison] = useState<Comparison | null>(null);
  const s = OPERATIONS_SCENARIOS.find(x => x.id === state.scenarioId)!;
  const last = state.history.at(-1), metrics = operationsMetrics(state), finished = state.week === s.weeks;
  const reset = () => {
    const next = OPERATIONS_SCENARIOS.find(x => x.id === scenarioId)!;
    const nextSeed = Number.isSafeInteger(seed) ? seed : DEFAULT_SEED;
    setState(initialOperations(next, nextSeed)); setDecision(defaultOperations(next)); setBranch(null); setComparison(null); setBranchWeek(1);
  };
  const change = (d: OperationsDecision) => { setDecision(d); setBranch(null); setComparison(null); };
  const advance = () => { setState(stepOperations(s, state, decision)); setBranch(null); };
  const exportRun = () => {
    const blob = new Blob([JSON.stringify({ engineVersion: OPERATIONS_VERSION, scenario: s, state, metrics }, null, 2)], { type: 'application/json' });
    const href = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = href; a.download = `praxis-operations-${s.id}-${state.seed}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(href), 1000);
  };
  return <div className={`wrap lab-operations ${styles.lab}`} id="operations-workspace">
    <section className={styles.setup} aria-label="Configure a new practice run">
      <div className="stack"><h2>Mission control</h2><p className="small ink2">Formative practice, no account needed. Runs remain in this page until you restart or leave. Export before leaving to retain the record.</p></div>
      <label className="field">Scenario<select className="select" value={scenarioId} onChange={e => setScenarioId(e.target.value)}>{OPERATIONS_SCENARIOS.map(x => <option value={x.id} key={x.id}>{x.name}</option>)}</select></label>
      <label className="field">World seed<input className="input num" type="number" step="1" value={seed} onChange={e => setSeed(Number(e.target.value))} /></label>
      <button type="button" className="btn" onClick={reset}>{state.week ? 'Restart run (clears results)' : 'Start selected run'}</button>
    </section>
    <section className={styles.brief}>
      <div className="stack"><span className="small ink2">{s.context}</span><h2>{s.name}</h2><p>{s.description}</p><p className="small ink2">{s.objective}</p></div>
      <div className={styles.week}><span>{finished ? 'Simulation complete' : 'Next operating week'}</span><strong>{finished ? s.weeks : state.week + 1}<small> / {s.weeks}</small></strong><progress value={state.week} max={s.weeks} aria-label="Completed simulation weeks" /><span>World {state.seed}</span></div>
    </section>
    <section className={styles.kpis} aria-label="Performance to date" aria-live="polite">
      <Metric title="Immediate service" value={state.week ? percent(metrics.service) : 'Not yet measured'} detail={`Target ≥ ${percent(s.serviceTarget)}`} />
      <Metric title="Operating outlays" value={money(metrics.totalCost)} detail={`Full run budget ${money(s.costTarget)}`} />
      <Metric title="Modelled emissions" value={integer(metrics.carbon) + ' kg'} detail={`Full run limit ${integer(s.carbonTarget)} kg`} />
      <Metric title="Unfulfilled backlog" value={integer(metrics.backlog)} detail={`${integer(metrics.cancelled)} cumulative cancellations`} />
    </section>
    <Flow scenario={s} state={state} />
    <div className={styles.mainGrid}>
      <section className="panel stack">
        <div className="row-between"><h3>{finished ? 'Decision experiment settings' : 'Operating decisions'}</h3><button type="button" className="btn btn-sm" onClick={() => change(defaultOperations(s))}>Reset settings</button></div>
        <Controls scenario={s} value={decision} onChange={change} />
        <button className="btn btn-lab btn-lg" type="button" disabled={finished} onClick={advance}>{finished ? 'Run completed' : `Commit week ${state.week + 1} decisions`}</button>
        <p className="tiny muted">{finished ? 'Change settings to run historical branches or policy experiments below.' : 'The decision is committed before this week’s demand, arrivals and equipment events are revealed.'}</p>
      </section>
      <section className="stack-lg">
        <div className="panel stack" aria-live="polite">
          <div className="row-between"><h3>{last ? `Week ${last.week} operational report` : 'Opening position'}</h3>{last && <span className="tag">{last.delayed ? 'Inbound delayed' : 'Inbound reviewed'}</span>}</div>
          {last ? <>
            <div className={styles.reportGrid}><Metric title="Demand" value={integer(last.demand)} detail={`${integer(last.immediate)} filled immediately`} /><Metric title="Production" value={integer(last.good)} detail={`${integer(last.scrap)} scrapped of ${integer(last.attempted)}`} /><Metric title="Capacity" value={integer(last.effectiveCapacity)} detail={`${integer(last.received)} units arrived`} /><Metric title="Week outlays" value={money(last.totalCost)} detail={`${integer(last.carbon)} kg emissions`} /></div>
            <h4>What changed</h4>
            {last.trace.length ? <ul className="small">{last.trace.map(t => <li key={t}>{t}</li>)}</ul> : <p className="small">No material disruptions or constraints were recorded.</p>}
          </> : <p className="small ink2">Expected weekly market demand is {integer(s.demand)} units. Nominal capacity is {integer(s.capacity)} units. Standard orders cannot arrive in the ordering week.</p>}
        </div>
        <div className="panel stack">
          <h3>Inbound commitments</h3>
          {state.pipeline.length ? <div className="table-wrap" tabIndex={0} role="region" aria-label="Table (scrolls horizontally on narrow screens)"><table className="data"><caption className="sr-only">Outstanding orders</caption><thead><tr><th>Source</th><th>Units</th><th>Ordered</th><th>Expected week</th></tr></thead><tbody>{[...state.pipeline].sort((a,b) => a.arrival-b.arrival).map(p => <tr key={p.source + p.ordered}><td>{p.source}</td><td>{integer(p.units)}</td><td>{p.ordered}</td><td>{p.arrival}</td></tr>)}</tbody></table></div> : <p className="small muted">No outstanding purchase orders.</p>}
        </div>
        {last && <div className="panel stack">
          <h3>Cost composition, week {last.week}</h3>
          {Object.entries(last.costs).map(([key, value]) => <div className={styles.costLine} key={key}><span>{key}</span><div aria-hidden="true" className={styles.costTrack}><div style={{ width: 100 * value / Math.max(1,last.totalCost) + '%' }} /></div><span className="num">{money(value)}</span></div>)}
        </div>}
      </section>
    </div>
    {state.week > 0 && <section className="panel stack-lg">
      <div className="row-between"><h2>Operating history</h2><button className="btn btn-sm" type="button" onClick={exportRun}>Export run JSON</button></div>
      <div className="grid-2" style={{ gap: 24 }}>
        <div className="stack"><h3>Demand and immediate fulfilment</h3><LineChart title="Demand and immediate fulfilment" xLabels={state.history.map(w => 'W'+w.week)} series={[{id:'demand',label:'Demand',values:state.history.map(w=>w.demand),slot:1},{id:'service',label:'Immediately filled',values:state.history.map(w=>w.immediate),slot:3}]} format={integer} yMin={0} /></div>
        <div className="stack"><h3>Inventory and backlog</h3><LineChart title="Inventory and backlog" xLabels={state.history.map(w => 'W'+w.week)} series={[{id:'raw',label:'Components',values:state.history.map(w=>w.raw),slot:1},{id:'stock',label:'Finished stock',values:state.history.map(w=>w.stock),slot:3},{id:'backlog',label:'Backlog',values:state.history.map(w=>w.backlog),slot:2}]} format={integer} yMin={0} /></div>
      </div>
      <details><summary>Weekly results and decisions</summary><div className="table-wrap" tabIndex={0} role="region" aria-label="Table (scrolls horizontally on narrow screens)"><table className="data"><caption className="sr-only">Weekly operating records</caption><thead><tr><th>Week</th><th>Order</th><th>Secondary</th><th>Express</th><th>Production target</th><th>Demand</th><th>Immediate</th><th>Stock</th><th>Backlog</th><th>Outlay</th></tr></thead><tbody>{state.history.map(w => <tr key={w.week}><th scope="row">{w.week}</th><td>{w.decision.order}</td><td>{percent(w.decision.secondaryShare)}</td><td>{w.decision.express}</td><td>{w.decision.production}</td><td>{w.demand}</td><td>{w.immediate}</td><td>{w.stock}</td><td>{w.backlog}</td><td>{money(w.totalCost)}</td></tr>)}</tbody></table></div></details>
    </section>}
    <section className={styles.experiments}>
      <div className="panel stack">
        <h2>Historical branch</h2><p className="small ink2">Replace the selected week’s decision with the current settings. Later choices and random demand stay fixed. The original run is untouched.</p>
        <label className="field">Week to replace<select className="select" value={branchWeek} onChange={e => {setBranchWeek(Number(e.target.value));setBranch(null);}} disabled={!state.week}>{state.history.length ? state.history.map(w => <option key={w.week} value={w.week}>Week {w.week}</option>) : <option value={1}>No completed weeks</option>}</select></label>
        <button type="button" className="btn" disabled={!state.week} onClick={() => setBranch({ week: branchWeek, state: branchOperations(s,state,branchWeek,decision) })}>Replay alternative decision</button>
        {branch && <div className="stack"><h3>Alternative at week {branch.week}</h3><DeltaTable original={state} branch={branch.state}/></div>}
      </div>
      <div className="panel stack"><h2>Policy stress test</h2><p className="small ink2">Compare the current settings with the scenario’s default policy across 64 paired full-run worlds. This is not a forecast of real operations.</p><button type="button" className="btn" onClick={() => setComparison(comparePolicies(s,state.seed,defaultOperations(s),decision,64))}>Compare policies in 64 worlds</button>{comparison && <PolicyTable result={comparison}/>}</div>
    </section>
    <section className="panel stack"><h2>Debrief</h2><p>{finished ? 'Compare your realised results against the scenario’s three targets. A target missed in one world does not establish that a decision was poor.' : 'Complete the run to judge its performance against all three full-run targets.'}</p>
      {finished && <ul><li>Immediate service: {metrics.service >= s.serviceTarget ? 'Target met' : 'Below target'} ({percent(metrics.service)})</li><li>Operating outlays: {metrics.totalCost <= s.costTarget ? 'Within budget' : 'Over budget'} ({money(metrics.totalCost)})</li><li>Modelled emissions: {metrics.carbon <= s.carbonTarget ? 'Within limit' : 'Above limit'} ({integer(metrics.carbon)} kg)</li></ul>}
      <h3>Discuss the decisions</h3><ol className="small"><li>Which constraint caused the greatest loss of immediate service? Which periods support your explanation?</li><li>When did the cost of holding stock outweigh the protection it offered?</li><li>Would the same sourcing mix work across the paired random worlds? Explain the service, cost and carbon trade-off.</li><li>How would a different model of quality, cancellation or emissions change your recommendation?</li></ol>
      <details><summary>Model assumptions and limitations</summary><p className="small ink2">Fictional scenario parameters are illustrative, not empirically calibrated. One component is consumed for each attempted unit. Shortages become backorders and a share is cancelled each week. Freight emissions are booked when orders are placed; production emissions are booked on attempt. Operating outlays include committed purchases and modelled shortage penalties, not revenue, accrual profit or full lifecycle carbon. Food shelf life, multi-product networks and institutional assessment are not yet modelled. Model version: {OPERATIONS_VERSION}.</p></details>
    </section>
  </div>;
}
