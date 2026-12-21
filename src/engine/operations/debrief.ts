/**
 * Debrief for persisted Operations runs.
 *
 * Outcome dimensions compare the run with the scenario's own service, cost
 * and carbon targets. Decision quality is estimated by replaying the
 * participant's exact weekly decisions (and the instructor events recorded in
 * each week) in other random worlds: a policy that only worked because of a
 * lucky week scores lower here than its outcome suggests. The same worlds are
 * used for the scenario's default policy (common random numbers), so the
 * comparison is paired. Simulated distributions, not forecasts.
 */
import { deriveSeed } from '../kernel/rng';
import { clamp, mean, summarise } from '../kernel/math';
import type { Rubric } from '../scenario';
import { finaliseAssessment, qualityQuadrant, scoreReasoning, type AssessmentResult, type Quadrant, type RegisterEntry } from '../assessment';
import { operationsMetrics, type OperationsDecision } from './model';
import { defaultOperationsLab, replayOperationsLab, type OperationsLabConfig, type OperationsLabState } from './lab';

type Metrics = ReturnType<typeof operationsMetrics>;

export interface OperationsWorldScores {
  service: number;
  cost: number;
  carbon: number;
  composite: number;
  metTargets: boolean;
}

export interface OperationsDebrief {
  lab: 'operations';
  assessment: AssessmentResult;
  quality: { decisionQuality: number | null; outcomeQuality: number | null; quadrant: Quadrant };
  metrics: Metrics;
  targets: { service: number; cost: number; carbon: number };
  luck: {
    worlds: number;
    actualComposite: number;
    /** Share of alternative worlds in which the same decisions scored lower than they did in the actual world. */
    actualPercentile: number;
    yourPolicy: ReturnType<typeof summarise>;
    defaultPolicy: ReturnType<typeof summarise>;
    pairedDifference: ReturnType<typeof summarise>;
    yourTargetRate: number;
    defaultTargetRate: number;
  };
  weeks: { week: number; demand: number; shipped: number; immediate: number; backlog: number; stock: number; totalCost: number; carbon: number; injected: string[]; trace: string[] }[];
}

/**
 * Scores against the scenario targets (0–100 each):
 * - service: 0 at half the target or below, 100 at the target or above;
 * - cost: 100 at or below target, 0 at 40% above it (lost-sales and backlog
 *   penalties are part of the outlay, so starving customers is not cheap);
 * - carbon: 100 at or below target, 0 at 40% above it, then credited only in
 *   proportion to service delivered, so a business cannot score well on
 *   emissions by not operating.
 */
export function scoreAgainstTargets(m: Metrics, t: { service: number; cost: number; carbon: number }): OperationsWorldScores {
  const service = 100 * clamp((m.service - 0.5 * t.service) / (0.5 * t.service), 0, 1);
  const cost = 100 * clamp(1 - (m.totalCost - t.cost) / (0.4 * t.cost), 0, 1);
  const carbon = 100 * clamp(1 - (m.carbon - t.carbon) / (0.4 * t.carbon), 0, 1) * clamp(m.service / t.service, 0, 1);
  return {
    service,
    cost,
    carbon,
    composite: (service + cost + carbon) / 3,
    metTargets: m.service >= t.service && m.totalCost <= t.cost && m.carbon <= t.carbon,
  };
}

