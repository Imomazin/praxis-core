/**
 * Scenario event system shared by all laboratories.
 *
 * An event is data, not code. Scenario designers (PRAXIS STUDIO) author events
 * as JSON: when they fire (scheduled / conditional / probabilistic /
 * instructor / participant), what they change (effects on named modifiers),
 * whether participants are told (visibility), and what they cascade into.
 *
 * Conditions are evaluated against a flat metric map produced by each lab
 * engine at the end of every period, so a condition such as
 *   { all: [ {metric: 'supply.reliabilityMin', op: '<', value: 0.8},
 *            {metric: 'supply.coverageWeeks',  op: '<', value: 2} ] }
 * reads exactly like the instructor wrote it.
 */
import { stream } from './rng';
import type { Notice } from './types';

/**
 * Expiry used for permanent modifiers. Deliberately finite: Infinity does not
 * survive JSON serialisation (it becomes null), which would silently drop
 * permanent effects from persisted sessions.
 */
export const PERMANENT_UNTIL = 1_000_000;

export type Comparator = '<' | '<=' | '>' | '>=' | '==' | '!=';

export type Condition =
  | { all: Condition[] }
  | { any: Condition[] }
  | { not: Condition }
  | { metric: string; op: Comparator; value: number };

export type EffectOp = 'multiply' | 'add' | 'set';

export interface Effect {
  /** Modifier key, e.g. "demand.segment:value", "supplier:S2.reliability", "economy.interestRate". */
  target: string;
  op: EffectOp;
  value: number;
  /** Number of periods the effect lasts (1 = this period only). 0 = permanent. */
  duration: number;
}

export type TriggerKind = 'scheduled' | 'conditional' | 'probabilistic' | 'instructor' | 'participant';

export interface EventDefinition {
  id: string;
  title: string;
  description: string;
  kind: TriggerKind;
  trigger: {
    period?: number;
    when?: Condition;
    probability?: number;
    /** Window in which conditional/probabilistic triggers are armed. */
    fromPeriod?: number;
    toPeriod?: number;
    once?: boolean;
  };
  effects: Effect[];
  visibility: 'public' | 'hidden';
  tone?: Notice['tone'];
  /** Event ids that become eligible (armed) after this fires. */
  cascade?: string[];
  /** Cascaded events are only eligible once armed. */
  requiresArming?: boolean;
  tags?: string[];
}

export interface ActiveModifier {
  eventId: string;
  target: string;
  op: EffectOp;
  value: number;
  /** Last period (inclusive) in which the modifier applies. PERMANENT_UNTIL for permanent (finite so state survives JSON persistence). */
  until: number;
}

export interface EventLogEntry {
  eventId: string;
  period: number;
  title: string;
  description: string;
  visibility: 'public' | 'hidden';
  kind: TriggerKind;
}

export interface EventState {
  fired: Record<string, number[]>;
  armed: string[];
  modifiers: ActiveModifier[];
  log: EventLogEntry[];
  /** Instructor- or participant-injected event ids waiting for the next period. */
  queued: string[];
}

export function createEventState(): EventState {
  return { fired: {}, armed: [], modifiers: [], log: [], queued: [] };
}

export function evaluateCondition(cond: Condition, metrics: Record<string, number>): boolean {
  if ('all' in cond) return cond.all.every((c) => evaluateCondition(c, metrics));
  if ('any' in cond) return cond.any.some((c) => evaluateCondition(c, metrics));
  if ('not' in cond) return !evaluateCondition(cond.not, metrics);
  const v = metrics[cond.metric];
  if (v === undefined || Number.isNaN(v)) return false;
  switch (cond.op) {
    case '<':
      return v < cond.value;
    case '<=':
      return v <= cond.value;
    case '>':
      return v > cond.value;
    case '>=':
      return v >= cond.value;
    case '==':
      return v === cond.value;
    case '!=':
      return v !== cond.value;
  }
}

