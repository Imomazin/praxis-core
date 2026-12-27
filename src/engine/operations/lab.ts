/**
 * PRAXIS OPERATIONS as an institutional laboratory.
 *
 * Wraps the independent weekly Operations model (model.ts, unchanged) in the
 * kernel's persisted-run contract: one period = one operating week. The model
 * stays the single source of truth for flows and costs; this layer adds only:
 *
 * - difficulty, which changes mechanics (demand volatility, disruption
 *   likelihood and supplier lead times), not just the score;
 * - instructor events, applied for exactly the week they are queued for;
 * - the persisted state envelope (period, status, history with decisions).
 *
 * Pure and deterministic: the effective scenario for any week is derived from
 * (config, difficulty, week, injected events), so replay from the seed and
 * stored decisions reproduces every state hash.
 */
import { clamp, summarise } from '../kernel/math';
import { deriveSeed } from '../kernel/rng';
import { DIFFICULTY_PROFILES, type Difficulty } from '../kernel/types';
import {
  OPERATIONS_VERSION,
  defaultOperations,
  initialOperations,
  operationsMetrics,
  sanitiseOperations,
  stepOperations,
  type OperationsDecision,
  type OperationsScenario,
  type OperationsState,
  type OperationsWeek,
} from './model';

export const OPERATIONS_LAB_VERSION = `${OPERATIONS_VERSION}+lab-1`;

export type OperationsEventEffect = 'port-closure' | 'demand-surge' | 'equipment-failure';

export interface OperationsInstructorEvent {
  id: string;
  title: string;
  description: string;
  tone: 'neutral' | 'positive' | 'warning' | 'critical';
  effect: OperationsEventEffect;
}

export interface OperationsLabConfig {
  scenario: OperationsScenario;
  events: OperationsInstructorEvent[];
}

export interface OperationsPeriodRecord {
  period: number;
  decisions: OperationsDecision;
  injected: string[];
  week: OperationsWeek;
}

export interface OperationsLabState {
  lab: 'operations';
  engineVersion: string;
  scenarioId: string;
  scenarioVersion: number;
  seed: number;
  difficulty: Difficulty;
  period: number;
  totalPeriods: number;
  status: 'active' | 'completed';
  ops: OperationsState;
  history: OperationsPeriodRecord[];
}

export const OPERATIONS_INSTRUCTOR_EVENTS: OperationsInstructorEvent[] = [
  {
    id: 'ops-port-closure',
    title: 'Port closure',
    description: 'The primary supplier’s export port closes for the week: every primary-source delivery due this week slips by at least a week.',
    tone: 'warning',
    effect: 'port-closure',
  },
  {
    id: 'ops-demand-surge',
    title: 'Customer demand surge',
    description: 'A large customer pulls forward orders: demand this week is about a quarter higher than it would otherwise have been.',
    tone: 'positive',
    effect: 'demand-surge',
  },
  {
    id: 'ops-equipment-failure',
    title: 'Major equipment fault',
    description: 'A drive unit on the main line fails: equipment condition drops sharply before production this week.',
    tone: 'critical',
    effect: 'equipment-failure',
  },
];

/**
 * The scenario as experienced at a difficulty. Foundation calms demand, makes
 * disruption less likely and shortens supplier lead times; Executive does the
 * opposite. Documented in docs/scenarios/operations-institutional.md.
 */
export function difficultyScenario(s: OperationsScenario, difficulty: Difficulty): OperationsScenario {
  const p = DIFFICULTY_PROFILES[difficulty];
  const lead = (weeks: number) => Math.max(1, Math.round(weeks * p.lagMultiplier));
  return {
    ...s,
    volatility: s.volatility * (0.5 + 0.5 * p.volatility),
    disruptionProbability: clamp(s.disruptionProbability * (0.6 + 0.4 * p.volatility), 0, 0.95),
    primaryDelay: clamp(s.primaryDelay * (0.5 + 0.5 * p.volatility), 0, 0.9),
    primaryLead: lead(s.primaryLead),
    secondaryLead: lead(s.secondaryLead),
  };
}

function effectsFor(config: OperationsLabConfig, injected: string[]): Set<OperationsEventEffect> {
  const known = new Map(config.events.map((e) => [e.id, e.effect]));
  const out = new Set<OperationsEventEffect>();
  for (const id of injected) {
    const effect = known.get(id);
    if (!effect) throw new Error(`Unknown instructor event: ${id}`);
    out.add(effect);
  }
  return out;
}

export function initOperationsLab(
  config: OperationsLabConfig,
  opts: { scenarioId: string; scenarioVersion: number; seed: number; difficulty: Difficulty },
): OperationsLabState {
  return {
    lab: 'operations',
    engineVersion: OPERATIONS_LAB_VERSION,
    scenarioId: opts.scenarioId,
    scenarioVersion: opts.scenarioVersion,
    seed: opts.seed,
    difficulty: opts.difficulty,
    period: 0,
    totalPeriods: config.scenario.weeks,
    status: 'active',
    ops: initialOperations(config.scenario, opts.seed),
    history: [],
  };
}

export function defaultOperationsLab(config: OperationsLabConfig): OperationsDecision {
  return defaultOperations(config.scenario);
}