export function buildOperationsDebrief(
  config: OperationsLabConfig,
  rubric: Rubric,
  initial: OperationsLabState,
  state: OperationsLabState,
  register: RegisterEntry[],
  opts: { worlds?: number; cachedAssessment?: AssessmentResult } = {},
): OperationsDebrief {
  const s = config.scenario;
  const targets = { service: s.serviceTarget, cost: s.costTarget, carbon: s.carbonTarget };
  const metrics = operationsMetrics(state.ops);
  const actual = scoreAgainstTargets(metrics, targets);

  const n = Math.round(clamp(opts.worlds ?? 32, 8, 96));
  const yours = state.history.map((h) => ({ decisions: h.decisions, injected: h.injected }));
  const fallback: OperationsDecision = defaultOperationsLab(config);
  const reference = state.history.map((h) => ({ decisions: fallback, injected: h.injected }));
  const mine: OperationsWorldScores[] = [];
  const base: OperationsWorldScores[] = [];
  for (let i = 0; i < n; i++) {
    const world = deriveSeed(state.seed, 'ops-debrief-world-' + i);
    mine.push(scoreAgainstTargets(operationsMetrics(replayOperationsLab(config, initial, world, yours).ops), targets));
    base.push(scoreAgainstTargets(operationsMetrics(replayOperationsLab(config, initial, world, reference).ops), targets));
  }
  const composites = mine.map((w) => w.composite);
  const expected = mean(composites);
  const pct = (x: number) => `${(100 * x).toFixed(1)}%`;
  const money = (x: number) => `£${Math.round(x).toLocaleString('en-GB')}`;

  const periods = state.history.map((h) => h.period);
  const scores: Record<string, { score: number | null; evidence: string[] }> = {
    service: {
      score: actual.service,
      evidence: [`Immediate service ${pct(metrics.service)} against a target of ${pct(targets.service)} (${metrics.cancelled} units cancelled, ${metrics.backlog} still backordered).`, 'Full marks at or above target, falling to zero at half the target.'],
    },
    cost: {
      score: actual.cost,
      evidence: [`Total operating outlay ${money(metrics.totalCost)} against a target of ${money(targets.cost)}.`, 'Full marks at or below target, falling to zero at 40% above it.'],
    },
    carbon: {
      score: actual.carbon,
      evidence: [
        `Supply-chain emissions ${Math.round(metrics.carbon).toLocaleString('en-GB')} kg CO₂e (illustrative factors) against a target of ${targets.carbon.toLocaleString('en-GB')}.`,
        'Credited only in proportion to service delivered, so not operating does not score well. The emission factors are teaching assumptions, not a validated footprint.',
      ],
    },
    policy: {
      score: expected,
      evidence: [
        `Your exact weekly decisions, replayed in ${n} other random worlds with the same instructor events, averaged ${expected.toFixed(0)} / 100 on the three outcome measures (the scenario's default policy averaged ${mean(base.map((b) => b.composite)).toFixed(0)}).`,
        `They met all three targets in ${pct(mine.filter((w) => w.metTargets).length / n)} of those worlds (default policy: ${pct(base.filter((w) => w.metTargets).length / n)}).`,
        'This is an open-loop replay: it does not let your decisions adapt to each world, so it understates a policy that responded well to what happened.',
      ],
    },
    reasoning: scoreReasoning(register, periods),
  };
  const assessment =
    opts.cachedAssessment ??
    finaliseAssessment(rubric, scores, [
      'Suggested scores for instructor review. They are not grades, and nothing here becomes an official mark without academic approval.',
      'Simulated distributions describe this model, not real-world probabilities.',
    ]);
  const diffs = mine.map((m, i) => m.composite - base[i].composite);
  return {
    lab: 'operations',
    assessment,
    quality: qualityQuadrant(assessment.dimensions),
    metrics,
    targets,
    luck: {
      worlds: n,
      actualComposite: actual.composite,
      actualPercentile: composites.filter((c) => c < actual.composite).length / n,
      yourPolicy: summarise(composites),
      defaultPolicy: summarise(base.map((b) => b.composite)),
      pairedDifference: summarise(diffs),
      yourTargetRate: mine.filter((w) => w.metTargets).length / n,
      defaultTargetRate: base.filter((w) => w.metTargets).length / n,
    },
    weeks: state.history.map((h) => ({
      week: h.period,
      demand: h.week.demand,
      shipped: h.week.shipped,
      immediate: h.week.immediate,
      backlog: h.week.backlog,
      stock: h.week.stock,
      totalCost: h.week.totalCost,
      carbon: h.week.carbon,
      injected: h.injected,
      trace: h.week.trace,
    })),
  };
}
