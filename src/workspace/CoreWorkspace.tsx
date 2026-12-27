'use client';
import { EXEC_ROLES, mergeSections, sectionOwners } from '@/engine/roles';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import type { CoreDecisions, PeriodRecord, WorkforcePool } from '@/engine/core/types';
import type { PreviewResult } from '@/engine/core/analysis';
import type { Adapter, CoreWorkspaceData, RegisterDraft } from './types';
import { Tabs, Timeline, Traces, Notices, RegisterForm, StatementsView, Stat, NumberField, ErrorNote } from './common';
import { EnterpriseMap } from './EnterpriseMap';
import { BudgetFields, BudgetVarianceView, MaturityLadder } from './DebtBudget';
import { LineChart, IntervalChart } from '@/components/charts';
import { compact, money, num, pct, signed, DIFFICULTY_LABEL } from '@/lib/format';
import { ApiError } from './api';
import { DIFFICULTY_PROFILES } from '@/engine/kernel/types';

type Tab = 'situation' | 'decide' | 'statements' | 'market' | 'operations' | 'trends';
const POOL_LABEL: Record<WorkforcePool, string> = { operations: 'Operations', sales: 'Sales', rnd: 'R&D', support: 'Support' };
const PREDICTION_METRICS = [
  { id: 'revenue', label: 'Revenue' },
  { id: 'netIncome', label: 'Net income' },
  { id: 'cash', label: 'Cash' },
  { id: 'marketShare', label: 'Market share' },
  { id: 'fillRate', label: 'Fill rate' },
  { id: 'satisfaction', label: 'Satisfaction' },
];

function quarterLabel(startYear: number, startQuarter: number, period: number) {
  const q0 = startQuarter - 1 + (period - 1);
  return `Q${(q0 % 4) + 1} ${startYear + Math.floor(q0 / 4)}`;
}

function clone<T>(v: T): T {
  return JSON.parse(JSON.stringify(v));
}

