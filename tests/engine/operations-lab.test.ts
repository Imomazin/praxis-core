import { describe, expect, it } from 'vitest';
import {
  initOperationsLab,
  stepOperationsLab,
  sanitiseOperationsLab,
  defaultOperationsLab,
  replayOperationsLab,
  difficultyScenario,
  previewOperationsLab,
  operationsCounterfactual,
  leadTimes,
  type OperationsLabState,
} from '@/engine/operations/lab';
import { buildOperationsDebrief } from '@/engine/operations/debrief';
import { OPERATIONS_LAB_SCENARIOS, OPERATIONS_RUBRIC } from '@/engine/operations/scenarios';
import { operationsMetrics } from '@/engine/operations/model';
import type { Difficulty } from '@/engine/kernel/types';

const entry = (id: string) => OPERATIONS_LAB_SCENARIOS.find((s) => s.meta.id === id)!;
const init = (id = 'operations-riverbend', seed = 4242, difficulty: Difficulty = 'intermediate') => {
  const e = entry(id);
  return { e, s: initOperationsLab(e.config, { scenarioId: e.meta.id, scenarioVersion: 1, seed, difficulty }) };
};
const playAll = (id = 'operations-riverbend', seed = 4242, difficulty: Difficulty = 'intermediate', inject: Record<number, string[]> = {}) => {
  const { e, s: s0 } = init(id, seed, difficulty);
  let s = s0;
  while (s.status === 'active') s = stepOperationsLab(e.config, s, { ...defaultOperationsLab(e.config), order: 500 + 10 * s.period }, inject[s.period + 1] ?? []);
  return { e, s0, s };
};

