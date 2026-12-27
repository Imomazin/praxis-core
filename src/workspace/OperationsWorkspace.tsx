'use client';
/**
 * Saved Operations run: the weekly operating room for an institutional run.
 * Decisions are drafted (autosaved with optimistic concurrency), optionally
 * previewed on the server, recorded with reasoning and committed one week at
 * a time. The engine runs only on the server.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import type { OperationsDecision } from '@/engine/operations/model';
import { operationsMetrics } from '@/engine/operations/model';
import { Controls, Flow } from '@/operations/OperationsLab';
import { LineChart } from '@/components/charts';
import { Tabs, RegisterForm, Stat, ErrorNote } from './common';
import { ApiError } from './api';
import type { Adapter, OperationsPreview, OperationsWorkspaceData, RegisterDraft } from './types';
import { DIFFICULTY_LABEL } from '@/lib/format';

type Tab = 'decide' | 'network' | 'weeks' | 'reasoning';
const integer = (v: number) => Math.round(v).toLocaleString('en-GB');
const money = (v: number) => (v < 0 ? '−£' : '£') + integer(Math.abs(v));
const percent = (v: number) => (v * 100).toFixed(1) + '%';

export function OperationsWorkspace({ initial, adapter }: { initial: OperationsWorkspaceData; adapter: Adapter }) {
  const [data, setData] = useState(initial);
  const [d, setD] = useState<OperationsDecision>(initial.draft);
  const [reg, setReg] = useState<RegisterDraft>(initial.draftRegister[0] ?? { category: 'operations', action: {} });
  const [tab, setTab] = useState<Tab>('decide');
  const [busy, setBusy] = useState<'submit' | 'preview' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [preview, setPreview] = useState<OperationsPreview | null>(null);
  const [saveState, setSaveState] = useState<'saved' | 'dirty' | 'saving' | 'conflict'>('saved');
  const [announce, setAnnounce] = useState('');
  const rowVersion = useRef(initial.run.rowVersion);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const { view, config, meta, run } = data;
  const s = config.scenario;
  const flowScenario = { ...s, primaryLead: view.effectiveLeadTimes.primary, secondaryLead: view.effectiveLeadTimes.secondary };
  const m = operationsMetrics(view.ops);
  const last = view.ops.history.at(-1);
  const started = view.ops.history.length > 0;
  const shown = (v: string) => (started ? v : '—');
  const finished = data.finished;
  const canDecide = !finished && (data.access === 'owner' || data.access === 'team');
  const nextWeek = view.period + 1;

  const persist = useCallback(
    async (dd: OperationsDecision, rr: RegisterDraft) => {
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
  const touch = (dd: OperationsDecision, rr: RegisterDraft) => {
    setSaveState('dirty');
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => persist(dd, rr), 1200);
  };
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);

  const change = (next: OperationsDecision) => {
    setD(next);
    setPreview(null);
    touch(next, reg);
  };
  const changeReg = (r: RegisterDraft) => {
    setReg(r);
    touch(d, r);
  };

  const runPreview = async () => {
    setBusy('preview');
    setError(null);
    try {
      const r = await adapter.preview(d);
      if (r.lab === 'operations') setPreview(r.preview);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The preview could not be run.');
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
      const entry: RegisterDraft = { ...reg, category: 'operations', action: { ...d } };
      const out = (await adapter.submit(nextWeek, d, hasContent ? [entry] : [])) as OperationsWorkspaceData;
      setData(out);
      setD(out.draft);
      setReg({ category: 'operations', action: {} });
      rowVersion.current = out.run.rowVersion;
      setSaveState('saved');
      setPreview(null);
      setConfirming(false);
      setTab('network');
      setAnnounce(`Week ${nextWeek} is complete.`);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Submission failed.');
      if (e instanceof ApiError && e.status === 409) setSaveState('conflict');
    } finally {
      setBusy(null);
    }
  };

  const injectedLast = last ? view.history.at(-1)?.injected ?? [] : [];
  const eventTitle = (id: string) => config.events.find((e) => e.id === id)?.title ?? id;

  return (
    <div className="cmd lab-operations" id="operations-workspace">
      <div className="sr-only" aria-live="polite">
        {announce}
      </div>
      <header className="wrap stack" style={{ paddingTop: 28, gap: 10 }}>
        <span className="kicker plain">PRAXIS OPERATIONS · {s.context}</span>
        <h1 style={{ fontSize: 'clamp(28px, 4vw, 44px)' }}>{meta.title}</h1>
        <div className="row" style={{ gap: 8 }}>
          <span className="tag">{finished ? 'Run complete' : `Deciding week ${nextWeek} of ${view.totalPeriods}`}</span>
          <span className="tag">{DIFFICULTY_LABEL[run.difficulty as keyof typeof DIFFICULTY_LABEL] ?? run.difficulty}</span>
          {canDecide ? <span className="tag">{saveState === 'saved' ? 'Draft saved' : saveState === 'saving' ? 'Saving…' : saveState === 'conflict' ? 'Changed elsewhere: reload' : 'Unsaved changes'}</span> : null}
        </div>
      </header>

      <section className="wrap" aria-label="Instruments" style={{ paddingTop: 18 }}>
        <div className="grid-4">
          <Stat label="Immediate service" value={shown(percent(m.service))}>
            <div className="tiny muted">Target {percent(s.serviceTarget)}</div>
          </Stat>
          <Stat label="Operating outlay to date" value={shown(money(m.totalCost))}>
            <div className="tiny muted">Whole-run target {money(s.costTarget)}</div>
          </Stat>
          <Stat label="Emissions to date" value={shown(`${integer(m.carbon)} kg`)}>
            <div className="tiny muted">Target {integer(s.carbonTarget)} kg · illustrative factors</div>
          </Stat>
          <Stat label="Backlog" value={shown(`${integer(m.backlog)} units`)}>
            <div className="tiny muted">{integer(m.cancelled)} units cancelled so far</div>
          </Stat>
        </div>
      </section>

      {injectedLast.length ? (
        <div className="wrap" style={{ paddingTop: 14 }}>
          <p className="notice notice-warn small" role="status">
            <strong>Instructor event last week:</strong> {injectedLast.map(eventTitle).join(', ')}.
          </p>
        </div>
      ) : null}

      <div className="wrap" style={{ paddingTop: 18 }}>
        <Tabs
          label="Operations workspace"
          value={tab}
          onChange={setTab}
          tabs={[
            { id: 'decide', label: finished ? 'Final position' : `Decide week ${nextWeek}` },
            { id: 'network', label: 'Supply network' },
            { id: 'weeks', label: 'Weekly record', count: view.history.length },
            { id: 'reasoning', label: 'Reasoning' },
          ]}
        />
      </div>

      <div className="wrap stack-lg" style={{ paddingTop: 18, paddingBottom: 120 }}>
        {tab === 'decide' ? (
          finished ? (
            <section className="panel stack">
              <h2>The run is complete</h2>
              <p>The debrief compares your results with the targets and replays your exact decisions in other random worlds, so you can see how much of the result was the policy and how much was the world.</p>
              <div className="row">
                <Link className="btn btn-lab" href={adapter.debriefHref}>
                  Open the debrief
                </Link>
              </div>
            </section>
          ) : (
            <section className="stack" aria-labelledby="ops-decide-h">
              <h2 id="ops-decide-h">Week {nextWeek} operating plan</h2>
              <p className="small ink2">
                Lead times at this difficulty: primary {view.effectiveLeadTimes.primary} wk, secondary {view.effectiveLeadTimes.secondary} wk, express 1 wk. Old orders are served before new ones; customers left waiting may cancel.
              </p>
              <Controls scenario={s} value={d} onChange={change} disabled={!canDecide} />
              <div className="row">
                <button type="button" className="btn" onClick={runPreview} disabled={busy !== null || !canDecide}>
                  {busy === 'preview' ? <span className="spinner" aria-hidden="true" /> : null}
                  Preview this plan held to the end
                </button>
              </div>
              {preview ? (
                <div className="panel stack" role="region" aria-label="Preview result">
                  <p className="small">
                    Across {preview.worlds} simulated worlds, repeating this plan for the remaining {preview.weeksSimulated} weeks gives whole-run immediate service of {percent(preview.service.p10)}–{percent(preview.service.p90)} (10th–90th percentile), outlay {money(preview.cost.p10)}–{money(preview.cost.p90)} and emissions {integer(preview.carbon.p10)}–{integer(preview.carbon.p90)} kg. All three targets were met in {percent(preview.targetRate)} of worlds.
                  </p>
                  <p className="tiny muted">{preview.note}</p>
                </div>
              ) : null}
            </section>
          )
        ) : null}

        {tab === 'network' ? (
          <section className="stack">
            <h2>Supply network</h2>
            <Flow scenario={flowScenario} state={view.ops} />
            {last ? (
              <div className="panel stack">
                <h3>What happened in week {last.week}</h3>
                {last.trace.length ? (
                  <ul className="small">
                    {last.trace.map((t, i) => (
                      <li key={i}>{t}</li>
                    ))}
                  </ul>
                ) : (
                  <p className="small">No shortages, delays, failures or cancellations.</p>
                )}
              </div>
            ) : (
              <p className="small muted">No week has been run yet.</p>
            )}
          </section>
        ) : null}

        {tab === 'weeks' ? (
          view.history.length ? (
            <section className="stack">
              <div className="grid-2">
                <LineChart title="Demand and immediate fulfilment" xLabels={view.ops.history.map((w) => 'W' + w.week)} series={[{ id: 'demand', label: 'Demand', values: view.ops.history.map((w) => w.demand), slot: 1 }, { id: 'imm', label: 'Immediately filled', values: view.ops.history.map((w) => w.immediate), slot: 3 }]} format={integer} yMin={0} />
                <LineChart title="Inventory and backlog" xLabels={view.ops.history.map((w) => 'W' + w.week)} series={[{ id: 'stock', label: 'Finished stock', values: view.ops.history.map((w) => w.stock), slot: 3 }, { id: 'backlog', label: 'Backlog', values: view.ops.history.map((w) => w.backlog), slot: 2 }]} format={integer} yMin={0} />
              </div>
              <div className="table-wrap" tabIndex={0} role="region" aria-label="Weekly record (scrolls horizontally on narrow screens)">
                <table className="data">
                  <caption className="sr-only">Weekly operating record</caption>
                  <thead>
                    <tr>
                      <th scope="col">Week</th>
                      <th scope="col" className="n">Order</th>
                      <th scope="col" className="n">Production target</th>
                      <th scope="col" className="n">Demand</th>
                      <th scope="col" className="n">Immediate</th>
                      <th scope="col" className="n">Stock</th>
                      <th scope="col" className="n">Backlog</th>
                      <th scope="col" className="n">Outlay</th>
                      <th scope="col">Events</th>
                    </tr>
                  </thead>
                  <tbody>
                    {view.history.map((h) => (
                      <tr key={h.period}>
                        <th scope="row">{h.period}</th>
                        <td className="n">{integer(h.decisions.order)}</td>
                        <td className="n">{integer(h.decisions.production)}</td>
                        <td className="n">{integer(h.week.demand)}</td>
                        <td className="n">{integer(h.week.immediate)}</td>
                        <td className="n">{integer(h.week.stock)}</td>
                        <td className="n">{integer(h.week.backlog)}</td>
                        <td className="n">{money(h.week.totalCost)}</td>
                        <td>{h.injected.length ? h.injected.map(eventTitle).join(', ') : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          ) : (
            <p className="small muted">The weekly record fills in as you commit weeks.</p>
          )
        ) : null}

        {tab === 'reasoning' ? (
          <RegisterForm
            value={reg}
            onChange={changeReg}
            category="operations"
            examples={{ assumption: 'e.g. The primary supplier’s disruption will clear by week 8', alternative: 'e.g. Move half of orders to the secondary supplier now' }}
          />
        ) : null}

        <ErrorNote error={error} />
      </div>

      {!finished && canDecide ? (
        <div className="cmd-dock" role="region" aria-label="Commit this week">
          <div className="inner">
            <span className="small mono">
              Order {integer(d.order)} · production {integer(d.production)} · secondary {percent(d.secondaryShare)}
              {reg.rationale?.trim() ? ' · reasoning recorded' : ' · no reasoning yet'}
            </span>
            {confirming ? (
              <div className="row">
                <button type="button" className="btn btn-ghost" onClick={() => setConfirming(false)} disabled={busy !== null}>
                  Keep editing
                </button>
                <button type="button" className="btn btn-lab" onClick={commit} disabled={busy !== null}>
                  {busy === 'submit' ? <span className="spinner" aria-hidden="true" /> : null}
                  Commit week {nextWeek}
                </button>
              </div>
            ) : (
              <button type="button" className="btn btn-lab" onClick={() => setConfirming(true)}>
                Review and commit week {nextWeek}
              </button>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
