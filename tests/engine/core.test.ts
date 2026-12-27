import { describe, expect, it } from 'vitest';
import { CORE_SCENARIOS } from '@/engine/core/scenarios';
import { initCoreState, stepCore, defaultDecisions, sanitiseDecisions } from '@/engine/core/model';
import { replayCore, runCounterfactual, attributePeriod, previewDecisions, luckAnalysis, DECISION_CATEGORIES, ATTRIBUTION_METRICS } from '@/engine/core/analysis';
import { assessCore } from '@/engine/core/assessment';
import { stream } from '@/engine/kernel/rng';
import type { CoreConfig, CoreDecisions, CoreState } from '@/engine/core/types';
import type { Difficulty } from '@/engine/kernel/types';

const TOL = 1e-4;

function start(sc: (typeof CORE_SCENARIOS)[number], seed = 11, difficulty: Difficulty = sc.meta.defaultDifficulty) {
  return initCoreState(sc.config, { scenarioId: sc.meta.id, scenarioVersion: sc.meta.version, seed, difficulty });
}

/** A random but legal-ish perturbation of the current decisions. */
function randomDecisions(config: CoreConfig, state: CoreState, salt: number): CoreDecisions {
  const r = stream(salt, state.period + 1, 'test-decisions');
  const d = defaultDecisions(config, state);
  for (const p of config.products) {
    const cur = d.commercial.products[p.id];
    cur.price = p.basePrice * r.uniform(0.6, 1.6);
    cur.marketing = cur.marketing * r.uniform(0, 2.5);
    d.operations.production[p.id] = (d.operations.production[p.id] ?? 0) * r.uniform(0.3, 1.8);
  }
  d.commercial.creditTermsDays = r.uniform(0, 90);
  d.operations.capacityOrders = r.chance(0.15) ? 1 : 0;
  d.operations.maintenance *= r.uniform(0, 2);
  d.operations.overtimePolicy = r.uniform(0, 0.25);
  for (const s of config.suppliers) d.supply.allocation[s.id] = r.uniform(0, 1);
  d.supply.safetyStockWeeks = r.uniform(0, 8);
  d.supply.contract = r.chance(0.5) ? 'fixed' : 'spot';
  d.people.hires.operations = Math.round(r.uniform(-8, 12));
  d.people.hires.sales = Math.round(r.uniform(-2, 4));
  d.people.wageIndex = r.uniform(0.85, 1.2);
  d.innovation.exploration = r.chance(0.3) ? config.innovation.explorationThreshold * r.uniform(0.1, 0.6) : 0;
  d.innovation.launch = state.innovation.productReady;
  d.finance.termDebtChange = r.chance(0.2) ? r.uniform(-0.2, 0.3) * config.finance.openingTermDebt : 0;
  d.finance.dividend = r.chance(0.2) ? config.finance.adminCostPerQuarter * r.uniform(0, 2) : 0;
  d.finance.payablesDays = r.uniform(20, 90);
  return d;
}

function expectStatementsBalanced(s: CoreState) {
  for (const h of s.history) {
    for (const [k, v] of Object.entries(h.statements.checks)) {
      expect(Math.abs(v), `${s.scenarioId} ${h.label} ${k}`).toBeLessThan(TOL * Math.max(1, Math.abs(h.statements.balance.totalAssets) * 1e-6));
    }
  }
}