/** Collect metric names referenced by a condition (used by STUDIO validation). */
export function conditionMetrics(cond: Condition): string[] {
  if ('all' in cond) return cond.all.flatMap(conditionMetrics);
  if ('any' in cond) return cond.any.flatMap(conditionMetrics);
  if ('not' in cond) return conditionMetrics(cond.not);
  return [cond.metric];
}

export function describeCondition(cond: Condition): string {
  if ('all' in cond) return cond.all.map(describeCondition).join(' AND ');
  if ('any' in cond) return '(' + cond.any.map(describeCondition).join(' OR ') + ')';
  if ('not' in cond) return 'NOT (' + describeCondition(cond.not) + ')';
  return `${cond.metric} ${cond.op} ${cond.value}`;
}

/**
 * Decide which events fire at the start of `period`, given the metrics at the
 * end of the previous period. Mutates `es` (fired, modifiers, log, armed, queue).
 */
export function resolveEvents(
  defs: readonly EventDefinition[],
  es: EventState,
  period: number,
  metrics: Record<string, number>,
  seed: number,
  opts: { advancedEvents: boolean; volatility: number },
): EventLogEntry[] {
  const firedNow: EventLogEntry[] = [];
  const queued = new Set(es.queued);
  es.queued = [];

  for (const def of defs) {
    if (!opts.advancedEvents && def.tags?.includes('advanced')) continue;
    const already = es.fired[def.id]?.length ?? 0;
    if ((def.trigger.once ?? true) && already > 0) continue;
    if (def.requiresArming && !es.armed.includes(def.id)) continue;
    const t = def.trigger;
    const inWindow = (t.fromPeriod === undefined || period >= t.fromPeriod) && (t.toPeriod === undefined || period <= t.toPeriod);

    let fire = false;
    switch (def.kind) {
      case 'scheduled':
        fire = t.period === period;
        break;
      case 'conditional':
        fire = inWindow && !!t.when && evaluateCondition(t.when, metrics);
        break;
      case 'probabilistic': {
        const condOk = !t.when || evaluateCondition(t.when, metrics);
        const p = Math.min(1, (t.probability ?? 0) * opts.volatility);
        fire = inWindow && condOk && stream(seed, period, `event:${def.id}`).chance(p);
        break;
      }
      case 'instructor':
      case 'participant':
        fire = queued.has(def.id);
        break;
    }
    if (!fire) continue;

    es.fired[def.id] = [...(es.fired[def.id] ?? []), period];
    for (const e of def.effects) {
      es.modifiers.push({
        eventId: def.id,
        target: e.target,
        op: e.op,
        value: e.value,
        until: e.duration === 0 ? PERMANENT_UNTIL : period + e.duration - 1,
      });
    }
    for (const c of def.cascade ?? []) if (!es.armed.includes(c)) es.armed.push(c);
    const entry: EventLogEntry = {
      eventId: def.id,
      period,
      title: def.title,
      description: def.description,
      visibility: def.visibility,
      kind: def.kind,
    };
    es.log.push(entry);
    firedNow.push(entry);
  }
  // Drop expired modifiers.
  es.modifiers = es.modifiers.filter((m) => m.until >= period);
  return firedNow;
}

/**
 * Apply all active modifiers for `target` to a base value.
 * Order: set (last wins) -> multiply -> add.
 */
export function modified(es: EventState, target: string, base: number, period: number): number {
  let v = base;
  const active = es.modifiers.filter((m) => m.target === target && m.until >= period);
  const sets = active.filter((m) => m.op === 'set');
  if (sets.length) v = sets[sets.length - 1].value;
  for (const m of active) if (m.op === 'multiply') v *= m.value;
  for (const m of active) if (m.op === 'add') v += m.value;
  return v;
}

export function hasModifier(es: EventState, target: string, period: number): boolean {
  return es.modifiers.some((m) => m.target === target && m.until >= period);
}
