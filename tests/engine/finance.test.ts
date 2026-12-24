import { describe, expect, it } from 'vitest';
import { npv, irr, payback, annualToQuarterly, quarterlyToAnnual } from '@/engine/finance/appraisal';
import { financeView, valueCreation } from '@/engine/finance/analytics';
import { initCoreState, stepCore, defaultDecisions, capitalChargeRate } from '@/engine/core/model';
import type { CoreConfig, CoreDecisions, CoreState } from '@/engine/core/types';
import { CORE_SCENARIOS } from '@/engine/core/scenarios';
import { CAPSTONE_SCENARIOS } from '@/engine/capstone/scenarios';
import { initCapstoneState, stepCapstone, defaultCapstoneDecisions } from '@/engine/capstone/model';
import { stream } from '@/engine/kernel/rng';

describe('investment appraisal', () => {
  it('matches textbook NPV and IRR cases', () => {
    expect(npv(0.1, [-1000, 300, 400, 500])).toBeCloseTo(-1000 + 300 / 1.1 + 400 / 1.21 + 500 / 1.331, 9);
    expect(irr([-100, 110]).irr).toBeCloseTo(0.1, 9);
    expect(irr([-100, 0, 121]).irr).toBeCloseTo(0.1, 9);
    const r = irr([-1000, 300, 400, 500]);
    expect(r.multiple).toBe(false);
    expect(Math.abs(npv(r.irr!, [-1000, 300, 400, 500]))).toBeLessThan(1e-6);
  });

  it('says when there is no IRR or more than one', () => {
    expect(irr([100, 50, 20]).irr).toBeNull();
    expect(irr([-100, -50]).reason).toMatch(/never change sign/);
    // (1+r)^2·(-100) + 230(1+r) - 132 = 0 has roots at 10% and 20%.
    const m = irr([-100, 230, -132]);
    expect(m.multiple).toBe(true);
    expect([0.1, 0.2].some((x) => Math.abs(m.irr! - x) < 1e-9)).toBe(true);
  });

  it('computes simple and discounted payback', () => {
    expect(payback([-100, 40, 40, 40])).toBeCloseTo(2.5, 12);
    expect(payback([-100, 10, 10])).toBeNull();
    expect(payback([-100, 60, 60], 0.1)!).toBeGreaterThan(payback([-100, 60, 60])!);
  });

  it('converts rates both ways', () => {
    expect(quarterlyToAnnual(annualToQuarterly(0.1))).toBeCloseTo(0.1, 12);
  });
});

/** Random but legal decisions: the sanitiser in stepCore clamps anything out of range. */
function randomDecisions(config: CoreConfig, s: CoreState, r: () => number): CoreDecisions {
  const d = structuredClone(defaultDecisions(config, s));
  const f = (lo: number, hi: number) => lo + (hi - lo) * r();
  for (const p of Object.values(d.commercial.products)) {
    p.price *= f(0.6, 1.5);
    p.marketing *= f(0, 3);
  }
  d.commercial.creditTermsDays = Math.round(f(30, 90));
  d.commercial.channelInvestment *= f(0, 3);
  for (const k of Object.keys(d.operations.production)) d.operations.production[k] = Math.round(d.operations.production[k] * f(0, 2));
  d.operations.capacityOrders = r() < 0.15 ? 1 : 0;
  d.operations.maintenance *= f(0, 2);
  d.operations.processImprovement *= f(0, 3);
  d.operations.overtimePolicy = f(0, 0.25);
  d.supply.safetyStockWeeks = f(0, 6);
  d.supply.contract = r() < 0.5 ? 'spot' : 'fixed';
  for (const k of Object.keys(d.people.hires) as (keyof typeof d.people.hires)[]) d.people.hires[k] = Math.round(f(-4, 6));
  d.people.wageIndex = f(0.85, 1.2);
  d.people.trainingPerHead *= f(0, 3);
  d.innovation.incremental *= f(0, 3);
  d.innovation.exploration *= f(0, 3);
  d.finance.termDebtChange = Math.round(f(-300_000, 600_000));
  d.finance.equityIssue = r() < 0.1 ? Math.round(f(0, 500_000)) : 0;
  d.finance.dividend = r() < 0.2 ? Math.round(f(0, 200_000)) : 0;
  d.finance.payablesDays = Math.round(f(20, 80));
  return d;
}

describe('accounting integrity under adversarial decisions', () => {
  it('statements reconcile and finance analytics agree with the engine in every period of 320 random runs', () => {
    let periods = 0;
    for (const e of CORE_SCENARIOS) {
      for (let run = 0; run < 80; run++) {
        const st = stream(1000 + run, 0, 'fuzz');
        const r = () => st.next();
        const difficulty = (['foundation', 'intermediate', 'advanced'] as const)[run % 3];
        let s = initCoreState(e.config, { scenarioId: e.meta.id, scenarioVersion: 1, seed: 500 + run, difficulty });
        while (s.status === 'active') {
          s = stepCore(e.config, s, randomDecisions(e.config, s, r));
          const rec = s.history[s.history.length - 1];
          periods++;
          for (const [k, v] of Object.entries(rec.statements.checks)) expect(Math.abs(v), `${e.meta.id} run ${run} ${rec.label} ${k}`).toBeLessThan(0.01);
          const bs = rec.statements.balance;
          expect(Math.abs(bs.totalAssets - bs.totalLiabilitiesAndEquity)).toBeLessThan(0.01);
          expect(Math.abs(rec.statements.cashFlow.closingCash - bs.cash)).toBeLessThan(0.01);
          expect(valueCreation(e.config, rec).economicProfit).toBeCloseTo(rec.kpis.economicProfit, 6);
          const fv = financeView(e.config, s.history);
          if (fv.variance) {
            const b = fv.variance.revenue;
            expect(b.priceEffect + b.volumeEffect + b.other).toBeCloseTo(b.current - b.previous, 6);
            for (const l of fv.variance.lines) expect(l.current - l.previous).toBeCloseTo(l.change, 9);
          }
        }
      }
    }
    expect(periods).toBeGreaterThan(320 * 4);
  }, 120_000);

  it('the capstone enterprise agrees with the finance layer too', () => {
    const c = CAPSTONE_SCENARIOS[0].config;
    let s = initCapstoneState(c, { scenarioId: 'x', scenarioVersion: 1, seed: 11, difficulty: 'advanced' });
    while (s.status === 'active') {
      const d = defaultCapstoneDecisions(c, s);
      if (s.period === 0) {
        d.board.posture = 'differentiation';
        d.board.propose = ['erp'];
      }
      s = stepCapstone(c, s, d);
      const rec = s.core.history[s.core.history.length - 1];
      expect(valueCreation(c.enterprise, rec).economicProfit).toBeCloseTo(rec.kpis.economicProfit, 6);
    }
    const fv = financeView(c.enterprise, s.core.history);
    expect(fv.covenant!.maxLeverage).toBe(c.enterprise.finance.maxDebtToEbitda);
    expect(fv.value.every((v) => v.hurdleAnnual === 4 * capitalChargeRate(c.enterprise))).toBe(true);
  });
});