describe.each(CORE_SCENARIOS.map((sc) => [sc.meta.id, sc] as const))('PRAXIS CORE scenario %s', (_id, sc) => {
  it('has coherent metadata', () => {
    expect(sc.meta.lab).toBe('core');
    expect(sc.meta.learningObjectives.length).toBeGreaterThan(2);
    expect(sc.meta.provenance.length).toBeGreaterThan(20);
    const weights = sc.meta.rubric.dimensions.reduce((a, d) => a + d.weight, 0);
    expect(weights).toBeCloseTo(1, 5);
    expect(sc.config.periods).toBeGreaterThan(3);
  });

  it('runs a full simulation on the default plan with balanced statements', () => {
    let s = start(sc);
    while (s.status === 'active') s = stepCore(sc.config, s, defaultDecisions(sc.config, s));
    expect(s.history.length).toBeGreaterThan(0);
    expectStatementsBalanced(s);
    for (const h of s.history) {
      expect(Number.isFinite(h.kpis.netIncome)).toBe(true);
      expect(h.kpis.fillRate).toBeGreaterThanOrEqual(0);
      expect(h.kpis.fillRate).toBeLessThanOrEqual(1 + 1e-9);
      expect(h.kpis.marketShare).toBeGreaterThanOrEqual(0);
      expect(h.kpis.marketShare).toBeLessThanOrEqual(1);
    }
  });

  it.each([1, 2, 3, 4, 5])('keeps the accounts balanced under random decisions (salt %i) at every difficulty', (salt) => {
    const difficulties: Difficulty[] = ['foundation', 'intermediate', 'advanced', 'executive'];
    let s = start(sc, 100 + salt, difficulties[salt % 4]);
    while (s.status === 'active') s = stepCore(sc.config, s, randomDecisions(sc.config, s, salt));
    expectStatementsBalanced(s);
    for (const h of s.history) {
      const b = h.statements.balance;
      expect(b.cash).toBeGreaterThanOrEqual(-1e-6);
      expect(b.inventoryFinished).toBeGreaterThanOrEqual(-1e-6);
      expect(b.inventoryMaterials).toBeGreaterThanOrEqual(-1e-6);
      expect(b.receivables).toBeGreaterThanOrEqual(-1e-6);
    }
  });

  it('is deterministic: same seed and decisions give identical results, and replay reproduces history', () => {
    const run = () => {
      let s = start(sc, 5);
      for (let i = 0; i < 4 && s.status === 'active'; i++) s = stepCore(sc.config, s, randomDecisions(sc.config, s, 9));
      return s;
    };
    const a = run();
    const b = run();
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    const replay = replayCore(sc.config, start(sc, 5), a.history, a.history.length);
    expect(JSON.stringify(replay.history.map((h) => h.kpis))).toBe(JSON.stringify(a.history.map((h) => h.kpis)));
    expect(JSON.stringify(replay.balances)).toBe(JSON.stringify(a.balances));
  });

  it('does not mutate the previous state when stepping', () => {
    const s0 = start(sc, 3);
    const snapshot = JSON.stringify(s0);
    stepCore(sc.config, s0, randomDecisions(sc.config, s0, 1));
    expect(JSON.stringify(s0)).toBe(snapshot);
  });

  it('counterfactual with the original decisions reproduces the original exactly', () => {
    const initial = start(sc, 21);
    let s = initial;
    for (let i = 0; i < 4 && s.status === 'active'; i++) s = stepCore(sc.config, s, randomDecisions(sc.config, s, 4));
    const before = JSON.stringify(s);
    const cf = runCounterfactual(sc.config, initial, s, 2, s.history[1].decisions);
    expect(JSON.stringify(cf.alternative.map((h) => h.kpis))).toBe(JSON.stringify(cf.original.map((h) => h.kpis)));
    expect(JSON.stringify(s)).toBe(before);
    for (const d of cf.divergence) expect(d.alternative).toBe(d.original);
  });

  it('counterfactual with a different decision diverges and leaves the record untouched', () => {
    const initial = start(sc, 21);
    let s = initial;
    for (let i = 0; i < 3 && s.status === 'active'; i++) s = stepCore(sc.config, s, defaultDecisions(sc.config, s));
    const alt = structuredClone(s.history[0].decisions);
    const firstProduct = sc.config.products.find((p) => !p.locked)!;
    alt.commercial.products[firstProduct.id].price *= 1.35;
    const cf = runCounterfactual(sc.config, initial, s, 1, alt, 'single-period');
    expect(cf.alternative).toHaveLength(1);
    expect(cf.alternative[0].kpis.revenue).not.toBe(cf.original[0].kpis.revenue);
  });

  it('attribution decomposes the decision effect exactly into categories plus interaction', () => {
    const s0 = start(sc, 8);
    const s1 = stepCore(sc.config, s0, defaultDecisions(sc.config, s0));
    const d = randomDecisions(sc.config, s1, 77);
    const s2 = stepCore(sc.config, s1, d);
    const att = attributePeriod(sc.config, s1, s2.history.at(-1)!);
    expect(att.changedCategories.length).toBeGreaterThan(0);
    for (const m of ATTRIBUTION_METRICS) {
      const x = att.metrics[m];
      const recomposed = x.noChange + DECISION_CATEGORIES.reduce((a, c) => a + x.byCategory[c], 0) + x.interaction;
      expect(Math.abs(recomposed - x.actual)).toBeLessThan(1e-6 * Math.max(1, Math.abs(x.actual)));
    }
  });

  it('produces Monte Carlo previews as ordered distributions', () => {
    const s0 = start(sc, 2);
    const p = previewDecisions(sc.config, s0, defaultDecisions(sc.config, s0), 30);
    expect(p.replicates).toBe(30);
    const ni = p.metrics.netIncome;
    expect(ni.p10).toBeLessThanOrEqual(ni.p50);
    expect(ni.p50).toBeLessThanOrEqual(ni.p90);
    expect(p.probabilityRevolver).toBeGreaterThanOrEqual(0);
    expect(p.probabilityRevolver).toBeLessThanOrEqual(1);
  });

  it('assessment separates outcome from reasoning and handles missing evidence', () => {
    const initial = start(sc, 4);
    let s = initial;
    while (s.status === 'active') s = stepCore(sc.config, s, defaultDecisions(sc.config, s));
    const empty = assessCore(sc.config, sc.meta.rubric, initial, s, []);
    const reasoning = empty.dimensions.find((d) => d.id === 'reasoning');
    // An empty register is evidence of undocumented reasoning (scored 0), whereas
    // calibration needs at least three checkable predictions (otherwise null).
    expect(reasoning?.score).toBe(0);
    expect(empty.dimensions.find((d) => d.id === 'calibration')?.score).toBeNull();
    expect(empty.caveats.length).toBeGreaterThan(0);
    const register = s.history.map((h) => ({
      period: h.period,
      category: 'commercial',
      action: { summary: 'Hold the plan' },
      rationale: 'We hold price because demand is price-sensitive and our awareness is still building; the risk is margin erosion if input costs rise, which we will monitor through gross margin.',
      assumptions: ['Input costs stay within 5% of current levels', 'Competitors do not cut price by more than 10%'],
      expectedConsequences: 'Stable share and a slightly lower gross margin next quarter.',
      rejectedAlternatives: ['Price cut of 10%'],
      confidence: 0.6,
      relatedRisks: ['Supplier disruption'],
      predictions: [{ metric: 'marketShare', direction: 'flat' as const }],
    }));
    const full = assessCore(sc.config, sc.meta.rubric, initial, s, register);
    const r2 = full.dimensions.find((d) => d.id === 'reasoning')!;
    expect(r2.score).not.toBeNull();
    expect(r2.evidence.length).toBeGreaterThan(0);
    expect(r2.score!).toBeGreaterThan(80);
    expect(full.weightedScore!).toBeGreaterThanOrEqual(0);
    expect(full.weightedScore!).toBeLessThanOrEqual(100);
    expect(full.coverage).toBeGreaterThan(empty.coverage);
  });
});