describe('Operations as an institutional laboratory', () => {
  it('catalogues all three contexts with valid metadata and a rubric whose weights sum to 1', () => {
    expect(OPERATIONS_LAB_SCENARIOS.map((x) => x.meta.id)).toEqual(['operations-riverbend', 'operations-savana', 'operations-nordwind']);
    for (const x of OPERATIONS_LAB_SCENARIOS) {
      expect(x.meta.lab).toBe('operations');
      expect(x.meta.provenance).toMatch(/illustrative/i);
    }
    expect(OPERATIONS_RUBRIC.dimensions.reduce((a, d) => a + d.weight, 0)).toBeCloseTo(1, 10);
  });

  it('runs to completion over the scenario weeks and then refuses further steps', () => {
    for (const x of OPERATIONS_LAB_SCENARIOS) {
      const { s } = playAll(x.meta.id);
      expect(s.status).toBe('completed');
      expect(s.period).toBe(x.config.scenario.weeks);
      expect(s.history).toHaveLength(x.config.scenario.weeks);
      expect(() => stepOperationsLab(x.config, s, {})).toThrow();
    }
  });

  it('replays exactly from the seed, decisions and recorded instructor events', () => {
    const { e, s0, s } = playAll('operations-savana', 77, 'advanced', { 3: ['ops-port-closure'], 5: ['ops-demand-surge', 'ops-equipment-failure'] });
    const again = replayOperationsLab(e.config, s0, s.seed, s.history.map((h) => ({ decisions: h.decisions, injected: h.injected })));
    expect(JSON.stringify(again)).toBe(JSON.stringify(s));
  });

  it('conserves units every week: components and finished goods reconcile through every recorded flow', () => {
    for (const x of OPERATIONS_LAB_SCENARIOS) {
      const { s0, s } = playAll(x.meta.id, 9, 'executive', { 2: ['ops-port-closure'], 4: ['ops-demand-surge'] });
      let raw = s0.ops.raw;
      let stock = s0.ops.stock;
      let backlog = 0;
      for (const h of s.history) {
        const w = h.week;
        expect(w.raw).toBe(raw + w.received - w.attempted);
        expect(w.good + w.scrap).toBe(w.attempted);
        expect(w.stock).toBe(stock + w.good - w.oldFilled - w.immediate);
        expect(w.backlog).toBe(backlog - w.oldFilled + w.demand - w.immediate - w.cancelled);
        expect(Math.min(w.raw, w.stock, w.backlog)).toBeGreaterThanOrEqual(0);
        raw = w.raw;
        stock = w.stock;
        backlog = w.backlog;
      }
    }
  });

  it('difficulty changes mechanics: lead times, volatility and disruption likelihood', () => {
    const c = entry('operations-nordwind').config;
    const f = difficultyScenario(c.scenario, 'foundation');
    const x = difficultyScenario(c.scenario, 'executive');
    expect(f.volatility).toBeLessThan(x.volatility);
    expect(f.disruptionProbability).toBeLessThan(x.disruptionProbability);
    expect(leadTimes(c, 'foundation').primary).toBeLessThan(leadTimes(c, 'executive').primary);
    // And the outcomes differ in the same world.
    expect(operationsMetrics(playAll('operations-nordwind', 5, 'foundation').s.ops)).not.toEqual(operationsMetrics(playAll('operations-nordwind', 5, 'executive').s.ops));
  });

  it('applies an instructor event only in the week it is queued for, and rejects unknown events', () => {
    const { e, s: s0 } = init();
    const d = defaultOperationsLab(e.config);
    const base = stepOperationsLab(e.config, s0, d, []);
    const surge = stepOperationsLab(e.config, s0, d, ['ops-demand-surge']);
    expect(surge.ops.history[0].demand).toBeGreaterThan(base.ops.history[0].demand);
    // Next week, with no event, demand draws are identical again.
    const base2 = stepOperationsLab(e.config, base, d, []);
    const surge2 = stepOperationsLab(e.config, surge, d, []);
    expect(surge2.ops.history[1].demand).toBe(base2.ops.history[1].demand);
    const failed = stepOperationsLab(e.config, s0, d, ['ops-equipment-failure']);
    expect(failed.ops.history[0].effectiveCapacity).toBeLessThan(base.ops.history[0].effectiveCapacity);
    expect(() => stepOperationsLab(e.config, s0, d, ['not-an-event'])).toThrow(/Unknown instructor event/);
  });

  it('sanitises untrusted decisions into bounded values', () => {
    const c = entry('operations-riverbend').config;
    const d = sanitiseOperationsLab(c, { order: -5, secondaryShare: 9, express: 'x', production: Infinity, overtime: 2, maintenance: NaN, inspection: 0.5, extra: 'ignored' });
    expect(d.order).toBe(0);
    expect(d.secondaryShare).toBe(1);
    expect(d.express).toBe(defaultOperationsLab(c).express);
    expect(d.overtime).toBe(0.5);
    expect(d.maintenance).toBe(defaultOperationsLab(c).maintenance);
    expect(Object.keys(d).sort()).toEqual(['express', 'inspection', 'maintenance', 'order', 'overtime', 'production', 'secondaryShare']);
    expect(sanitiseOperationsLab(c, null)).toEqual(defaultOperationsLab(c));
  });

  it('previews are deterministic, leave the run untouched and do not replay the run’s own future', () => {
    const { e, s: s0 } = init();
    const s1 = stepOperationsLab(e.config, s0, defaultOperationsLab(e.config));
    const before = JSON.stringify(s1);
    const a = previewOperationsLab(e.config, s1, defaultOperationsLab(e.config), 16);
    const b = previewOperationsLab(e.config, s1, defaultOperationsLab(e.config), 16);
    expect(a).toEqual(b);
    expect(JSON.stringify(s1)).toBe(before);
    // Holding the default to the end in the actual world gives one value; the preview spreads across other worlds.
    let actual: OperationsLabState = s1;
    while (actual.status === 'active') actual = stepOperationsLab(e.config, actual, defaultOperationsLab(e.config));
    expect(a.service.p90 - a.service.p10).toBeGreaterThan(0);
    expect(a.weeksSimulated).toBe(e.config.scenario.weeks - 1);
  });

  it('a counterfactual that repeats the original decision reproduces the original outcome', () => {
    const { e, s0, s } = playAll();
    const same = operationsCounterfactual(e.config, s0, s, 3, s.history[2].decisions);
    expect(same.branch).toEqual(same.original);
    const changed = operationsCounterfactual(e.config, s0, s, 3, { ...s.history[2].decisions, express: 300 });
    expect(changed.branch.totalCost).not.toBe(same.original.totalCost);
    expect(changed.kind).toBe('open-loop');
  });

  it('builds a deterministic debrief that separates policy robustness from the actual world', () => {
    const { e, s0, s } = playAll('operations-riverbend', 31);
    const a = buildOperationsDebrief(e.config, e.meta.rubric, s0, s, [], { worlds: 16 });
    const b = buildOperationsDebrief(e.config, e.meta.rubric, s0, s, [], { worlds: 16 });
    expect(a).toEqual(b);
    expect(a.luck.worlds).toBe(16);
    expect(a.luck.actualPercentile).toBeGreaterThanOrEqual(0);
    expect(a.luck.actualPercentile).toBeLessThanOrEqual(1);
    const reasoning = a.assessment.dimensions.find((d) => d.id === 'reasoning')!;
    expect(reasoning.score).toBe(0);
    for (const d of a.assessment.dimensions) if (d.score !== null) expect(d.score).toBeGreaterThanOrEqual(0);
    expect(a.assessment.caveats.join(' ')).toMatch(/not grades/);
  });

  it('does not reward not operating: starving the line scores below the default and a well-supplied policy', () => {
    // Ordering nothing starves the line in every world. It emits almost nothing, which must not earn emissions credit.
    const { e, s: s0 } = init('operations-riverbend', 11);
    let starved = s0;
    while (starved.status === 'active') starved = stepOperationsLab(e.config, starved, { ...defaultOperationsLab(e.config), order: 0, express: 0 });
    let sensible = s0;
    while (sensible.status === 'active') sensible = stepOperationsLab(e.config, sensible, defaultOperationsLab(e.config));
    const p = (x: OperationsLabState) => buildOperationsDebrief(e.config, e.meta.rubric, s0, x, [], { worlds: 16 }).assessment.dimensions.find((d) => d.id === 'policy')!.score!;
    let supplied = s0;
    while (supplied.status === 'active') supplied = stepOperationsLab(e.config, supplied, { ...defaultOperationsLab(e.config), order: Math.round(e.config.scenario.demand * 1.15), secondaryShare: 0.5 });
    expect(p(sensible)).toBeGreaterThan(p(starved) + 10);
    expect(p(supplied)).toBeGreaterThan(p(sensible));
  });
});
