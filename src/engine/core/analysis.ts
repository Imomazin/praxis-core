/**
 * PRAXIS CORE analytical services: replay, attribution, counterfactual
 * branches, Monte Carlo decision previews and luck analysis.
 *
 * All of these rely on the engine being a pure, deterministic function of
 * (config, state, decisions, injected events) with named random streams. A
 * counterfactual therefore experiences *the same* random draws for every
 * mechanism it does not causally change (common random numbers), which lets
 * us separate decision effects from chance.
 */
import { deriveSeed } from '../kernel/rng';
import { cloneState, summarise, percentileRank, sum, type Distribution } from '../kernel/math';
import { initCoreState, stepCore } from './model';
import type { CoreConfig, CoreDecisions, CoreState, PeriodRecord } from './types';

export const DECISION_CATEGORIES = ['commercial', 'operations', 'supply', 'people', 'innovation', 'finance'] as const;
export type DecisionCategory = (typeof DECISION_CATEGORIES)[number];

export const CATEGORY_LABELS: Record<DecisionCategory, string> = {
  commercial: 'Commercial',
  operations: 'Operations',
  supply: 'Supply & procurement',
  people: 'People',
  innovation: 'Innovation',
  finance: 'Finance',
};

export const ATTRIBUTION_METRICS = ['netIncome', 'cash', 'revenue', 'marketShare', 'fillRate', 'satisfaction'] as const;
export type AttributionMetric = (typeof ATTRIBUTION_METRICS)[number];

/**
 * Rebuild the full state at the end of `upToPeriod` by deterministic replay
 * from the initial state. Used for historical reconstruction and as an
 * integrity check against stored snapshots.
 */
export function replayCore(config: CoreConfig, initial: CoreState, history: Pick<PeriodRecord, 'decisions' | 'injected'>[], upToPeriod: number): CoreState {
  let s = cloneState(initial);
  for (let i = 0; i < upToPeriod && i < history.length; i++) {
    s = stepCore(config, s, history[i].decisions, { injectEvents: history[i].injected });
  }
  return s;
}

function outcome(r: PeriodRecord): Record<AttributionMetric, number> {
  return {
    netIncome: r.kpis.netIncome,
    cash: r.kpis.cash,
    revenue: r.kpis.revenue,
    marketShare: r.kpis.marketShare,
    fillRate: r.kpis.fillRate,
    satisfaction: r.kpis.satisfaction,
  };
}

export interface Attribution {
  period: number;
  metrics: Record<
    AttributionMetric,
    {
      previous: number;
      actual: number;
      noChange: number;
      /** What would have happened with no decision changes (environment + carried-over effects). */
      environment: number;
      byCategory: Record<DecisionCategory, number>;
      interaction: number;
    }
  >;
  changedCategories: DecisionCategory[];
}

function changed(a: unknown, b: unknown) {
  return JSON.stringify(a) !== JSON.stringify(b);
}

/**
 * Decompose the change in key outcomes during period `t` into:
 *   environment (no decision changed) + sum of one-at-a-time category effects
 *   + interaction residual.
 * The one-at-a-time effect of category c is outcome(all decisions) minus
 * outcome(all decisions except c reverted to last period's). Effects are
 * computed with identical random draws, so differences are causal within the
 * model. The residual makes clear that effects are not simply additive.
 */
export function attributePeriod(config: CoreConfig, before: CoreState, record: PeriodRecord): Attribution {
  const baseline = before.lastDecisions;
  const actual = record.decisions;
  const injected = record.injected;
  const run = (d: CoreDecisions) => stepCore(config, before, d, { injectEvents: injected }).history.at(-1)!;
  const actualOut = outcome(record);
  const noChangeOut = outcome(run(baseline));
  const prevRecord = before.history.at(-1);
  const prevOut = prevRecord ? outcome(prevRecord) : noChangeOut;
  const byCat = {} as Record<DecisionCategory, Record<AttributionMetric, number>>;
  const changedCategories: DecisionCategory[] = [];
  for (const c of DECISION_CATEGORIES) {
    if (!changed(actual[c], baseline[c])) {
      byCat[c] = Object.fromEntries(ATTRIBUTION_METRICS.map((m) => [m, 0])) as Record<AttributionMetric, number>;
      continue;
    }
    changedCategories.push(c);
    const mixed = { ...cloneState(actual), [c]: cloneState(baseline[c]) } as CoreDecisions;
    const out = outcome(run(mixed));
    byCat[c] = Object.fromEntries(ATTRIBUTION_METRICS.map((m) => [m, actualOut[m] - out[m]])) as Record<AttributionMetric, number>;
  }
  const metrics = {} as Attribution['metrics'];
  for (const m of ATTRIBUTION_METRICS) {
    const byCategory = Object.fromEntries(DECISION_CATEGORIES.map((c) => [c, byCat[c][m]])) as Record<DecisionCategory, number>;
    const decisionTotal = actualOut[m] - noChangeOut[m];
    metrics[m] = {
      previous: prevOut[m],
      actual: actualOut[m],
      noChange: noChangeOut[m],
      environment: noChangeOut[m] - prevOut[m],
      byCategory,
      interaction: decisionTotal - sum(Object.values(byCategory)),
    };
  }
  return { period: record.period, metrics, changedCategories };
}

