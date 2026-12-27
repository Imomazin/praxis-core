/**
 * PRAXIS PI analysis: replay, counterfactuals, schedule risk, luck, and
 * evaluation of governance decisions in expectation.
 */
import { cloneState, mean, percentileRank, summarise, type Distribution } from '../kernel/math';
import { deriveSeed } from '../kernel/rng';
import { DIFFICULTY_PROFILES } from '../kernel/types';
import { scheduleRisk, type ScheduleRiskResult } from './cpm';
import { defaultPiDecisions, piOutcome, stepPi, truePct } from './model';
import type { GovernanceAction, PiConfig, PiDecisions, PiPeriodRecord, PiState } from './types';

export function replayPi(config: PiConfig, initial: PiState, history: Pick<PiPeriodRecord, 'decisions' | 'injected'>[], upToPeriod: number): PiState {
  let s = cloneState(initial);
  for (let i = 0; i < upToPeriod && i < history.length && s.status === 'active'; i++) s = stepPi(config, s, history[i].decisions, { injectEvents: history[i].injected });
  return s;
}

/** Run to the end with the "follow the plan" policy (used for references and continuations). */
export function runToEnd(config: PiConfig, start: PiState, policy: (s: PiState) => PiDecisions = (s) => defaultPiDecisions(config, s)): PiState {
  let s = start;
  while (s.status === 'active') s = stepPi(config, s, policy(s));
  return s;
}

/**
 * A competent continuation: follow the plan, and fund mitigation for any
 * threat once it has been identified. Used when valuing governance choices,
 * so that information-gathering actions get credit for what they reveal.
 */
export function competentPolicy(config: PiConfig) {
  return (s: PiState): PiDecisions => {
    const d = defaultPiDecisions(config, s);
    d.mitigate = Object.values(s.threats)
      .filter((t) => t.identified && t.mitigations === 0)
      .map((t) => t.id);
    return d;
  };
}

export interface PiCounterfactual {
  fromPeriod: number;
  original: PiPeriodRecord[];
  alternative: PiPeriodRecord[];
  originalOutcome: ReturnType<typeof piOutcome>;
  alternativeOutcome: ReturnType<typeof piOutcome>;
}

/**
 * Branch at `fromPeriod` with alternative decisions, then re-apply the
 * participant's later decisions (open loop). The original is never modified.
 */
export function runPiCounterfactual(config: PiConfig, initial: PiState, completed: PiState, fromPeriod: number, alternative: PiDecisions): PiCounterfactual {
  if (fromPeriod < 1 || fromPeriod > completed.history.length) throw new Error('Counterfactual period is outside the completed history.');
  const before = replayPi(config, initial, completed.history, fromPeriod - 1);
  let s = stepPi(config, before, alternative, { injectEvents: completed.history[fromPeriod - 1].injected });
  for (let p = fromPeriod + 1; p <= completed.history.length && s.status === 'active'; p++) {
    s = stepPi(config, s, completed.history[p - 1].decisions, { injectEvents: completed.history[p - 1].injected });
  }
  return {
    fromPeriod,
    original: completed.history.slice(fromPeriod - 1),
    alternative: s.history.slice(fromPeriod - 1),
    originalOutcome: piOutcome(config, completed),
    alternativeOutcome: piOutcome(config, s),
  };
}

/**
 * Schedule risk analysis available to the participant, built on the
 * *reported* position (what they can see) plus the estimating ranges and any
 * identified threats (which widen the pessimistic tail).
 */
export function piScheduleRisk(config: PiConfig, s: PiState, replicates = 400): ScheduleRiskResult {
  const nodes = config.activities
    .filter((a) => s.activities[a.id].status !== 'complete')
    .map((a) => {
      const st = s.activities[a.id];
      const known = a.work * st.scopeFactor + st.extraWork;
      const remaining = known * (1 - st.reportedPct);
      const prod = s.lastMetrics[`pool:${a.pool}.productivity`] ?? 1;
      const base = remaining / Math.max(0.1, a.plannedFte * Math.max(0.2, prod));
      const identifiedImpact = config.threats
        .filter((th) => s.threats[th.id].identified)
        .reduce((acc, th) => acc + (th.impacts.effort?.[a.id] ?? 0) * (s.threats[th.id].estimate?.level ?? 0.5), 0);
      return {
        id: a.id,
        duration: base,
        predecessors: a.predecessors.filter((p) => s.activities[p].status !== 'complete'),
        notBefore: s.week,
        optimistic: base * a.uncertainty.optimistic,
        likely: base * a.uncertainty.likely,
        pessimistic: base * (a.uncertainty.pessimistic + identifiedImpact),
      };
    });
  const goLive = config.activities.find((a) => a.goLive)!;
  // Measure to the go-live milestone: drop activities that only follow it.
  const after = new Set<string>();
  for (const a of config.activities) if (a.predecessors.includes(goLive.id) || a.predecessors.some((p) => after.has(p))) after.add(a.id);
  const toGoLive = nodes.filter((n) => !after.has(n.id));
  if (!toGoLive.length) {
    return { replicates: 0, finish: summarise([s.goLive.week ?? s.week]), p50: s.goLive.week ?? s.week, p80: s.goLive.week ?? s.week, deterministicFinish: s.goLive.week ?? s.week, cdf: [], criticality: {}, probabilityOfTarget: 1 };
  }
  return scheduleRisk(toGoLive, { seed: s.seed + s.period, replicates, start: s.week, target: s.baseline.goLiveWeek });
}

