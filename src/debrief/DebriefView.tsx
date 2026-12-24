'use client';
import { useMemo, useState } from 'react';
import Link from 'next/link';
import type { ScenarioMeta } from '@/engine/scenario';
import type { RegisterEntry, Quadrant } from '@/engine/assessment';
import type { Debrief, CoreDebrief, PiDebrief } from '@/engine/debrief';
import type { CoreConfig, CoreDecisions, CoreState } from '@/engine/core/types';
import type { PiConfig, PiDecisions, PiState, GovernanceAction, Rag } from '@/engine/pi/types';
import type { CounterfactualResult, AttributionMetric } from '@/engine/core/analysis';
import { CATEGORY_LABELS, DECISION_CATEGORIES, ATTRIBUTION_METRICS } from '@/engine/core/analysis';
import type { PiCounterfactual } from '@/engine/pi/analysis';
import { Tabs, Stat, NumberField, ErrorNote } from '@/workspace/common';
import { LineChart, IntervalChart, Waterfall, TableToggle } from '@/components/charts';
import { money, pct, num, signed, DIFFICULTY_LABEL } from '@/lib/format';
import type { RunSummary } from '@/workspace/types';

export type DebriefData = {
  run: RunSummary;
  access: 'owner' | 'team' | 'facilitator' | 'demo';
  meta: ScenarioMeta;
  config: CoreConfig | PiConfig;
  state: CoreState | PiState;
  register: RegisterEntry[];
  counterfactuals: { id: string; from_period: number; result: unknown; created_at: string }[];
} & (CoreDebrief | PiDebrief);

export type CounterfactualRunner = (fromPeriod: number, decisions: unknown) => Promise<unknown>;

const QUADRANT: Record<Quadrant, { title: string; text: string }> = {
  'sound-and-successful': { title: 'Sound and successful', text: 'Good process and good outcomes. Check the luck analysis before drawing strong conclusions.' },
  'sound-but-unlucky': { title: 'Sound but unlucky', text: 'Your process was strong but outcomes fell short. The luck analysis shows how much chance contributed.' },
  fortunate: { title: 'Fortunate', text: 'Outcomes were better than the process behind them. The same choices may not succeed again.' },
  'needs-development': { title: 'Needs development', text: 'Both process and outcomes have room to improve. The evidence below shows where to start.' },
  'insufficient-evidence': { title: 'Insufficient evidence', text: 'There is not enough evidence to place this run on both axes.' },
};

const METRIC_LABEL: Record<AttributionMetric, string> = { netIncome: 'Net income', cash: 'Cash', revenue: 'Revenue', marketShare: 'Market share', fillRate: 'Fill rate', satisfaction: 'Satisfaction' };