export interface CounterfactualResult {
  fromPeriod: number;
  mode: 'hold-subsequent' | 'single-period';
  original: PeriodRecord[];
  alternative: PeriodRecord[];
  alternativeStatus: CoreState['status'];
  divergence: { period: number; label: string; metric: AttributionMetric; original: number; alternative: number }[];
}

/**
 * Branch from the state at the end of period `fromPeriod - 1` and apply
 * alternative decisions at `fromPeriod`. In 'hold-subsequent' mode the
 * original later decisions are re-applied so the comparison isolates the
 * alternative choice. The original record is never modified.
 */
export function runCounterfactual(
  config: CoreConfig,
  initial: CoreState,
  completed: CoreState,
  fromPeriod: number,
  alternative: CoreDecisions,
  mode: 'hold-subsequent' | 'single-period' = 'hold-subsequent',
): CounterfactualResult {
  if (fromPeriod < 1 || fromPeriod > completed.history.length) throw new Error('Counterfactual period is outside the completed history.');
  const before = replayCore(config, initial, completed.history, fromPeriod - 1);
  let s = stepCore(config, before, alternative, { injectEvents: completed.history[fromPeriod - 1].injected });
  const last = mode === 'single-period' ? fromPeriod : completed.history.length;
  for (let p = fromPeriod + 1; p <= last && s.status === 'active'; p++) {
    s = stepCore(config, s, completed.history[p - 1].decisions, { injectEvents: completed.history[p - 1].injected });
  }
  const original = completed.history.slice(fromPeriod - 1, last);
  const alt = s.history.slice(fromPeriod - 1, last);
  const divergence: CounterfactualResult['divergence'] = [];
  for (let i = 0; i < alt.length; i++) {
    for (const m of ATTRIBUTION_METRICS) {
      divergence.push({ period: alt[i].period, label: alt[i].label, metric: m, original: outcome(original[i])[m], alternative: outcome(alt[i])[m] });
    }
  }
  return { fromPeriod, mode, original, alternative: alt, alternativeStatus: s.status, divergence };
}

export interface PreviewResult {
  replicates: number;
  metrics: Record<AttributionMetric | 'ebitda', Distribution>;
  probabilityRevolver: number;
  probabilityEmergency: number;
  probabilityStockout: number;
}

/**
 * Monte Carlo preview of a draft decision set: the next quarter is simulated
 * under `n` alternative random worlds. Reported as a distribution — never as
 * a single forecast.
 */
export function previewDecisions(config: CoreConfig, state: CoreState, draft: CoreDecisions, n = 120): PreviewResult {
  const samples: Record<string, number[]> = {};
  let rev = 0,
    emer = 0,
    stock = 0;
  for (let i = 0; i < n; i++) {
    const variant = { ...state, seed: deriveSeed(state.seed, `preview-${state.period}-${i}`) };
    const r = stepCore(config, variant, draft).history.at(-1)!;
    const o = { ...outcome(r), ebitda: r.kpis.ebitda };
    for (const [k, v] of Object.entries(o)) (samples[k] ??= []).push(v);
    if (r.statements.balance.revolver > 0) rev++;
    if (r.statements.balance.emergencyLoan > 0) emer++;
    if (r.kpis.fillRate < 0.98) stock++;
  }
  const metrics = Object.fromEntries(Object.entries(samples).map(([k, v]) => [k, summarise(v)])) as PreviewResult['metrics'];
  return { replicates: n, metrics, probabilityRevolver: rev / n, probabilityEmergency: emer / n, probabilityStockout: stock / n };
}

export interface LuckAnalysis {
  replicates: number;
  actual: number;
  distribution: Distribution;
  percentile: number;
  referenceDistribution: Distribution;
  note: string;
}

/**
 * Replay the participant's decision sequence (open loop) in `n` alternative
 * random worlds and locate the realised cumulative economic profit in that
 * distribution. Also compares against holding the opening plan constant.
 */
export function luckAnalysis(config: CoreConfig, initial: CoreState, completed: CoreState, n = 60): LuckAnalysis {
  const cumEP = (s: CoreState) => sum(s.history.map((h) => h.kpis.economicProfit));
  const actual = cumEP(completed);
  const dist: number[] = [];
  const ref: number[] = [];
  for (let i = 0; i < n; i++) {
    const seed = deriveSeed(initial.seed, `luck-${i}`);
    let s = { ...cloneState(initial), seed };
    let r = { ...cloneState(initial), seed };
    for (const h of completed.history) {
      if (s.status === 'active') s = stepCore(config, s, h.decisions, { injectEvents: h.injected });
      if (r.status === 'active') r = stepCore(config, r, initial.lastDecisions, { injectEvents: h.injected });
    }
    dist.push(cumEP(s));
    ref.push(cumEP(r));
  }
  return {
    replicates: n,
    actual,
    distribution: summarise(dist),
    percentile: percentileRank(dist, actual),
    referenceDistribution: summarise(ref),
    note:
      'Your decisions were replayed unchanged in alternative random worlds (open loop: in reality you might have adapted differently). The spread shows how much of the result is attributable to chance rather than to the decisions themselves.',
  };
}