export interface PiLuck {
  replicates: number;
  actual: number;
  distribution: Distribution;
  percentile: number;
  reference: Distribution;
  note: string;
}

/**
 * Replay the participant's decisions (open loop) in alternative random
 * worlds and locate the realised net value in that distribution; compare
 * with the follow-the-plan reference policy in the same worlds.
 */
export function piLuck(config: PiConfig, initial: PiState, completed: PiState, n = 40): PiLuck {
  const actual = piOutcome(config, completed).netValue;
  const dist: number[] = [];
  const ref: number[] = [];
  for (let i = 0; i < n; i++) {
    const seed = deriveSeed(initial.seed, `pi-luck-${i}`);
    let s: PiState = { ...cloneState(initial), seed };
    for (const h of completed.history) {
      if (s.status !== 'active') break;
      s = stepPi(config, s, h.decisions, { injectEvents: h.injected });
    }
    dist.push(piOutcome(config, s).netValue);
    const r = runToEnd(config, { ...cloneState(initial), seed });
    ref.push(piOutcome(config, r).netValue);
  }
  return {
    replicates: n,
    actual,
    distribution: summarise(dist),
    percentile: percentileRank(dist, actual),
    reference: summarise(ref),
    note:
      'Your decisions were replayed unchanged in alternative random worlds (open loop: in those worlds you might have adapted differently, and signal-specific choices may not apply). The spread shows how much of the result is due to chance.',
  };
}

export interface DecisionEvaluation {
  period: number;
  chosen: GovernanceAction;
  compared: { action: GovernanceAction; expectedNetValue: number; p10: number; p90: number }[];
  /** Expected net value of the chosen action minus the best alternative evaluated. */
  regret: number;
  /** Expected value of the chosen action minus continuing. */
  advantageOverContinue: number;
  kind: 'action' | 'inaction';
  note: string;
}

const ALTERNATIVES_FOR_INACTION: GovernanceAction[] = ['independent-review', 'readiness-programme'];

/**
 * Evaluate governance choices in expectation, from the true state at the
 * moment of decision, across `n` possible futures (continuations follow the
 * plan and mitigate threats once identified). Evaluates every non-continue action, plus the first period in which
 * the programme was truly red but the participant continued.
 */
export function evaluateGovernance(config: PiConfig, initial: PiState, completed: PiState, n = 16): DecisionEvaluation[] {
  const H = completed.history;
  const points: { period: number; kind: 'action' | 'inaction' }[] = [];
  for (const h of H) if (h.decisions.governance.action !== 'continue') points.push({ period: h.period, kind: 'action' });
  const firstRedContinue = H.find((h, i) => i > 0 && H[i - 1].trueStatus === 'red' && h.decisions.governance.action === 'continue');
  if (firstRedContinue && !points.some((p) => p.period === firstRedContinue.period)) points.push({ period: firstRedContinue.period, kind: 'inaction' });
  const out: DecisionEvaluation[] = [];
  for (const pt of points.slice(0, 6)) {
    const before = replayPi(config, initial, H, pt.period - 1);
    if (before.status !== 'active') continue;
    const chosen = H[pt.period - 1].decisions;
    const candidates: GovernanceAction[] =
      pt.kind === 'action' ? [chosen.governance.action, 'continue'] : ['continue', ...ALTERNATIVES_FOR_INACTION];
    const compared = candidates.map((action) => {
      const values: number[] = [];
      for (let i = 0; i < n; i++) {
        const seed = deriveSeed(completed.seed, `gov-${pt.period}-${i}`);
        const start: PiState = { ...cloneState(before), seed };
        const d: PiDecisions = { ...cloneState(chosen), governance: action === chosen.governance.action ? chosen.governance : { action } };
        let s = stepPi(config, start, d, { injectEvents: H[pt.period - 1].injected });
        s = runToEnd(config, s, competentPolicy(config));
        values.push(piOutcome(config, s).netValue);
      }
      const sm = summarise(values);
      return { action, expectedNetValue: mean(values), p10: sm.p10, p90: sm.p90 };
    });
    const chosenAction = pt.kind === 'action' ? chosen.governance.action : 'continue';
    const chosenEv = compared.find((c) => c.action === chosenAction)!.expectedNetValue;
    const best = Math.max(...compared.map((c) => c.expectedNetValue));
    const cont = compared.find((c) => c.action === 'continue')!.expectedNetValue;
    out.push({
      period: pt.period,
      chosen: chosenAction,
      compared,
      regret: best - chosenEv,
      advantageOverContinue: chosenEv - cont,
      kind: pt.kind,
      note:
        pt.kind === 'inaction'
          ? 'The programme was truly red when you chose to continue. This compares continuing with two common interventions.'
          : 'Your action compared with continuing, from the same state, across the same set of possible futures.',
    });
  }
  return out;
}

/** True vs reported progress gap per activity at the end of a period (debrief view). */
export function progressGap(config: PiConfig, s: PiState) {
  return config.activities.map((a) => ({ id: a.id, name: a.name, reported: s.activities[a.id].reportedPct, true: truePct(s.activities[a.id]) }));
}

export function attentionBudget(s: PiState): number {
  return DIFFICULTY_PROFILES[s.difficulty].attentionPoints;
}