/** Untrusted input → a bounded decision. Missing or malformed fields take the default. */
export function sanitiseOperationsLab(config: OperationsLabConfig, raw: unknown): OperationsDecision {
  const d = defaultOperations(config.scenario);
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const num = (k: keyof OperationsDecision) => (typeof r[k] === 'number' && Number.isFinite(r[k]) ? (r[k] as number) : d[k]);
  return sanitiseOperations(config.scenario, {
    order: num('order'),
    secondaryShare: num('secondaryShare'),
    express: num('express'),
    production: num('production'),
    overtime: num('overtime'),
    maintenance: num('maintenance'),
    inspection: num('inspection'),
  });
}

export function stepOperationsLab(config: OperationsLabConfig, state: OperationsLabState, raw: unknown, injected: string[] = []): OperationsLabState {
  if (state.status !== 'active') throw new Error('This run has ended.');
  const decisions = sanitiseOperationsLab(config, raw);
  const week = state.ops.week + 1;
  const effects = effectsFor(config, injected);
  let s = difficultyScenario(config.scenario, state.difficulty);
  let before = state.ops;
  if (effects.has('port-closure')) {
    // Certain delay of primary deliveries this week only.
    s = { ...s, disruptionStart: week, disruptionEnd: week, disruptionProbability: 1 };
  }
  if (effects.has('demand-surge')) s = { ...s, demand: Math.round(s.demand * 1.25) };
  if (effects.has('equipment-failure')) before = { ...before, condition: clamp(before.condition - 0.2, 0.4, 1) };
  const ops = stepOperations(s, before, decisions);
  const record: OperationsPeriodRecord = { period: week, decisions, injected: [...injected], week: ops.history.at(-1)! };
  const period = week;
  return {
    ...state,
    period,
    status: period >= state.totalPeriods ? 'completed' : 'active',
    ops,
    history: [...state.history, record],
  };
}

/** Replay a decision sequence (with the injections recorded in each period) from a seed. */
export function replayOperationsLab(config: OperationsLabConfig, initial: OperationsLabState, seed: number, records: { decisions: OperationsDecision; injected: string[] }[]): OperationsLabState {
  let s: OperationsLabState = { ...initial, seed, ops: initialOperations(config.scenario, seed), history: [], period: 0, status: 'active' };
  for (const r of records) s = stepOperationsLab(config, s, r.decisions, r.injected);
  return s;
}

export function operationsParticipantView(config: OperationsLabConfig, s: OperationsLabState) {
  return { ...s, view: 'participant' as const, effectiveLeadTimes: leadTimes(config, s.difficulty) };
}

export function leadTimes(config: OperationsLabConfig, difficulty: Difficulty) {
  const e = difficultyScenario(config.scenario, difficulty);
  return { primary: e.primaryLead, secondary: e.secondaryLead, express: 1 };
}

/** Operations has no assessed hidden state: the formative lab already runs in the browser (security S-07). */
export function operationsPublicConfig(config: OperationsLabConfig) {
  return config;
}

/**
 * Decision preview: hold the draft for every remaining week and run it in
 * fresh random worlds. The worlds are derived from, but never equal to, the
 * run's own seed, so a preview cannot reveal the run's actual future.
 */
export function previewOperationsLab(config: OperationsLabConfig, state: OperationsLabState, draft: unknown, worlds = 48) {
  if (state.status !== 'active') throw new Error('This run has ended.');
  const d = sanitiseOperationsLab(config, draft);
  const n = Math.round(clamp(worlds, 8, 96));
  const remaining = state.totalPeriods - state.period;
  const service: number[] = [], cost: number[] = [], carbon: number[] = [];
  let met = 0;
  const s = config.scenario;
  for (let i = 0; i < n; i++) {
    let x: OperationsLabState = { ...state, ops: { ...state.ops, seed: deriveSeed(state.seed, `ops-preview-${state.period}-${i}`) } };
    for (let k = 0; k < remaining; k++) x = stepOperationsLab(config, x, d, []);
    const m = operationsMetrics(x.ops);
    service.push(m.service);
    cost.push(m.totalCost);
    carbon.push(m.carbon);
    if (m.service >= s.serviceTarget && m.totalCost <= s.costTarget && m.carbon <= s.carbonTarget) met++;
  }
  return {
    worlds: n,
    weeksSimulated: remaining,
    decision: d,
    service: summarise(service),
    cost: summarise(cost),
    carbon: summarise(carbon),
    targetRate: met / n,
    note: 'Whole-run totals if this week’s decision were repeated every remaining week, across simulated worlds. A model distribution, not a forecast; instructor events are not included.',
  };
}

/** Open-loop counterfactual: change one week's decision and replay later recorded decisions and events unchanged, in the same world. */
export function operationsCounterfactual(config: OperationsLabConfig, initial: OperationsLabState, state: OperationsLabState, fromPeriod: number, decision: unknown) {
  if (!Number.isInteger(fromPeriod) || fromPeriod < 1 || fromPeriod > state.history.length) throw new Error('Invalid period');
  const alt = sanitiseOperationsLab(config, decision);
  const records = state.history.map((h) => ({ decisions: h.period === fromPeriod ? alt : h.decisions, injected: h.injected }));
  const branch = replayOperationsLab(config, initial, state.seed, records);
  return {
    kind: 'open-loop' as const,
    fromPeriod,
    alternative: alt,
    original: operationsMetrics(state.ops),
    branch: operationsMetrics(branch.ops),
    note: 'Open loop: later decisions are replayed unchanged, so this does not show how you might have adapted. It describes the model, not real-world causality.',
  };
}