export function CoreWorkspace({ initial, adapter }: { initial: CoreWorkspaceData; adapter: Adapter }) {
  const [data, setData] = useState(initial);
  const [d, setD] = useState<CoreDecisions>(initial.draft);
  const [reg, setReg] = useState<RegisterDraft>(initial.draftRegister[0] ?? { category: 'integrated', action: {} });
  const [tab, setTab] = useState<Tab>(initial.view.history.length ? 'situation' : 'decide');
  const [selected, setSelected] = useState<number | null>(null);
  const [busy, setBusy] = useState<'submit' | 'preview' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [preview, setPreview] = useState<PreviewResult | null>(null);
  const [saveState, setSaveState] = useState<'saved' | 'dirty' | 'saving' | 'conflict'>('saved');
  const [announce, setAnnounce] = useState('');
  const rowVersion = useRef(initial.run.rowVersion);
  const dirtyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const { view, config, meta, run } = data;
  const cur = config.currencySymbol;
  const H = view.history;
  const finished = data.finished;
  const canDecide = !finished && (data.access === 'owner' || data.access === 'team' || data.access === 'demo');
  const rights = data.rights?.enforced ? data.rights : null;
  const canCommit = !rights || rights.canCommit;
  const ceoName = rights?.team.find((t) => t.role === 'Chief executive')?.name ?? 'The chief executive';
  const nextPeriod = view.period + 1;
  const labels = useMemo(() => Array.from({ length: view.totalPeriods }, (_, i) => quarterLabel(config.startYear, config.startQuarter, i + 1)), [config, view.totalPeriods]);
  const rec: PeriodRecord | undefined = selected ? H[selected - 1] : H.at(-1);
  const prevRec: PeriodRecord | undefined = rec ? H[rec.period - 2] : undefined;
  const mts = config.archetype === 'make_to_stock';

  // ---- draft persistence (server mode; shared with team members) ----
  const persist = useCallback(
    async (dd: CoreDecisions, rr: RegisterDraft) => {
      if (adapter.mode !== 'server' || !canDecide) return;
      setSaveState('saving');
      try {
        const r = await adapter.saveDraft(dd, [rr], rowVersion.current);
        rowVersion.current = r.rowVersion;
        if (rights && r.draft) setD((cur) => mergeSections(r.draft as CoreDecisions, cur, rights.sections));
        setSaveState('saved');
      } catch (e) {
        if (e instanceof ApiError && e.status === 409) setSaveState('conflict');
        else {
          setSaveState('dirty');
          setError(e instanceof Error ? e.message : 'Could not save the draft.');
        }
      }
    },
    [adapter, canDecide, rights],
  );
  // With team roles, follow teammates' areas and the chief executive's commit.
  const dRef = useRef(d);
  dRef.current = d;
  useEffect(() => {
    if (!rights || finished || !adapter.reload) return;
    const from = data.run.currentPeriod;
    const id = setInterval(async () => {
      try {
        const out = (await adapter.reload!()) as CoreWorkspaceData;
        if (out.run.currentPeriod > from) {
          setData(out);
          setD(out.draft);
          rowVersion.current = out.run.rowVersion;
          setAnnounce('The chief executive committed the quarter.');
        } else if (out.draft) setD(mergeSections(out.draft, dRef.current, rights.sections));
      } catch {
        /* the next tick retries */
      }
    }, 6000);
    return () => clearInterval(id);
  }, [rights, finished, adapter, data.run.currentPeriod]);
  const touch = (dd: CoreDecisions, rr: RegisterDraft) => {
    setPreview(null);
    if (adapter.mode !== 'server') return;
    setSaveState('dirty');
    if (dirtyTimer.current) clearTimeout(dirtyTimer.current);
    dirtyTimer.current = setTimeout(() => persist(dd, rr), 1200);
  };
  useEffect(() => () => void (dirtyTimer.current && clearTimeout(dirtyTimer.current)), []);

  const update = (fn: (x: CoreDecisions) => void) => {
    const next = clone(d);
    fn(next);
    setD(next);
    touch(next, reg);
  };
  const updateReg = (r: RegisterDraft) => {
    setReg(r);
    touch(d, r);
  };

  const runPreview = async () => {
    setBusy('preview');
    setError(null);
    try {
      const r = await adapter.preview(d);
      if (r.lab === 'core') setPreview(r.preview);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Preview failed.');
    } finally {
      setBusy(null);
    }
  };

  const commit = async () => {
    setBusy('submit');
    setError(null);
    try {
      if (dirtyTimer.current) clearTimeout(dirtyTimer.current);
      const entry: RegisterDraft = {
        ...reg,
        category: 'integrated',
        action: {
          prices: Object.fromEntries(Object.entries(d.commercial.products).map(([k, v]) => [k, v.price])),
          marketing: Object.values(d.commercial.products).reduce((a, p) => a + p.marketing, 0),
          capacityOrders: d.operations.capacityOrders,
          hires: d.people.hires,
          termDebtChange: d.finance.termDebtChange,
        },
      };
      const hasContent = Boolean(reg.rationale?.trim() || reg.assumptions?.length || reg.predictions?.length || reg.expectedConsequences?.trim());
      const out = (await adapter.submit(nextPeriod, d, hasContent ? [entry] : [])) as CoreWorkspaceData;
      setData(out);
      setD(out.draft);
      setReg({ category: 'integrated', action: {} });
      rowVersion.current = out.run.rowVersion;
      setSaveState('saved');
      setPreview(null);
      setSelected(null);
      setConfirming(false);
      setTab('situation');
      setAnnounce(`${labels[nextPeriod - 1]} results are in.`);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Submission failed.');
      if (e instanceof ApiError && e.status === 409) setSaveState('conflict');
    } finally {
      setBusy(null);
    }
  };

  const k = rec?.kpis;
  const pk = prevRec?.kpis;
  const delta = (a?: number, b?: number, f: (v: number) => string = compact) => (a !== undefined && b !== undefined ? { value: a - b, text: `${signed(a - b, f)} vs previous` } : undefined);

  const tabs: { id: Tab; label: string; count?: number }[] = [
    { id: 'situation', label: rec ? `Situation · ${rec.label}` : 'Opening position' },
    ...(canDecide ? [{ id: 'decide' as Tab, label: `Decide ${labels[nextPeriod - 1] ?? ''}` }] : []),
    { id: 'statements', label: 'Statements' },
    { id: 'market', label: 'Market' },
    { id: 'operations', label: 'Operations and people' },
    { id: 'trends', label: 'Trends', count: H.length || undefined },
  ];

  return (
    <div className={`lab-core`}>
      <div aria-live="polite" className="sr-only">
        {announce}
      </div>
      <section className="ws-head">
        <div className="wrap-wide inner">
          <div className="row-between">
            <div className="stack" style={{ gap: 4 }}>
              <span className="kicker">PRAXIS CORE · {config.industry}</span>
              <h1 style={{ fontSize: 'clamp(26px, 3vw, 34px)' }}>{config.companyName}</h1>
              <p className="small muted">
                {meta.title} · {DIFFICULTY_LABEL[run.difficulty]} · seed <span className="mono">{run.seed}</span> · engine {run.engineVersion}
              </p>
            </div>
            <div className="row">
              {data.access === 'demo' ? <span className="tag tag-warn">Demonstration · not saved</span> : run.isPractice ? <span className="tag">Practice run</span> : <span className="tag tag-info">Assigned run</span>}
              {data.access === 'facilitator' ? <span className="tag tag-info">Facilitator view</span> : null}
              <span className={`tag ${view.status === 'active' ? 'tag-lab' : view.status === 'insolvent' ? 'tag-crit' : 'tag-good'}`}>
                <span className="dot" />
                {view.status === 'active' ? `${labels[nextPeriod - 1]} decisions open` : view.status === 'insolvent' ? 'Insolvent' : 'Completed'}
              </span>
            </div>
          </div>
          <Timeline labels={labels} completed={view.period} selected={selected} onSelect={(p) => { setSelected(p); setTab(p ? 'situation' : canDecide ? 'decide' : 'situation'); }} finished={finished} />
          {selected ? (
            <p className="small notice notice-info" style={{ margin: 0 }}>
              Reviewing {labels[selected - 1]} as it was recorded. Completed periods cannot be changed. <button className="link-btn" type="button" onClick={() => setSelected(null)}>Return to the current period</button>
            </p>
          ) : null}
          {finished ? (
            <div className="notice notice-positive row-between">
              <span>
                <strong>The simulation has ended.</strong> The debrief reveals hidden conditions, separates decision quality from luck and lets you branch from any quarter to test an alternative.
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
              rec && k ? (
                <div className="stack-lg fade-in" key={rec.period}>
                  <div className="stats" style={{ ['--cols' as string]: 6 }}>
                    <Stat label="Revenue" value={money(k.revenue, cur)} delta={delta(k.revenue, pk?.revenue, (v) => money(v, cur))} />
                    <Stat label="Net income" value={money(k.netIncome, cur)} delta={delta(k.netIncome, pk?.netIncome, (v) => money(v, cur))} />
                    <Stat label="Cash" value={money(k.cash, cur)} delta={delta(k.cash, pk?.cash, (v) => money(v, cur))} />
                    <Stat label="Market share" value={pct(k.marketShare, 1)} delta={delta(k.marketShare, pk?.marketShare, (v) => `${(v * 100).toFixed(1)}pt`)} />
                    <Stat label={config.archetype === 'subscription' ? 'Service level' : 'Fill rate'} value={pct(config.archetype === 'subscription' ? k.serviceLevel : k.fillRate)} delta={delta(k.fillRate, pk?.fillRate, (v) => `${(v * 100).toFixed(1)}pt`)} />
                    <Stat label="Customer satisfaction" value={pct(k.satisfaction)} delta={delta(k.satisfaction, pk?.satisfaction, (v) => `${(v * 100).toFixed(1)}pt`)} />
                  </div>
                  <Notices notices={rec.notices} />
                  <div className="panel">
                    <div className="panel-head">
                      <h3>Enterprise map · {rec.label}</h3>
                      <span className="tiny muted">Flows drawn from this quarter’s record. Width shows volume.</span>
                    </div>
                    <EnterpriseMap record={rec} config={config} />
                  </div>
                  <div className="panel">
                    <div className="panel-head">
                      <h3>What bound, fired or fed back this quarter</h3>
                      <span className="tiny muted">Mechanism traces from the engine. They explain; they do not assign single causes.</span>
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
                    <Stat label="Opening cash" value={money(view.balances.cash, cur)} />
                    <Stat label="Term debt" value={money(-view.balances.termDebt, cur)} />
                    <Stat label="Revolving credit limit" value={money(config.finance.revolverLimit, cur)} />
                    <Stat label="Quarters to run" value={String(view.totalPeriods)} />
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

            {tab === 'decide' && canDecide ? (
              <CoreDecisionForm
                d={d}
                update={update}
                data={data}
                reg={reg}
                setReg={updateReg}
                locked={
                  rights
                    ? {
                        sections: new Set([...['commercial', 'operations', 'supply', 'people', 'innovation', 'finance'].filter((s) => !rights.sections.includes(s)), ...(rights.canCommit ? [] : ['reasoning'])]),
                        reason: (s) => {
                          if (s === 'reasoning') return 'Read only: the chief executive keeps the team’s decision record.';
                          const ownerLabel = EXEC_ROLES.find((r) => r.id === sectionOwners('core')[s])?.label;
                          const o = rights.team.find((t) => t.role === ownerLabel) ?? rights.team.find((t) => t.role === 'Chief executive');
                          return rights.sections.length ? `Read only: ${o ? `${o.name} (${o.role.toLowerCase()})` : 'another director'} decides this area.` : 'Read only: you have no executive role in this team. Ask your facilitator to assign one.';
                        },
                      }
                    : undefined
                }
              />
            ) : null}

            {tab === 'statements' ? (
              rec ? (
                <>
                  <StatementsView s={rec.statements} cur={cur} label={rec.label} />
                  <BudgetVarianceView history={view.history} cur={cur} />
                </>
              ) : (
                <p className="empty">Statements appear after the first quarter is run.</p>
              )
            ) : null}

            {tab === 'market' ? <MarketView data={data} rec={rec} labels={labels} /> : null}
            {tab === 'operations' ? <OperationsView data={data} rec={rec} /> : null}
            {tab === 'trends' ? <TrendsView data={data} labels={labels} /> : null}
          </div>
        </div>

        <aside className="ws-rail" aria-label="Decision support">
          {canDecide ? (
            <>
              <div className="panel panel-tight stack">
                <div className="row-between">
                  <h3 style={{ fontSize: 16 }}>Commit {labels[nextPeriod - 1]}</h3>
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
                <p className="small muted">Once committed, the quarter runs and cannot be undone. Your decisions and reasoning enter the decision register.</p>
                {!reg.rationale?.trim() ? <p className="small notice notice-info">No rationale recorded yet. You can commit without one, but your reasoning will be assessed as absent for this quarter.</p> : null}
                {rights ? <p className="small">Your role: <strong>{EXEC_ROLES.find((r) => r.id === rights.role)?.label ?? 'none assigned'}</strong>. {canCommit ? 'You commit the quarter for the team.' : `Your areas save automatically; ${ceoName} commits the quarter.`}</p> : null}
                {!canCommit ? null : confirming ? (
                  <div className="row">
                    <button type="button" className="btn btn-lab" onClick={commit} disabled={busy !== null}>
                      {busy === 'submit' ? <span className="spinner" aria-hidden="true" /> : null}
                      Confirm and run {labels[nextPeriod - 1]}
                    </button>
                    <button type="button" className="btn btn-ghost" onClick={() => setConfirming(false)} disabled={busy !== null}>
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button type="button" className="btn btn-primary" onClick={() => setConfirming(true)} disabled={busy !== null || saveState === 'conflict'}>
                    Commit decisions for {labels[nextPeriod - 1]}
                  </button>
                )}
                <ErrorNote error={error} />
              </div>
              {!DIFFICULTY_PROFILES[run.difficulty as keyof typeof DIFFICULTY_PROFILES]?.previewAllowed ? (
                <div className="panel panel-tight stack">
                  <h3 style={{ fontSize: 16 }}>Preview next quarter</h3>
                  <p className="small muted">Not available at {DIFFICULTY_LABEL[run.difficulty]} difficulty: you decide without a simulated preview, as an executive would.</p>
                </div>
              ) : (
              <div className="panel panel-tight stack">
                <div className="row-between">
                  <h3 style={{ fontSize: 16 }}>Preview next quarter</h3>
                  <button type="button" className="btn btn-sm" onClick={runPreview} disabled={busy !== null}>
                    {busy === 'preview' ? <span className="spinner" aria-hidden="true" /> : null}
                    {preview ? 'Re-run' : 'Run 120 worlds'}
                  </button>
                </div>
                <p className="tiny muted">Your draft is simulated in 120 alternative random worlds. The result is a range, not a forecast; competitors and demand can still surprise you.</p>
                {preview ? (
                  <>
                    <IntervalChart
                      title="Next-quarter outcome ranges for this draft"
                      note="Thin line: 10th to 90th percentile. Shaded band: middle half. Dashed line: reference."
                      format={(v) => money(v, cur)}
                      rows={[
                        { label: 'Revenue', ...preview.metrics.revenue },
                        { label: 'Net income', ...preview.metrics.netIncome, reference: 0, referenceLabel: 'Break-even' },
                        { label: 'Closing cash', ...preview.metrics.cash, reference: config.finance.minimumCash, referenceLabel: 'Minimum cash' },
                      ]}
                    />
                    <IntervalChart title="Operating outcome ranges" format={(v) => pct(v, 1)} rows={[{ label: 'Market share', ...preview.metrics.marketShare }, { label: 'Fill rate', ...preview.metrics.fillRate }]} />
                    <ul className="list-plain small stack" style={{ gap: 2 }}>
                      <li>Chance of drawing the revolver: <b className="num">{pct(preview.probabilityRevolver)}</b></li>
                      <li>Chance of an emergency loan: <b className="num">{pct(preview.probabilityEmergency)}</b></li>
                      <li>Chance of turning customers away: <b className="num">{pct(preview.probabilityStockout)}</b></li>
                    </ul>
                  </>
                ) : null}
              </div>
              )}
            </>
          ) : null}
          <div className="panel panel-tight stack">
            <h3 style={{ fontSize: 16 }}>Event log</h3>
            {view.events.log.length ? (
              <ul className="list-ruled small">
                {view.events.log.slice(-6).reverse().map((e, i) => (
                  <li key={i}>
                    <span className="mono tiny muted">{labels[e.period - 1]}</span> <b>{e.title}</b>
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
// Decision form
// ---------------------------------------------------------------------------

export function CoreDecisionForm({
  d,
  update,
  data,
  reg,
  setReg,
  capacityNote,
  locked,
}: {
  d: CoreDecisions;
  update: (fn: (x: CoreDecisions) => void) => void;
  data: { config: CoreWorkspaceData['config']; view: Omit<CoreWorkspaceData['view'], 'seed'> };
  reg: RegisterDraft;
  setReg: (r: RegisterDraft) => void;
  /** When set, direct capacity orders are replaced by this explanation (capacity comes from elsewhere). */
  capacityNote?: string;
  /** Decision areas this member may not change (team roles). The server enforces this; here they are read-only. */
  locked?: { sections: ReadonlySet<string>; reason: (section: string) => string };
}) {
  const { config, view } = data;
  const cur = config.currencySymbol;
  const mts = config.archetype === 'make_to_stock';
  const svc = config.archetype === 'capacity_service';
  const last = view.lastDecisions;
  const [section, setSection] = useState<'commercial' | 'operations' | 'supply' | 'people' | 'innovation' | 'finance' | 'reasoning'>('commercial');
  const was = (v: number, f: (x: number) => string) => `Last quarter ${f(v)}`;
  const allocTotal = Object.values(d.supply.allocation).reduce((a, b) => a + b, 0);
  return (
    <div className="stack-lg fade-in">
      <Tabs
        label="Decision areas"
        value={section}
        onChange={setSection}
        tabs={[
          { id: 'commercial', label: 'Commercial' },
          { id: 'operations', label: 'Operations' },
          { id: 'supply', label: 'Supply' },
          { id: 'people', label: 'People' },
          { id: 'innovation', label: 'Innovation' },
          { id: 'finance', label: 'Finance' },
          { id: 'reasoning', label: 'Reasoning' },
        ]}
      />
      {locked?.sections.has(section) ? (
        <p className="notice small" role="note">
          {locked.reason(section)}
        </p>
      ) : null}
      <fieldset className="bare-fieldset stack-lg" disabled={locked?.sections.has(section) ?? false}>
      <legend className="sr-only">{section} decisions</legend>
      {section === 'commercial' ? (
        <div className="stack-lg">
          {config.products.map((p) => {
            const st = view.products.find((x) => x.id === p.id)!;
            const dp = d.commercial.products[p.id];
            const lp = last.commercial.products[p.id];
            return (
              <div key={p.id} className="decision-group">
                <div className="row-between">
                  <h3>{p.name}</h3>
                  <span className="small muted">
                    {st.locked
                      ? 'Not yet launched'
                      : [
                          `Quality ${pct(st.quality)}`,
                          `${num(p.labourHoursPerUnit, p.labourHoursPerUnit < 1 ? 2 : 0)} labour hours per unit`,
                          p.materialKits ? `${num(p.materialKits, 1)} material kits per unit` : null,
                          p.unitVariableCost > 0 ? `${money(p.unitVariableCost, cur, { compact: false })} direct cost per unit` : null,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                  </span>
                </div>
                {st.locked ? (
                  <p className="small muted">Available once the innovation pipeline delivers it and you choose to launch.</p>
                ) : (
                  <div className="decision-grid" style={{ marginTop: 10 }}>
                    <NumberField label="Price" suffix={cur} value={dp.price} step={p.basePrice >= 100 ? 1 : 0.05} min={0} onChange={(v) => update((x) => void (x.commercial.products[p.id].price = v))} hint={was(lp.price, (v) => money(v, cur, { compact: false, dp: 2 }))} />
                    <NumberField label="Marketing spend" suffix={`${cur} per quarter`} value={dp.marketing} step={1000} min={0} onChange={(v) => update((x) => void (x.commercial.products[p.id].marketing = v))} hint={was(lp.marketing, (v) => money(v, cur))} />
                    <div className="field">
                      <span className="label">In market</span>
                      <label className="check">
                        <input type="checkbox" checked={dp.active} onChange={(e) => update((x) => void (x.commercial.products[p.id].active = e.target.checked))} />
                        Sell this product next quarter
                      </label>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
          <div className="decision-group">
            <h3>Channel and terms</h3>
            <div className="decision-grid" style={{ marginTop: 10 }}>
              <NumberField label="Customer credit terms" suffix="days" value={d.commercial.creditTermsDays} min={0} max={120} onChange={(v) => update((x) => void (x.commercial.creditTermsDays = v))} hint="Longer terms win business buyers but tie up cash in receivables." />
              <NumberField label="Channel investment" suffix={`${cur} per quarter`} value={d.commercial.channelInvestment} step={1000} min={0} onChange={(v) => update((x) => void (x.commercial.channelInvestment = v))} hint={was(last.commercial.channelInvestment, (v) => money(v, cur))} />
            </div>
          </div>
        </div>
      ) : null}

      {section === 'operations' ? (
        <div className="stack-lg">
          {mts ? (
            <div className="decision-group">
              <h3>Production plan</h3>
              <p className="small muted">
                {view.lines} lines × {num(config.operations.unitsPerLinePerQuarter)} units nominal capacity per quarter, before availability, condition and labour limits.
              </p>
              <div className="decision-grid" style={{ marginTop: 10 }}>
                {config.products.map((p) =>
                  view.products.find((x) => x.id === p.id)?.locked ? null : (
                    <NumberField key={p.id} label={p.name} suffix="units" value={d.operations.production[p.id] ?? 0} step={100} min={0} onChange={(v) => update((x) => void (x.operations.production[p.id] = v))} hint={`In stock ${num(view.finishedUnits[p.id] ?? 0)}`} />
                  ),
                )}
              </div>
            </div>
          ) : null}
          <div className="decision-group">
            <h3>Capacity and condition</h3>
            <div className="decision-grid" style={{ marginTop: 10 }}>
{capacityNote ? <p className="small notice notice-info">{capacityNote}</p> :               <NumberField label={mts ? 'Order new production lines' : 'Order capacity blocks'} value={d.operations.capacityOrders} min={0} max={10} onChange={(v) => update((x) => void (x.operations.capacityOrders = Math.round(v)))} hint={`${money(config.operations.lineCapex, cur)} each; arrives after ${config.operations.lineLeadTimeQuarters} quarter(s).`} />}
              <NumberField label="Maintenance" suffix={cur} value={d.operations.maintenance} step={1000} min={0} onChange={(v) => update((x) => void (x.operations.maintenance = v))} hint={`Condition now ${pct(view.condition)}. Neglect raises breakdown risk later.`} />
              <NumberField label="Process improvement" suffix={cur} value={d.operations.processImprovement} step={1000} min={0} onChange={(v) => update((x) => void (x.operations.processImprovement = v))} hint={`Capability now ${pct(view.processCapability)}. Returns diminish.`} />
              <NumberField label="Maximum overtime" suffix="share of hours" value={d.operations.overtimePolicy} step={0.05} min={0} max={0.25} onChange={(v) => update((x) => void (x.operations.overtimePolicy = v))} hint="0 to 0.25. Sustained overtime raises workload and turnover." />
              {svc ? <NumberField label="Subcontract excess demand" suffix="share" value={d.operations.subcontractShare} step={0.05} min={0} max={1} onChange={(v) => update((x) => void (x.operations.subcontractShare = v))} hint="At a premium; quality depends on partners." /> : null}
            </div>
          </div>
        </div>
      ) : null}

      {section === 'supply' ? (
        <div className="stack-lg">
          <div className="decision-group">
            <div className="row-between">
              <h3>Supplier allocation</h3>
              <span className={`small ${Math.abs(allocTotal - 1) > 0.001 ? 'muted' : 'muted'}`}>Shares are normalised to 100% (currently {pct(allocTotal)}).</span>
            </div>
            <div className="table-wrap" tabIndex={0} role="region" aria-label="Table (scrolls horizontally on narrow screens)" style={{ marginTop: 10 }}>
              <table className="data">
                <thead>
                  <tr>
                    <th scope="col">Supplier</th>
                    <th scope="col" className="n">Unit cost</th>
                    <th scope="col" className="n">Lead time</th>
                    <th scope="col" className="n">Observed on-time</th>
                    <th scope="col" className="n">Share of orders</th>
                  </tr>
                </thead>
                <tbody>
                  {config.suppliers.map((s) => {
                    const st = view.suppliers.find((x) => x.id === s.id)!;
                    return (
                      <tr key={s.id}>
                        <th scope="row">
                          <b>{s.name}</b>
                          <div className="tiny muted">{s.description}</div>
                        </th>
                        <td className="n">{money(st.price, cur, { compact: false, dp: 2 })}</td>
                        <td className="n">{s.leadTimeWeeks} wk</td>
                        <td className="n">{pct(st.onTimeRate)}</td>
                        <td className="n" style={{ width: 130 }}>
                          <label className="sr-only" htmlFor={`alloc-${s.id}`}>Share of orders for {s.name}</label>
                          <input id={`alloc-${s.id}`} className="input num" type="number" step={0.05} min={0} max={1} value={Math.round((d.supply.allocation[s.id] ?? 0) * 100) / 100} onChange={(e) => update((x) => void (x.supply.allocation[s.id] = Number(e.target.value) || 0))} />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <p className="tiny muted" style={{ marginTop: 6 }}>True supplier reliability is not shown: you see each supplier’s observed on-time record, as a buyer would.</p>
          </div>
          <div className="decision-group">
            <h3>Policy</h3>
            <div className="decision-grid" style={{ marginTop: 10 }}>
              <NumberField label="Materials safety stock" suffix="weeks" value={d.supply.safetyStockWeeks} step={0.5} min={0} max={26} onChange={(v) => update((x) => void (x.supply.safetyStockWeeks = v))} hint="Buffers disruption; costs holding and cash." />
              <div className="field">
                <label htmlFor="contract">Purchasing contract</label>
                <select id="contract" className="select" value={d.supply.contract} onChange={(e) => update((x) => void (x.supply.contract = e.target.value as 'spot' | 'fixed'))}>
                  <option value="spot">Spot prices (follow the commodity index)</option>
                  <option value="fixed">Fixed-price annual contract (premium, stable)</option>
                </select>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {section === 'people' ? (
        <div className="stack-lg">
          <div className="decision-group">
            <h3>Workforce</h3>
            <div className="table-wrap" tabIndex={0} role="region" aria-label="Table (scrolls horizontally on narrow screens)" style={{ marginTop: 10 }}>
              <table className="data">
                <thead>
                  <tr>
                    <th scope="col">Team</th>
                    <th scope="col" className="n">Headcount</th>
                    <th scope="col" className="n">Arriving</th>
                    <th scope="col" className="n">Engagement</th>
                    <th scope="col" className="n">Skill</th>
                    <th scope="col" className="n">Workload</th>
                    <th scope="col" className="n">Hire (+) / release (−)</th>
                  </tr>
                </thead>
                <tbody>
                  {(Object.keys(POOL_LABEL) as WorkforcePool[]).map((pool) => {
                    const p = view.pools[pool];
                    return (
                      <tr key={pool}>
                        <th scope="row">{POOL_LABEL[pool]}</th>
                        <td className="n">{num(p.headcount)}</td>
                        <td className="n">{num(p.pipeline.reduce((a, b) => a + b, 0))}</td>
                        <td className="n">{pct(p.engagement)}</td>
                        <td className="n">{pct(p.skill)}</td>
                        <td className={`n ${p.workload > 1.1 ? 'delta-bad' : ''}`}>{pct(p.workload)}</td>
                        <td className="n" style={{ width: 120 }}>
                          <label className="sr-only" htmlFor={`hire-${pool}`}>Hires for {POOL_LABEL[pool]}</label>
                          <input id={`hire-${pool}`} className="input num" type="number" step={1} value={d.people.hires[pool]} onChange={(e) => update((x) => void (x.people.hires[pool] = Math.round(Number(e.target.value) || 0)))} />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <p className="tiny muted" style={{ marginTop: 6 }}>
              Hires arrive after {config.people.hireLagQuarters} quarter(s) and start below full productivity. Releases take effect immediately and cost {config.people.severanceQuarters} quarter(s) of pay; they also affect the engagement of those who stay.
            </p>
          </div>
          <div className="decision-group">
            <h3>Pay and development</h3>
            <div className="decision-grid" style={{ marginTop: 10 }}>
              <NumberField label="Pay relative to market" suffix="1.00 = market" value={d.people.wageIndex} step={0.01} min={0.7} max={1.5} onChange={(v) => update((x) => void (x.people.wageIndex = v))} hint="Below-market pay raises turnover; above-market pay lifts engagement with diminishing returns." />
              <NumberField label="Training per person" suffix={cur} value={d.people.trainingPerHead} step={50} min={0} onChange={(v) => update((x) => void (x.people.trainingPerHead = v))} hint="Skill builds slowly and decays without reinforcement." />
            </div>
          </div>
        </div>
      ) : null}

      {section === 'innovation' ? (
        <div className="decision-group">
          <h3>Exploit and explore</h3>
          <p className="small muted measure">Incremental R&amp;D improves the quality of current products. Exploration builds towards a new product through an uncertain, delayed process: spending does not guarantee success.</p>
          <div className="decision-grid" style={{ marginTop: 10 }}>
            <NumberField label="Incremental R&D" suffix={cur} value={d.innovation.incremental} step={1000} min={0} onChange={(v) => update((x) => void (x.innovation.incremental = v))} hint={was(last.innovation.incremental, (v) => money(v, cur))} />
            <NumberField label="Exploration" suffix={cur} value={d.innovation.exploration} step={1000} min={0} onChange={(v) => update((x) => void (x.innovation.exploration = v))} hint={`Pipeline so far ${money(view.innovation.explorationStock, cur)} over ${view.innovation.explorationQuarters} quarter(s).`} />
            <div className="field">
              <span className="label">New product launch</span>
              <label className="check">
                <input type="checkbox" disabled={!view.innovation.productReady || view.innovation.launched} checked={d.innovation.launch} onChange={(e) => update((x) => void (x.innovation.launch = e.target.checked))} />
                {view.innovation.launched ? 'Already launched' : view.innovation.productReady ? 'Launch next quarter' : 'Not ready yet'}
              </label>
            </div>
          </div>
        </div>
      ) : null}

      {section === 'finance' ? (
        <div className="decision-group">
          <h3>Funding and distribution</h3>
          <div className="decision-grid" style={{ marginTop: 10 }}>
            <NumberField label="Term debt change" suffix={`${cur}, + draw / − repay`} value={d.finance.termDebtChange} step={10000} onChange={(v) => update((x) => void (x.finance.termDebtChange = v))} hint={`Outstanding ${money(-view.balances.termDebt, cur)}. Lenders cap debt at ${config.finance.maxDebtToEbitda}× EBITDA.`} />
            <NumberField label="Equity issue" suffix={cur} value={d.finance.equityIssue} step={10000} min={0} onChange={(v) => update((x) => void (x.finance.equityIssue = v))} />
            <NumberField label="Dividend" suffix={cur} value={d.finance.dividend} step={10000} min={0} onChange={(v) => update((x) => void (x.finance.dividend = v))} />
            <NumberField label="Supplier payment terms" suffix="days" value={d.finance.payablesDays} min={15} max={120} onChange={(v) => update((x) => void (x.finance.payablesDays = v))} hint="Stretching payables frees cash but strains supplier relationships." />
          </div>
          <p className="small muted" style={{ marginTop: 10 }}>
            If cash falls below {money(config.finance.minimumCash, cur)}, the revolving facility (limit {money(config.finance.revolverLimit, cur)}) is drawn automatically; beyond that an emergency loan at a punitive rate. Repeated emergency funding ends in insolvency.
            {config.finance.debtSchedule ? ` New term debt is repayable ${config.finance.debtSchedule.newDrawTermQuarters} quarters after it is drawn; voluntary repayments retire the earliest maturities first.` : ''}
          </p>
        </div>
      ) : null}
      {section === 'finance' && view.debt ? (
        <MaturityLadder tranches={view.debt.tranches} period={view.period} totalPeriods={view.totalPeriods} labelFor={(p) => quarterLabel(config.startYear, config.startQuarter, p)} cur={cur} />
      ) : null}
      {section === 'finance' ? <BudgetFields d={d} update={update} cur={cur} /> : null}

      {section === 'reasoning' ? <RegisterForm value={reg} onChange={setReg} category="integrated" predictionMetrics={PREDICTION_METRICS} /> : null}
      </fieldset>
      {section !== 'reasoning' ? (
        <p className="small muted">
          Record why: the <button type="button" className="link-btn" onClick={() => setSection('reasoning')}>Reasoning</button> section captures your rationale, assumptions and predictions before the quarter runs.
        </p>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Market, operations and trends
// ---------------------------------------------------------------------------

function MarketView({ data, rec, labels }: { data: CoreWorkspaceData; rec?: PeriodRecord; labels: string[] }) {
  const { config, view } = data;
  const cur = config.currencySymbol;
  const H = view.history;
  if (!rec) return <p className="empty">Market results appear after the first quarter.</p>;
  const firms = [{ id: 'you', label: config.companyName }, ...rec.competitorView.map((c) => ({ id: c.id, label: c.name }))].slice(0, 4);
  return (
    <div className="stack-lg fade-in">
      <div className="panel">
        <div className="panel-head">
          <h3>Market share over time</h3>
          <span className="tiny muted">Competitor shares are market estimates, as you would see them.</span>
        </div>
        <LineChart
          title="Market share by firm"
          xLabels={H.map((h) => h.label)}
          series={firms.map((f, i) => ({
            id: f.id,
            label: f.label,
            slot: ((i % 4) + 1) as 1 | 2 | 3 | 4,
            values: H.map((h) => (f.id === 'you' ? h.kpis.marketShare : h.competitorView.find((c) => c.id === f.id)?.shareEstimate ?? null)),
          }))}
          format={(v) => pct(v, 0)}
          yMin={0}
        />
      </div>
      <div className="table-wrap panel" tabIndex={0} role="region" aria-label="Table (scrolls horizontally on narrow screens)">
        <table className="data">
          <caption>Segments · {rec.label}</caption>
          <thead>
            <tr>
              <th scope="col">Segment</th>
              <th scope="col" className="n">Category demand</th>
              <th scope="col" className="n">Your demand</th>
              <th scope="col" className="n">Your sales</th>
              <th scope="col" className="n">Lost sales</th>
              <th scope="col" className="n">Your share</th>
            </tr>
          </thead>
          <tbody>
            {rec.segments.map((g) => (
              <tr key={g.segmentId}>
                <th scope="row">
                  {config.segments.find((s) => s.id === g.segmentId)?.name}
                  <div className="tiny muted">{config.segments.find((s) => s.id === g.segmentId)?.description}</div>
                </th>
                <td className="n">{num(g.categoryDemand)}</td>
                <td className="n">{num(g.playerDemand)}</td>
                <td className="n">{num(g.playerSales)}</td>
                <td className={`n ${g.lostSales > 0.5 ? 'delta-bad' : ''}`}>{num(g.lostSales)}</td>
                <td className="n">{pct(g.playerShare, 1)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="grid-2">
        <div className="panel">
          <h3>Competitors</h3>
          <ul className="list-ruled small" style={{ marginTop: 8 }}>
            {rec.competitorView.map((c) => (
              <li key={c.id}>
                <div className="row-between">
                  <b>{c.name}</b>
                  <span className="mono">{money(c.avgPrice, cur, { compact: false, dp: 2 })} avg price · ~{pct(c.shareEstimate)}</span>
                </div>
                <div className="muted">{c.posture}</div>
              </li>
            ))}
          </ul>
        </div>
        <div className="panel">
          <h3>Your products</h3>
          <ul className="list-ruled small" style={{ marginTop: 8 }}>
            {rec.products.map((p) => (
              <li key={p.id}>
                <div className="row-between">
                  <b>{p.name}</b>
                  <span className="mono">{money(p.price, cur, { compact: false, dp: 2 })}</span>
                </div>
                <div className="muted">
                  Demand {num(p.demand)} · sold {num(p.sold)} · lost {num(p.lost)} · quality {pct(p.quality)} · awareness {pct(p.awareness)}
                </div>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}

function OperationsView({ data, rec }: { data: CoreWorkspaceData; rec?: PeriodRecord }) {
  const { config } = data;
  if (!rec) return <p className="empty">Operating results appear after the first quarter.</p>;
  const o = rec.operations;
  const cur = config.currencySymbol;
  return (
    <div className="stack-lg fade-in">
      <div className="stats" style={{ ['--cols' as string]: 4 }}>
        <Stat label="Utilisation" value={pct(rec.kpis.utilisation)} />
        <Stat label="Overall equipment effectiveness" value={pct(o.oee)} />
        <Stat label="Defect rate" value={pct(rec.kpis.defectRate, 1)} />
        <Stat label="Inventory cover" value={`${rec.kpis.inventoryCoverageWeeks.toFixed(1)} wk`} />
      </div>
      <div className="grid-2">
        <div className="table-wrap panel" tabIndex={0} role="region" aria-label="Table (scrolls horizontally on narrow screens)">
          <table className="data">
            <caption>Capacity and flow · {rec.label}</caption>
            <tbody>
              <tr><th scope="row">Nominal capacity</th><td className="n">{num(o.capacityUnits)}</td></tr>
              <tr><th scope="row">Effective capacity</th><td className="n">{num(o.effectiveCapacity)}</td></tr>
              <tr><th scope="row">Produced / delivered</th><td className="n">{num(o.production)}</td></tr>
              <tr><th scope="row">Labour hours required</th><td className="n">{num(o.hoursRequired)}</td></tr>
              <tr><th scope="row">Labour hours available</th><td className="n">{num(o.hoursAvailable)}</td></tr>
              {o.subcontracted ? <tr><th scope="row">Subcontracted</th><td className="n">{num(o.subcontracted)}</td></tr> : null}
              <tr><th scope="row">Breakdown</th><td className="n">{o.breakdown ? 'Yes' : 'No'}</td></tr>
            </tbody>
          </table>
        </div>
        <div className="table-wrap panel" tabIndex={0} role="region" aria-label="Table (scrolls horizontally on narrow screens)">
          <table className="data">
            <caption>Supply · {rec.label}</caption>
            <thead>
              <tr>
                <th scope="col">Supplier</th>
                <th scope="col" className="n">Ordered</th>
                <th scope="col" className="n">Delivered</th>
                <th scope="col" className="n">Price</th>
                <th scope="col">Status</th>
              </tr>
            </thead>
            <tbody>
              {rec.supply.map((s) => (
                <tr key={s.id}>
                  <th scope="row">{config.suppliers.find((x) => x.id === s.id)?.name}</th>
                  <td className="n">{num(s.ordered)}</td>
                  <td className="n">{num(s.delivered)}</td>
                  <td className="n">{money(s.price, cur, { compact: false, dp: 2 })}</td>
                  <td>{s.disrupted ? <span className="tag tag-crit">✕ Disrupted</span> : <span className="tag tag-good">✓ Normal</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <div className="table-wrap panel" tabIndex={0} role="region" aria-label="Table (scrolls horizontally on narrow screens)">
        <table className="data">
          <caption>People · {rec.label}</caption>
          <thead>
            <tr>
              <th scope="col">Team</th>
              <th scope="col" className="n">Headcount</th>
              <th scope="col" className="n">Hires arrived</th>
              <th scope="col" className="n">Leavers</th>
              <th scope="col" className="n">Engagement</th>
              <th scope="col" className="n">Skill</th>
              <th scope="col" className="n">Workload</th>
            </tr>
          </thead>
          <tbody>
            {(Object.keys(rec.people) as WorkforcePool[]).map((k) => {
              const p = rec.people[k];
              return (
                <tr key={k}>
                  <th scope="row">{POOL_LABEL[k]}</th>
                  <td className="n">{num(p.headcount)}</td>
                  <td className="n">{num(p.hires)}</td>
                  <td className="n">{num(p.leavers)}</td>
                  <td className="n">{pct(p.engagement)}</td>
                  <td className="n">{pct(p.skill)}</td>
                  <td className={`n ${p.workload > 1.1 ? 'delta-bad' : ''}`}>{pct(p.workload)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function TrendsView({ data, labels }: { data: CoreWorkspaceData; labels: string[] }) {
  const { config, view } = data;
  const H = view.history;
  const cur = config.currencySymbol;
  if (H.length < 1) return <p className="empty">Trends appear once quarters have run.</p>;
  const x = H.map((h) => h.label);
  return (
    <div className="grid-2 fade-in">
      <div className="panel">
        <h3>Revenue and net income</h3>
        <LineChart title="Revenue and net income by quarter" xLabels={x} series={[{ id: 'rev', label: 'Revenue', slot: 1, values: H.map((h) => h.kpis.revenue) }, { id: 'ni', label: 'Net income', slot: 2, values: H.map((h) => h.kpis.netIncome) }]} format={(v) => money(v, cur)} reference={{ value: 0, label: 'Zero' }} />
      </div>
      <div className="panel">
        <h3>Cash</h3>
        <LineChart title="Closing cash by quarter" xLabels={x} series={[{ id: 'cash', label: 'Closing cash', slot: 1, values: H.map((h) => h.kpis.cash) }]} format={(v) => money(v, cur)} reference={{ value: config.finance.minimumCash, label: 'Minimum cash' }} area />
      </div>
      <div className="panel">
        <h3>Service and satisfaction</h3>
        <LineChart title="Fill rate and customer satisfaction" xLabels={x} series={[{ id: 'fill', label: 'Fill rate', slot: 1, values: H.map((h) => h.kpis.fillRate) }, { id: 'sat', label: 'Satisfaction', slot: 3, values: H.map((h) => h.kpis.satisfaction) }]} format={(v) => pct(v)} />
      </div>
      <div className="panel">
        <h3>People</h3>
        <LineChart title="Engagement and quarterly turnover" xLabels={x} series={[{ id: 'eng', label: 'Engagement', slot: 1, values: H.map((h) => h.kpis.engagement) }, { id: 'to', label: 'Turnover rate', slot: 2, values: H.map((h) => h.kpis.turnoverRate) }]} format={(v) => pct(v, 1)} yMin={0} />
      </div>
      <div className="panel">
        <h3>Economic profit</h3>
        <LineChart title="Economic profit after a charge for capital" xLabels={x} series={[{ id: 'ep', label: 'Economic profit', slot: 4, values: H.map((h) => h.kpis.economicProfit) }]} format={(v) => money(v, cur)} reference={{ value: 0, label: 'Zero' }} />
      </div>
      <div className="panel">
        <h3>Liquidity</h3>
        <LineChart title="Current ratio" xLabels={x} series={[{ id: 'cr', label: 'Current ratio', slot: 1, values: H.map((h) => h.kpis.currentRatio) }]} format={(v) => v.toFixed(2)} reference={{ value: 1, label: '1.0×' }} />
      </div>
    </div>
  );
}