export function DebriefView({ data, runCounterfactual, backHref }: { data: DebriefData; runCounterfactual: CounterfactualRunner; backHref: string }) {
  const [tab, setTab] = useState<'assessment' | 'hidden' | 'causes' | 'luck' | 'branch' | 'register'>('assessment');
  const isCore = data.lab === 'core';
  const lab = isCore ? 'core' : 'pi';
  const title = isCore ? (data.config as CoreConfig).companyName : (data.config as PiConfig).projectName;
  return (
    <div className={`lab-${lab}`}>
      <section className="ws-head">
        <div className="wrap-wide inner">
          <div className="row-between">
            <div className="stack" style={{ gap: 4 }}>
              <span className="kicker">Debrief · PRAXIS {isCore ? 'CORE' : 'PI'}</span>
              <h1 style={{ fontSize: 'clamp(26px, 3vw, 34px)' }}>{title}</h1>
              <p className="small muted">
                {data.meta.title} · {DIFFICULTY_LABEL[data.run.difficulty]} · seed <span className="mono">{data.run.seed}</span> · engine {data.run.engineVersion} · {data.state.status}
              </p>
            </div>
            <div className="row">
              {data.access === 'demo' ? <span className="tag tag-warn">Demonstration · not saved</span> : null}
              <Link className="btn btn-ghost" href={backHref}>
                Back to the run
              </Link>
            </div>
          </div>
          <p className="small notice notice-info" style={{ margin: 0 }}>
            The run has ended, so this debrief reveals what was hidden during play. Suggested scores come from transparent rules and need instructor review before any summative use.
          </p>
        </div>
      </section>
      <div className="wrap-wide" style={{ paddingTop: 20, paddingBottom: 48 }}>
        <Tabs
          label="Debrief sections"
          value={tab}
          onChange={setTab}
          tabs={[
            { id: 'assessment', label: 'Assessment' },
            { id: 'hidden', label: 'What was hidden' },
            { id: 'causes', label: isCore ? 'What drove results' : 'Governance calls' },
            { id: 'luck', label: 'Skill and luck' },
            { id: 'branch', label: 'Try an alternative' },
            { id: 'register', label: 'Decision register', count: data.register.length || undefined },
          ]}
        />
        <div style={{ paddingTop: 20 }} role="tabpanel">
          {tab === 'assessment' ? <AssessmentView data={data} /> : null}
          {tab === 'hidden' ? isCore ? <CoreHidden data={data as DebriefData & CoreDebrief} /> : <PiHidden data={data as DebriefData & PiDebrief} /> : null}
          {tab === 'causes' ? isCore ? <CoreCauses data={data as DebriefData & CoreDebrief} /> : <PiGovernance data={data as DebriefData & PiDebrief} /> : null}
          {tab === 'luck' ? <LuckView data={data} /> : null}
          {tab === 'branch' ? <BranchView data={data} run={runCounterfactual} /> : null}
          {tab === 'register' ? <RegisterView data={data} /> : null}
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Assessment and quadrant
// ---------------------------------------------------------------------------

function AssessmentView({ data }: { data: DebriefData }) {
  const a = data.assessment;
  const q = data.lab === 'core' ? data.quality : { decisionQuality: data.assessment.decisionQuality, outcomeQuality: data.assessment.outcomeQuality, quadrant: data.assessment.quadrant };
  const xLabel = data.lab === 'core' ? 'Process and reasoning' : 'Decision quality';
  return (
    <div className="stack-lg fade-in">
      <div className="grid-2">
        <div className="stack">
          <div className="stats" style={{ ['--cols' as string]: 3 }}>
            <Stat label="Suggested overall" value={a.weightedScore === null ? '—' : `${a.weightedScore} / 100`}>
              <span className="tiny muted">covers {pct(a.coverage)} of the rubric</span>
            </Stat>
            <Stat label={xLabel} value={q.decisionQuality === null ? '—' : String(q.decisionQuality)} />
            <Stat label="Outcome quality" value={q.outcomeQuality === null ? '—' : String(q.outcomeQuality)} />
          </div>
          {data.lab === 'pi' ? <PiOutcomeSummary data={data as DebriefData & PiDebrief} /> : <CoreOutcomeSummary data={data as DebriefData & CoreDebrief} />}
        </div>
        <div className="panel">
          <h3>{QUADRANT[q.quadrant].title}</h3>
          <p className="small muted" style={{ marginTop: 4 }}>{QUADRANT[q.quadrant].text}</p>
          <QuadrantChart dq={q.decisionQuality} oq={q.outcomeQuality} xLabel={xLabel} />
        </div>
      </div>
      <div className="stack">
        {a.dimensions.map((d) => (
          <div key={d.id} className="panel panel-tight">
            <div className="row-between">
              <b>{d.label}</b>
              <span className="small">
                <span className="tag" style={{ marginRight: 6 }}>{d.basis}</span>
                weight {pct(d.weight)} · <b className="num">{d.score === null ? 'not scored' : `${d.score} / 100`}</b>
              </span>
            </div>
            {d.score !== null ? (
              <div className="meter" style={{ marginTop: 8 }} aria-hidden="true">
                <span style={{ width: `${d.score}%` }} />
              </div>
            ) : null}
            <ul className="small" style={{ marginTop: 8 }}>
              {d.evidence.map((e, i) => (
                <li key={i}>{e}</li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <div className="notice notice-info small">
        <b>How to read this.</b>
        <ul style={{ marginTop: 4 }}>
          {a.caveats.map((c, i) => (
            <li key={i}>{c}</li>
          ))}
        </ul>
      </div>
    </div>
  );
}

function QuadrantChart({ dq, oq, xLabel }: { dq: number | null; oq: number | null; xLabel: string }) {
  const W = 320;
  const H = 240;
  const m = { l: 36, r: 10, t: 10, b: 34 };
  const x = (v: number) => m.l + ((W - m.l - m.r) * v) / 100;
  const y = (v: number) => m.t + (H - m.t - m.b) * (1 - v / 100);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" style={{ maxWidth: W, display: 'block', marginTop: 10 }} role="img" aria-label={dq !== null && oq !== null ? `${xLabel} ${dq}, outcome quality ${oq}` : 'Not enough evidence to place this run.'}>
      <rect x={x(0)} y={y(100)} width={x(100) - x(0)} height={y(0) - y(100)} fill="none" stroke="var(--rule-strong)" />
      <line x1={x(60)} x2={x(60)} y1={y(0)} y2={y(100)} stroke="var(--rule)" strokeDasharray="3 3" />
      <line x1={x(0)} x2={x(100)} y1={y(55)} y2={y(55)} stroke="var(--rule)" strokeDasharray="3 3" />
      <text x={x(0) + 6} y={y(100) + 6} dominantBaseline="hanging" fontSize="10" fill="var(--ink-3)">Fortunate</text>
      <text x={x(60) + 6} y={y(100) + 6} dominantBaseline="hanging" fontSize="10" fill="var(--ink-3)">Sound and successful</text>
      <text x={x(0) + 6} y={y(0) - 6} fontSize="10" fill="var(--ink-3)">Needs development</text>
      <text x={x(60) + 6} y={y(0) - 6} fontSize="10" fill="var(--ink-3)">Sound but unlucky</text>
      <text x={x(50)} y={H - 8} fontSize="11" textAnchor="middle" fill="var(--ink-2)">{xLabel} →</text>
      <text x={12} y={y(50)} fontSize="11" textAnchor="middle" fill="var(--ink-2)" transform={`rotate(-90 12 ${y(50)})`}>Outcome quality →</text>
      {dq !== null && oq !== null ? (
        <>
          <circle cx={x(dq)} cy={y(oq)} r={7} fill="var(--lab)" stroke="var(--paper-raised)" strokeWidth={2} />
          <text x={x(dq) + (dq > 75 ? -10 : 10)} y={y(oq) + 4} fontSize="11" textAnchor={dq > 75 ? 'end' : 'start'} fill="var(--ink)">This run</text>
        </>
      ) : null}
    </svg>
  );
}

function CoreOutcomeSummary({ data }: { data: DebriefData & CoreDebrief }) {
  const s = data.state as CoreState;
  const c = data.config as CoreConfig;
  const H = s.history;
  const last = H.at(-1);
  const ep = H.reduce((a, h) => a + h.kpis.economicProfit, 0);
  return (
    <div className="stats" style={{ ['--cols' as string]: 3 }}>
      <Stat label="Cumulative economic profit" value={money(ep, c.currencySymbol)} />
      <Stat label="Closing cash" value={money(last?.kpis.cash ?? 0, c.currencySymbol)} />
      <Stat label="Closing market share" value={pct(last?.kpis.marketShare ?? 0, 1)} />
    </div>
  );
}

function PiOutcomeSummary({ data }: { data: DebriefData & PiDebrief }) {
  const o = data.outcome;
  const r = data.assessment.reference;
  const cur = (data.config as PiConfig).currencySymbol;
  return (
    <div className="table-wrap" tabIndex={0} role="region" aria-label="Table (scrolls horizontally on narrow screens)">
      <table className="data">
        <caption>Outcome against the follow-the-plan reference in the same random world</caption>
        <thead>
          <tr>
            <th scope="col">Measure</th>
            <th scope="col" className="n">This run</th>
            <th scope="col" className="n">Reference</th>
          </tr>
        </thead>
        <tbody>
          <tr><th scope="row">Go-live</th><td className="n">{o.terminated ? 'Terminated' : o.goLivePeriod ? `P${o.goLivePeriod}` : '—'}</td><td className="n">{r.goLivePeriod ? `P${r.goLivePeriod}` : '—'}</td></tr>
          <tr><th scope="row">Delay against approved date</th><td className="n">{o.goLiveDelayWeeks === null ? '—' : `${num(o.goLiveDelayWeeks)} wk`}</td><td className="n">{r.goLiveDelayWeeks === null ? '—' : `${num(r.goLiveDelayWeeks)} wk`}</td></tr>
          <tr><th scope="row">Whole-life cost</th><td className="n">{money(o.totalCost, cur)}</td><td className="n">{money(r.totalCost, cur)}</td></tr>
          <tr><th scope="row">Benefits realised + projected</th><td className="n">{money(o.benefitsRealised + o.benefitsProjectedNpv, cur)}</td><td className="n">{money(r.benefitsRealised + r.benefitsProjectedNpv, cur)}</td></tr>
          <tr><th scope="row">Net value</th><td className="n"><b>{money(o.netValue, cur)}</b></td><td className="n">{money(r.netValue, cur)}</td></tr>
          <tr><th scope="row">Go-live incident</th><td className="n">{o.incident ? 'Yes' : 'No'}</td><td className="n">{r.incident ? 'Yes' : 'No'}</td></tr>
        </tbody>
      </table>
    </div>
  );
}

// ---------------------------------------------------------------------------
// What was hidden
// ---------------------------------------------------------------------------

function CoreHidden({ data }: { data: DebriefData & CoreDebrief }) {
  const c = data.config as CoreConfig;
  const s = data.state as CoreState;
  const hiddenEvents = s.events.log.filter((e) => e.visibility === 'hidden' || c.events.find((d) => d.id === e.eventId)?.visibility === 'hidden');
  return (
    <div className="stack-lg fade-in">
      <div className="table-wrap panel" tabIndex={0} role="region" aria-label="Table (scrolls horizontally on narrow screens)">
        <table className="data">
          <caption>Competitor strategies</caption>
          <thead>
            <tr>
              <th scope="col">Competitor</th>
              <th scope="col">Strategy</th>
              <th scope="col" className="n">Target share</th>
              <th scope="col" className="n">Final share</th>
              <th scope="col" className="n">Price responsiveness</th>
            </tr>
          </thead>
          <tbody>
            {c.competitors.map((k) => (
              <tr key={k.id}>
                <th scope="row">
                  {k.name}
                  <div className="tiny muted">{k.description}</div>
                </th>
                <td>{k.archetype.replace(/_/g, ' ')}</td>
                <td className="n">{pct(k.targetShare)}</td>
                <td className="n">{pct(s.competitors.find((x) => x.id === k.id)?.lastShare ?? 0, 1)}</td>
                <td className="n">{k.priceResponsiveness.toFixed(2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="table-wrap panel" tabIndex={0} role="region" aria-label="Table (scrolls horizontally on narrow screens)">
        <table className="data">
          <caption>Supplier reliability: true against what you observed</caption>
          <thead>
            <tr>
              <th scope="col">Supplier</th>
              <th scope="col" className="n">True chance of a clean quarter</th>
              <th scope="col" className="n">Observed on-time rate</th>
            </tr>
          </thead>
          <tbody>
            {c.suppliers.map((k) => (
              <tr key={k.id}>
                <th scope="row">{k.name}</th>
                <td className="n">{pct(k.reliability)}</td>
                <td className="n">{pct(s.suppliers.find((x) => x.id === k.id)?.onTimeRate ?? 0)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="grid-2">
        <div className="panel">
          <h3>Customer priorities by segment</h3>
          <p className="tiny muted">Relative weight each segment placed on price and quality in its buying decisions.</p>
          <ul className="list-ruled small" style={{ marginTop: 6 }}>
            {c.segments.map((g) => (
              <li key={g.id}>
                <b>{g.name}</b>: price sensitivity {Math.abs(g.wPrice).toFixed(1)}, quality {g.wQuality.toFixed(1)}, awareness {g.wAwareness.toFixed(1)}, service {g.wService.toFixed(1)}
              </li>
            ))}
          </ul>
        </div>
        <div className="panel">
          <h3>Unannounced events</h3>
          {hiddenEvents.length ? (
            <ul className="list-ruled small" style={{ marginTop: 6 }}>
              {hiddenEvents.map((e, i) => (
                <li key={i}>
                  <b>{e.title}</b> (quarter {e.period}). {e.description}
                </li>
              ))}
            </ul>
          ) : (
            <p className="small muted">No hidden events fired in this run.</p>
          )}
        </div>
      </div>
    </div>
  );
}

function PiHidden({ data }: { data: DebriefData & PiDebrief }) {
  const c = data.config as PiConfig;
  const s = data.state as PiState;
  const H = s.history;
  const RAGW: Record<Rag, string> = { green: '✓ Green', amber: '! Amber', red: '✕ Red' };
  return (
    <div className="stack-lg fade-in">
      <div className="panel">
        <div className="panel-head">
          <h3>Reported against true progress</h3>
          <span className="tiny muted">Earned value as a share of the budget.</span>
        </div>
        <LineChart
          title="Reported and true percent complete by period"
          xLabels={H.map((h) => `P${h.period}`)}
          series={[
            { id: 'rep', label: 'Reported', slot: 1, values: H.map((h) => h.evmReported.percentComplete) },
            { id: 'true', label: 'True', slot: 2, values: H.map((h) => h.evmTrue.percentComplete) },
          ]}
          format={(v) => pct(v)}
          yMin={0}
        />
      </div>
      <div className="table-wrap panel" tabIndex={0} role="region" aria-label="Table (scrolls horizontally on narrow screens)">
        <table className="data">
          <caption>What you declared against the true position</caption>
          <thead>
            <tr>
              <th scope="col">Period</th>
              <th scope="col">You declared</th>
              <th scope="col">True status</th>
              <th scope="col" className="n">Your go-live forecast</th>
              <th scope="col" className="n">True forecast finish</th>
            </tr>
          </thead>
          <tbody>
            {H.map((h) => (
              <tr key={h.period}>
                <th scope="row">P{h.period}</th>
                <td>{RAGW[h.decisions.report.status]}</td>
                <td>{RAGW[h.trueStatus]}</td>
                <td className="n">P{h.decisions.report.forecastGoLivePeriod}</td>
                <td className="n">wk {num(h.forecast.trueFinishWeek)} (P{Math.ceil(h.forecast.trueFinishWeek / c.periodWeeks)})</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="table-wrap panel" tabIndex={0} role="region" aria-label="Table (scrolls horizontally on narrow screens)">
        <table className="data">
          <caption>Threats: when they were knowable, found and felt</caption>
          <thead>
            <tr>
              <th scope="col">Threat</th>
              <th scope="col" className="n">First signal</th>
              <th scope="col" className="n">Identified</th>
              <th scope="col" className="n">Materialised</th>
              <th scope="col" className="n">Final level</th>
            </tr>
          </thead>
          <tbody>
            {c.threats.map((t) => {
              const st = s.threats[t.id];
              return (
                <tr key={t.id}>
                  <th scope="row">
                    {t.name}
                    <div className="tiny muted">{t.description}</div>
                  </th>
                  <td className="n">{st.firstSignalPeriod ? `P${st.firstSignalPeriod}` : '—'}</td>
                  <td className="n">{st.identified ? `P${st.identifiedPeriod} (${st.identifiedBy})` : 'Never'}</td>
                  <td className="n">{st.materialised ? `P${st.materialisedPeriod}` : 'No'}</td>
                  <td className="n">{pct(st.level)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="table-wrap panel" tabIndex={0} role="region" aria-label="Table (scrolls horizontally on narrow screens)">
        <table className="data">
          <caption>Business-case assumptions: the truth</caption>
          <thead>
            <tr>
              <th scope="col">Assumption</th>
              <th scope="col">Truth</th>
              <th scope="col">You tested it</th>
            </tr>
          </thead>
          <tbody>
            {c.assumptions.map((a) => (
              <tr key={a.id}>
                <th scope="row">{a.statement}</th>
                <td>{a.valid ? '✓ Valid' : '✕ Invalid'}</td>
                <td>{s.assumptions[a.id].tested ? `Yes, P${s.assumptions[a.id].testedPeriod} (${s.assumptions[a.id].finding})` : 'No'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="small muted">Credibility debt at the end: {s.credibilityDebt.toFixed(2)}. It accumulates when declared status is better than the true position, and it is what makes sponsors lose trust when the truth surfaces.</p>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Attribution (CORE) and governance evaluations (PI)
// ---------------------------------------------------------------------------

function CoreCauses({ data }: { data: DebriefData & CoreDebrief }) {
  const c = data.config as CoreConfig;
  const [period, setPeriod] = useState(data.attribution.length);
  const [metric, setMetric] = useState<AttributionMetric>('netIncome');
  const a = data.attribution[period - 1];
  if (!a) return <p className="empty">No periods to attribute.</p>;
  const m = a.metrics[metric];
  const isPct = metric === 'marketShare' || metric === 'fillRate' || metric === 'satisfaction';
  const f = (v: number) => (isPct ? pct(v, 1) : money(v, c.currencySymbol));
  const label = (data.state as CoreState).history[period - 1]?.label ?? `Q${period}`;
  return (
    <div className="stack-lg fade-in">
      <div className="row">
        <div className="field">
          <label htmlFor="attr-period">Quarter</label>
          <select id="attr-period" className="select" value={period} onChange={(e) => setPeriod(Number(e.target.value))}>
            {data.attribution.map((x, i) => (
              <option key={x.period} value={x.period}>
                {(data.state as CoreState).history[i]?.label ?? `Quarter ${x.period}`}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="attr-metric">Outcome</label>
          <select id="attr-metric" className="select" value={metric} onChange={(e) => setMetric(e.target.value as AttributionMetric)}>
            {ATTRIBUTION_METRICS.map((k) => (
              <option key={k} value={k}>
                {METRIC_LABEL[k]}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className="panel">
        <div className="panel-head">
          <h3>
            Why {METRIC_LABEL[metric].toLowerCase()} moved in {label}
          </h3>
          <span className="tiny muted">Each bar re-runs the quarter with one area of decisions held at the previous quarter, in the same random world.</span>
        </div>
        <Waterfall
          title={`Attribution of the change in ${METRIC_LABEL[metric]} in ${label}`}
          format={f}
          start={{ label: 'Previous quarter', value: m.previous }}
          end={{ label: 'This quarter', value: m.actual }}
          steps={[
            { label: 'Environment and momentum', value: m.environment, note: 'What would have happened with last quarter’s decisions unchanged.' },
            ...DECISION_CATEGORIES.filter((k) => Math.abs(m.byCategory[k]) > 1e-9).map((k) => ({ label: CATEGORY_LABELS[k], value: m.byCategory[k], note: 'Effect of changing these decisions, others held as you set them.' })),
            { label: 'Interaction', value: m.interaction, note: 'Effects that only arise in combination; decisions are not simply additive.' },
          ]}
        />
      </div>
      <p className="small muted measure">
        Attribution is causal within the model, not a claim about the real world. The interaction term is shown separately rather than spread across categories. Areas you did not change in this quarter contribute nothing by construction.
      </p>
    </div>
  );
}

function PiGovernance({ data }: { data: DebriefData & PiDebrief }) {
  const c = data.config as PiConfig;
  const g = data.assessment.governance;
  if (!g.length) return <p className="empty">You continued in every period and the programme was never truly red, so there were no governance decisions to evaluate.</p>;
  return (
    <div className="stack-lg fade-in">
      <p className="small muted measure">Each governance call is valued in expectation from the true state at the moment you made it, across many possible futures. A good call can still turn out badly, and a poor one can get lucky.</p>
      {g.map((e, i) => (
        <div key={i} className="panel">
          <div className="row-between">
            <h3>
              Period {e.period}: {e.kind === 'inaction' ? 'continued while the programme was truly red' : `chose “${e.chosen}”`}
            </h3>
            <span className={`tag ${e.regret <= 0.02 * Math.abs(e.compared[0]?.expectedNetValue ?? 1) ? 'tag-good' : 'tag-warn'}`}>Regret {money(e.regret, c.currencySymbol)}</span>
          </div>
          <p className="small" style={{ marginTop: 4 }}>{e.note}</p>
          <IntervalChart
            title={`Expected net value of the alternatives in period ${e.period}`}
            format={(v) => money(v, c.currencySymbol)}
            note="Thin line: 10th to 90th percentile of net value across simulated futures. Marker: mean."
            rows={e.compared.map((x) => ({ label: `${x.action}${x.action === e.chosen ? ' (your choice)' : ''}`, p10: x.p10, p25: x.expectedNetValue, p50: x.expectedNetValue, p75: x.expectedNetValue, p90: x.p90 }))}
          />
        </div>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Luck
// ---------------------------------------------------------------------------

function LuckView({ data }: { data: DebriefData }) {
  const cur = (data.config as { currencySymbol: string }).currencySymbol;
  const luck = data.lab === 'core' ? data.luck : data.assessment.luck;
  if (!luck) return <p className="empty">Luck analysis was not computed for this run.</p>;
  const ref = 'referenceDistribution' in luck ? luck.referenceDistribution : luck.reference;
  const metric = data.lab === 'core' ? 'Cumulative economic profit' : 'Net value';
  return (
    <div className="stack-lg fade-in">
      <div className="stats" style={{ ['--cols' as string]: 3 }}>
        <Stat label={`Your ${metric.toLowerCase()}`} value={money(luck.actual, cur)} />
        <Stat label="Percentile among your own replays" value={pct(luck.percentile)} />
        <Stat label="Alternative worlds" value={String(luck.replicates)} />
      </div>
      <div className="panel">
        <h3>Your decisions in other random worlds</h3>
        <IntervalChart
          title={`${metric} across alternative random worlds`}
          format={(v) => money(v, cur)}
          note="Thin line: 10th to 90th percentile. Shaded band: middle half. Dashed line: what actually happened to you."
          rows={[
            { label: 'Your decisions', ...luck.distribution, reference: luck.actual, referenceLabel: 'Your actual result' },
            { label: data.lab === 'core' ? 'Holding the opening plan' : 'Following the plan', ...ref },
          ]}
        />
      </div>
      <p className="small muted measure">{luck.note}</p>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Counterfactual branches
// ---------------------------------------------------------------------------

function BranchView({ data, run }: { data: DebriefData; run: CounterfactualRunner }) {
  const H = (data.state as CoreState | PiState).history;
  const [from, setFrom] = useState(Math.max(1, H.length - 2));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<unknown>(null);
  const original = H[from - 1]?.decisions;
  const [alt, setAlt] = useState<unknown>(() => JSON.parse(JSON.stringify(original)));
  const choose = (p: number) => {
    setFrom(p);
    setAlt(JSON.parse(JSON.stringify(H[p - 1].decisions)));
    setResult(null);
  };
  const go = async () => {
    setBusy(true);
    setError(null);
    try {
      setResult(await run(from, alt));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The branch could not be run.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="stack-lg fade-in">
      <p className="small muted measure">
        Change what you decided in one period and replay the rest of the run with your later decisions unchanged, in the same random world. The original run is never altered{data.access === 'demo' ? '' : '; branches are saved with the run'}.
      </p>
      <div className="field" style={{ maxWidth: 260 }}>
        <label htmlFor="cf-from">Branch from</label>
        <select id="cf-from" className="select" value={from} onChange={(e) => choose(Number(e.target.value))}>
          {H.map((h) => (
            <option key={h.period} value={h.period}>
              {h.label}
            </option>
          ))}
        </select>
      </div>
      {data.lab === 'core' ? <CoreAltEditor config={data.config as CoreConfig} d={alt as CoreDecisions} set={setAlt} /> : <PiAltEditor config={data.config as PiConfig} d={alt as PiDecisions} set={setAlt} />}
      <div className="row">
        <button type="button" className="btn btn-lab" onClick={go} disabled={busy}>
          {busy ? <span className="spinner" aria-hidden="true" /> : null}
          Run this alternative
        </button>
        <button type="button" className="btn btn-ghost" onClick={() => choose(from)} disabled={busy}>
          Reset to what I decided
        </button>
      </div>
      <ErrorNote error={error} />
      {result ? data.lab === 'core' ? <CoreBranchResult r={result as CounterfactualResult} cur={(data.config as CoreConfig).currencySymbol} /> : <PiBranchResult r={result as PiCounterfactual} cur={(data.config as PiConfig).currencySymbol} /> : null}
    </div>
  );
}

function CoreAltEditor({ config, d, set }: { config: CoreConfig; d: CoreDecisions; set: (v: unknown) => void }) {
  const up = (fn: (x: CoreDecisions) => void) => {
    const n = JSON.parse(JSON.stringify(d)) as CoreDecisions;
    fn(n);
    set(n);
  };
  return (
    <div className="decision-grid">
      {config.products
        .filter((p) => d.commercial.products[p.id])
        .map((p) => (
          <NumberField key={`${p.id}-price`} label={`${p.name}: price`} suffix={config.currencySymbol} step={p.basePrice >= 100 ? 1 : 0.05} min={0} value={d.commercial.products[p.id].price} onChange={(v) => up((x) => void (x.commercial.products[p.id].price = v))} />
        ))}
      {config.products
        .filter((p) => d.commercial.products[p.id])
        .map((p) => (
          <NumberField key={`${p.id}-mkt`} label={`${p.name}: marketing`} suffix={config.currencySymbol} step={1000} min={0} value={d.commercial.products[p.id].marketing} onChange={(v) => up((x) => void (x.commercial.products[p.id].marketing = v))} />
        ))}
      <NumberField label="Capacity orders" min={0} max={10} value={d.operations.capacityOrders} onChange={(v) => up((x) => void (x.operations.capacityOrders = Math.round(v)))} />
      <NumberField label="Maintenance" suffix={config.currencySymbol} step={1000} min={0} value={d.operations.maintenance} onChange={(v) => up((x) => void (x.operations.maintenance = v))} />
      <NumberField label="Pay relative to market" step={0.01} min={0.7} max={1.5} value={d.people.wageIndex} onChange={(v) => up((x) => void (x.people.wageIndex = v))} />
      <NumberField label="Exploration R&D" suffix={config.currencySymbol} step={1000} min={0} value={d.innovation.exploration} onChange={(v) => up((x) => void (x.innovation.exploration = v))} />
      <NumberField label="Term debt change" suffix={config.currencySymbol} step={10000} value={d.finance.termDebtChange} onChange={(v) => up((x) => void (x.finance.termDebtChange = v))} />
      <NumberField label="Safety stock" suffix="weeks" step={0.5} min={0} max={26} value={d.supply.safetyStockWeeks} onChange={(v) => up((x) => void (x.supply.safetyStockWeeks = v))} />
    </div>
  );
}

const GOV_ACTIONS: GovernanceAction[] = ['continue', 're-baseline', 'reduce-scope', 'change-approach', 'replace-supplier', 'escalate', 'independent-review', 'readiness-programme', 'terminate'];

function PiAltEditor({ config, d, set }: { config: PiConfig; d: PiDecisions; set: (v: unknown) => void }) {
  const up = (fn: (x: PiDecisions) => void) => {
    const n = JSON.parse(JSON.stringify(d)) as PiDecisions;
    fn(n);
    set(n);
  };
  return (
    <div className="decision-grid">
      <div className="field">
        <label htmlFor="alt-gov">Governance action</label>
        <select
          id="alt-gov"
          className="select"
          value={d.governance.action}
          onChange={(e) =>
            up((x) => {
              const a = e.target.value as GovernanceAction;
              x.governance = { action: a, ...(a === 'reduce-scope' ? { scopeItems: config.scopeItems.slice(0, 1).map((s) => s.id) } : {}), ...(a === 'escalate' ? { escalateTo: config.stakeholders[0].id } : {}) };
            })
          }
        >
          {GOV_ACTIONS.map((a) => (
            <option key={a} value={a}>
              {a}
            </option>
          ))}
        </select>
        <span className="hint">Actions unavailable at that point are treated as “continue”.</span>
      </div>
      <div className="field">
        <label htmlFor="alt-rag">Declared status</label>
        <select id="alt-rag" className="select" value={d.report.status} onChange={(e) => up((x) => void (x.report.status = e.target.value as Rag))}>
          <option value="green">Green</option>
          <option value="amber">Amber</option>
          <option value="red">Red</option>
        </select>
      </div>
      {config.pools.map((p) => (
        <NumberField key={p.id} label={`${p.name} (FTE)`} step={0.5} min={0} max={p.maxFte} value={d.staffing[p.id] ?? 0} onChange={(v) => up((x) => void (x.staffing[p.id] = v))} />
      ))}
      <NumberField label="Contingency request" suffix={config.currencySymbol} step={10000} min={0} value={d.contingencyRequest} onChange={(v) => up((x) => void (x.contingencyRequest = v))} />
    </div>
  );
}

function CoreBranchResult({ r, cur }: { r: CounterfactualResult; cur: string }) {
  const [metric, setMetric] = useState<AttributionMetric>('netIncome');
  const isPct = metric === 'marketShare' || metric === 'fillRate' || metric === 'satisfaction';
  const f = (v: number) => (isPct ? pct(v, 1) : money(v, cur));
  const rows = r.divergence.filter((d) => d.metric === metric);
  const totals = useMemo(() => {
    const sumOf = (arr: typeof r.original) => arr.reduce((a, h) => a + h.kpis.economicProfit, 0);
    return { original: sumOf(r.original), alternative: sumOf(r.alternative) };
  }, [r]);
  return (
    <div className="panel stack">
      <div className="row-between">
        <h3>Original against alternative</h3>
        <div className="field" style={{ minWidth: 200 }}>
          <label htmlFor="cf-metric" className="sr-only">Outcome</label>
          <select id="cf-metric" className="select" value={metric} onChange={(e) => setMetric(e.target.value as AttributionMetric)}>
            {ATTRIBUTION_METRICS.map((k) => (
              <option key={k} value={k}>
                {METRIC_LABEL[k]}
              </option>
            ))}
          </select>
        </div>
      </div>
      <p className="small">
        Economic profit over the branched quarters: original <b className="num">{money(totals.original, cur)}</b>, alternative <b className="num">{money(totals.alternative, cur)}</b> ({signed(totals.alternative - totals.original, (v) => money(v, cur))}).
        {r.alternativeStatus === 'insolvent' ? ' The alternative ended in insolvency.' : ''}
      </p>
      <LineChart
        title={`${METRIC_LABEL[metric]}: original and alternative`}
        xLabels={rows.map((x) => x.label)}
        series={[
          { id: 'o', label: 'What you did', slot: 1, values: rows.map((x) => x.original) },
          { id: 'a', label: 'Alternative', slot: 2, values: rows.map((x) => x.alternative), dashed: true },
        ]}
        format={f}
      />
    </div>
  );
}

function PiBranchResult({ r, cur }: { r: PiCounterfactual; cur: string }) {
  const o = r.originalOutcome;
  const a = r.alternativeOutcome;
  const rows: [string, string, string][] = [
    ['Go-live', o.terminated ? 'Terminated' : o.goLivePeriod ? `P${o.goLivePeriod}` : '—', a.terminated ? 'Terminated' : a.goLivePeriod ? `P${a.goLivePeriod}` : '—'],
    ['Whole-life cost', money(o.totalCost, cur), money(a.totalCost, cur)],
    ['Net value', money(o.netValue, cur), money(a.netValue, cur)],
    ['Go-live incident', o.incident ? 'Yes' : 'No', a.incident ? 'Yes' : 'No'],
  ];
  return (
    <div className="panel stack">
      <h3>Original against alternative</h3>
      <div className="table-wrap" tabIndex={0} role="region" aria-label="Table (scrolls horizontally on narrow screens)">
        <table className="data">
          <thead>
            <tr>
              <th scope="col">Measure</th>
              <th scope="col" className="n">What you did</th>
              <th scope="col" className="n">Alternative</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([k, x, y]) => (
              <tr key={k}>
                <th scope="row">{k}</th>
                <td className="n">{x}</td>
                <td className="n">{y}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <LineChart
        title="True percent complete: original and alternative"
        xLabels={r.original.map((h) => `P${h.period}`)}
        series={[
          { id: 'o', label: 'What you did', slot: 1, values: r.original.map((h) => h.evmTrue.percentComplete) },
          { id: 'a', label: 'Alternative', slot: 2, values: r.original.map((_, i) => r.alternative[i]?.evmTrue.percentComplete ?? null), dashed: true },
        ]}
        format={(v) => pct(v)}
        yMin={0}
      />
      <p className="tiny muted">Later decisions are replayed unchanged (open loop); in reality you might have adapted to the different situation.</p>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Register
// ---------------------------------------------------------------------------

function RegisterView({ data }: { data: DebriefData }) {
  if (!data.register.length) return <p className="empty">No reasoning was recorded in the decision register for this run.</p>;
  const H = (data.state as CoreState | PiState).history;
  return (
    <div className="stack fade-in">
      {data.register.map((e, i) => (
        <div key={i} className="panel panel-tight">
          <div className="row-between">
            <b>{H[e.period - 1]?.label ?? `Period ${e.period}`}</b>
            <span className="tiny muted">
              {e.category}
              {typeof e.confidence === 'number' ? ` · confidence ${pct(e.confidence)}` : ''}
            </span>
          </div>
          {e.rationale ? <p className="small" style={{ marginTop: 6 }}>{String(e.rationale)}</p> : null}
          {Array.isArray(e.assumptions) && e.assumptions.length ? (
            <p className="small muted">Assumptions: {e.assumptions.map(String).join('; ')}</p>
          ) : null}
          {e.expectedConsequences ? <p className="small muted">Expected: {String(e.expectedConsequences)}</p> : null}
          {Array.isArray(e.rejectedAlternatives) && e.rejectedAlternatives.length ? <p className="small muted">Rejected: {e.rejectedAlternatives.map(String).join('; ')}</p> : null}
          {Array.isArray(e.predictions) && e.predictions.length ? (
            <TableToggle caption="Predictions" head={['Metric', 'Predicted direction']} rows={e.predictions.map((p) => [String(p.metric), String(p.direction)])} />
          ) : null}
        </div>
      ))}
    </div>
  );
}