describe('PRAXIS CORE edge cases', () => {
  const kestrel = CORE_SCENARIOS.find((s) => s.meta.id === 'core-kestrel')!;

  it('sanitises malformed input (NaN, missing sections, out-of-range values)', () => {
    const s0 = start(kestrel);
    const bad = {
      commercial: { products: { classic: { price: Number.NaN, marketing: -5, active: true } }, creditTermsDays: 999 },
      operations: { production: { classic: Number.POSITIVE_INFINITY } },
      finance: { dividend: -100 },
    } as unknown as CoreDecisions;
    const clean = sanitiseDecisions(kestrel.config, s0, bad);
    expect(clean.commercial.products.classic.price).toBe(kestrel.config.products[0].basePrice);
    expect(clean.commercial.products.classic.marketing).toBe(0);
    expect(clean.commercial.creditTermsDays).toBe(120);
    expect(clean.finance.dividend).toBe(0);
    expect(clean.people).toBeDefined();
    const s1 = stepCore(kestrel.config, s0, bad);
    expectStatementsBalanced(s1);
  });

  it('handles zero sales (all products withdrawn) without breaking the accounts', () => {
    let s = start(kestrel);
    for (let i = 0; i < 3; i++) {
      const d = defaultDecisions(kestrel.config, s);
      for (const p of kestrel.config.products) d.commercial.products[p.id].active = false;
      s = stepCore(kestrel.config, s, d);
    }
    expectStatementsBalanced(s);
    expect(s.history.at(-1)!.kpis.unitsSold).toBe(0);
    expect(s.history.at(-1)!.kpis.revenue).toBe(0);
  });

  it('prohibitive prices collapse volume relative to the default plan', () => {
    const s0 = start(kestrel);
    const base = stepCore(kestrel.config, s0, defaultDecisions(kestrel.config, s0)).history[0];
    const d = defaultDecisions(kestrel.config, s0);
    for (const p of kestrel.config.products) d.commercial.products[p.id].price = p.basePrice * 3;
    const high = stepCore(kestrel.config, s0, d);
    expectStatementsBalanced(high);
    expect(high.history[0].kpis.demand).toBeLessThan(base.kpis.demand * 0.3);
  });

  it('cuts prices to drive excess demand: fill rate drops and stockouts are traced', () => {
    let s = start(kestrel);
    const d = defaultDecisions(kestrel.config, s);
    for (const p of kestrel.config.products) {
      d.commercial.products[p.id].price = p.basePrice * 0.45;
      d.commercial.products[p.id].marketing *= 3;
    }
    s = stepCore(kestrel.config, s, d);
    const r = s.history[0];
    expect(r.kpis.fillRate).toBeLessThan(0.95);
    expect(r.traces.some((t) => t.id === 'market:stockout')).toBe(true);
  });

  it('cash shortfalls draw on the revolver, then emergency funding, then lead to insolvency', () => {
    let s = start(kestrel, 3, 'advanced');
    const seen = new Set<string>();
    for (let i = 0; i < 8 && s.status === 'active'; i++) {
      const d = defaultDecisions(kestrel.config, s);
      d.finance.dividend = 4_000_000;
      d.operations.capacityOrders = 3;
      for (const p of kestrel.config.products) d.commercial.products[p.id].marketing = 2_000_000;
      s = stepCore(kestrel.config, s, d);
      const b = s.history.at(-1)!.statements.balance;
      if (b.revolver > 0) seen.add('revolver');
      if (b.emergencyLoan > 0) seen.add('emergency');
    }
    expect(seen.has('revolver')).toBe(true);
    expect(seen.has('emergency')).toBe(true);
    expect(s.status).toBe('insolvent');
    expectStatementsBalanced(s);
    expect(() => stepCore(kestrel.config, s, defaultDecisions(kestrel.config, s))).toThrow();
  });

  it('applies instructor-injected events in the period they are injected', () => {
    const s0 = start(kestrel);
    const withEvent = stepCore(kestrel.config, s0, defaultDecisions(kestrel.config, s0), { injectEvents: ['safety-recall'] });
    const without = stepCore(kestrel.config, s0, defaultDecisions(kestrel.config, s0));
    expect(withEvent.history[0].events).toContain('safety-recall');
    expect(without.history[0].events).not.toContain('safety-recall');
    expect(withEvent.history[0].kpis.revenue).not.toBe(without.history[0].kpis.revenue);
    expectStatementsBalanced(withEvent);
  });

  it('total supplier failure stops materials arriving but the books still balance', () => {
    const cfg = structuredClone(kestrel.config);
    cfg.suppliers = cfg.suppliers.map((sp) => ({ ...sp, reliability: 0 }));
    let s = initCoreState(cfg, { scenarioId: 'core-kestrel', scenarioVersion: 1, seed: 4, difficulty: 'executive' });
    for (let i = 0; i < 3 && s.status === 'active'; i++) s = stepCore(cfg, s, defaultDecisions(cfg, s));
    expectStatementsBalanced(s);
    expect(s.history.some((h) => h.traces.some((t) => t.id.startsWith('supply:disruption')))).toBe(true);
  });

  it('difficulty changes mechanics, not just labels', () => {
    const f = start(kestrel, 9, 'foundation');
    const e = start(kestrel, 9, 'executive');
    const d = defaultDecisions(kestrel.config, f);
    const rf = stepCore(kestrel.config, f, d).history[0];
    const re = stepCore(kestrel.config, e, d).history[0];
    expect(rf.kpis.revenue).not.toBe(re.kpis.revenue);
  });

  it('luck analysis places the realised result within a replicated distribution', () => {
    const initial = start(kestrel, 6);
    let s = initial;
    for (let i = 0; i < 4 && s.status === 'active'; i++) s = stepCore(kestrel.config, s, defaultDecisions(kestrel.config, s));
    const l = luckAnalysis(kestrel.config, initial, s, 20);
    expect(l.replicates).toBe(20);
    expect(l.percentile).toBeGreaterThanOrEqual(0);
    expect(l.percentile).toBeLessThanOrEqual(1);
  });
});
