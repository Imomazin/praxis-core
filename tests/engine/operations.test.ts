import { describe, expect, it } from 'vitest';
import { OPERATIONS_SCENARIOS, initialOperations, defaultOperations, stepOperations, operationsMetrics, replayOperations, comparePolicies, branchOperations, sanitiseOperations } from '../../src/engine/operations/model';

describe('Operations flow and decision science', () => {
  for (const scenario of OPERATIONS_SCENARIOS) {
    it(`${scenario.id}: unit, order and customer-demand conservation in 30 worlds`, () => {
      for (let seed = 1; seed <= 30; seed++) {
        let state = initialOperations(scenario, seed);
        const d = defaultOperations(scenario);
        for (let i = 0; i < scenario.weeks; i++) {
          const before = state;
          state = stepOperations(scenario, state, { ...d, overtime: i % 2 ? .5 : 0, express: i % 3 ? 0 : 75, secondaryShare: i % 3 / 2 });
          const w = state.history.at(-1)!;
          expect(before.raw + w.received).toBe(state.raw + w.attempted);
          expect(before.stock + w.good).toBe(state.stock + w.shipped);
          expect(before.backlog + w.demand).toBe(w.shipped + w.cancelled + state.backlog);
          expect(w.attempted).toBe(w.good + w.scrap);
          expect(before.pipeline.reduce((n, p) => n + p.units, 0) + w.decision.order + w.decision.express).toBe(w.received + w.transit);
          expect(w.attempted).toBeLessThanOrEqual(w.effectiveCapacity);
          expect(w.immediate).toBeLessThanOrEqual(w.demand);
          expect(w.totalCost).toBeCloseTo(Object.values(w.costs).reduce((a, b) => a + b, 0));
          expect(Math.min(state.raw, state.stock, state.backlog, w.transit)).toBeGreaterThanOrEqual(0);
          expect(state.condition).toBeGreaterThanOrEqual(.4);
          expect(state.condition).toBeLessThanOrEqual(1);
        }
        expect(operationsMetrics(state).service).toBeGreaterThanOrEqual(0);
        expect(operationsMetrics(state).service).toBeLessThanOrEqual(1);
        expect(replayOperations(scenario, seed, state.history.map(w => w.decision))).toEqual(state);
      }
    });
    it(`${scenario.id}: replay and branch do not mutate original or change exogenous demand`, () => {
      const d = defaultOperations(scenario);
      const original = replayOperations(scenario, 47, Array.from({ length: scenario.weeks }, () => d));
      const frozen = structuredClone(original);
      const branch = branchOperations(scenario, original, 3, { ...d, order: scenario.demand * 2, secondaryShare: 1 });
      expect(original).toEqual(frozen);
      expect(branch.history.slice(0, 2)).toEqual(original.history.slice(0, 2));
      expect(branch.history.map(w => w.demand)).toEqual(original.history.map(w => w.demand));
      expect(branch.history[2].decision).not.toEqual(original.history[2].decision);
    });
  }
  it('identical policies produce zero paired deltas', () => {
    const s = OPERATIONS_SCENARIOS[0], d = defaultOperations(s);
    const r = comparePolicies(s, 1, d, d, 12);
    expect(r.first).toEqual(r.second);
    expect(r.paired.service.min).toBe(0); expect(r.paired.cost.max).toBe(0); expect(r.paired.carbon.mean).toBe(0);
    expect(r.firstTargetRate).toBe(r.secondTargetRate);
  });
  it('never receives a new purchase order in the ordering week', () => {
    const s = OPERATIONS_SCENARIOS[0], d = defaultOperations(s);
    const state = stepOperations(s, initialOperations(s, 1), { ...d, express: 100, secondaryShare: 1, production: 0 });
    expect(state.history[0].received).toBe(0);
    expect(state.pipeline.reduce((n, p) => n + p.units, 0)).toBe(d.order + 100);
  });
  it('zero production and no orders cannot manufacture or receive new units', () => {
    const s = OPERATIONS_SCENARIOS[0], d = defaultOperations(s);
    const state = replayOperations(s, 2, Array.from({ length: s.weeks }, () => ({ ...d, order: 0, express: 0, production: 0 })));
    expect(state.raw).toBe(s.initialRaw); expect(state.history.every(w => w.good === 0 && w.received === 0)).toBe(true);
    expect(operationsMetrics(state).immediate).toBeLessThanOrEqual(s.initialStock);
    expect(() => stepOperations(s, state, d)).toThrow();
  });
  it('validates malformed numeric decisions and rejects invalid replay branches', () => {
    const s = OPERATIONS_SCENARIOS[0], d = defaultOperations(s);
    const clean = sanitiseOperations(s, { ...d, order: Infinity, express: -3, overtime: 5, maintenance: NaN });
    expect(clean.order).toBe(0); expect(clean.express).toBe(0); expect(clean.overtime).toBe(.5); expect(clean.maintenance).toBe(0);
    expect(() => branchOperations(s, initialOperations(s, 1), 0, d)).toThrow();
  });
});
