import { describe, expect, it } from 'vitest';
import { initCoreState, stepCore, defaultDecisions } from '@/engine/core/model';
import { CORE_SCENARIOS } from '@/engine/core/scenarios';
import { stream } from '@/engine/kernel/rng';
import { budgetHistory, budgetVariance, maturityLadder } from '@/engine/finance/debt-budget';
import type { CoreConfig, CoreDecisions, CoreState } from '@/engine/core/types';

const halden = () => structuredClone(CORE_SCENARIOS.find((x) => x.meta.id === 'core-halden')!.config);
const start = (c: CoreConfig, seed = 7) => initCoreState(c, { scenarioId: 'core-halden', scenarioVersion: 2, seed, difficulty: 'intermediate' });
const outstanding = (s: CoreState) => (s.debt?.tranches ?? []).reduce((a, t) => a + t.principal, 0);
const step = (c: CoreConfig, s: CoreState, f?: (d: CoreDecisions) => void) => {
  const d = defaultDecisions(c, s);
  f?.(d);
  return stepCore(c, s, d);
};

describe('debt maturities and board budget (G-05)', () => {
  it('opens with the configured tranches, which equal the term debt on the balance sheet', () => {
    const c = halden();
    const s = start(c);
    expect(s.debt!.tranches.map((t) => [t.id, t.principal, t.maturesAt])).toEqual([['facility-a', 200000, 3], ['facility-b', 400000, 6]]);
    expect(outstanding(s)).toBeCloseTo(-s.balances.termDebt, 6);
    expect(() => start({ ...c, finance: { ...c.finance, openingTermDebt: 650000 } })).toThrow(/tranches total/);
  });

  it('repays a facility from cash in the quarter it matures, with a notice', () => {
    const c = halden();
    let s = start(c);
    s = step(c, s);
    s = step(c, s);
    const cashBefore = s.balances.cash;
    s = step(c, s);
    const rec = s.history.at(-1)!;
    expect(rec.debt!.matured).toEqual([{ id: 'facility-a', label: 'Facility A', amount: 200000 }]);
    expect(rec.notices.some((n) => n.title === 'Term debt matured')).toBe(true);
    expect(rec.statements.balance.termDebt).toBeCloseTo(400000, 6);
    expect(rec.statements.cashFlow.direct.some((x) => x.label === 'Term debt repaid at maturity' && Math.abs(x.amount + 200000) < 1e-6)).toBe(true);
    expect(cashBefore).toBeGreaterThan(0);
  });

  it('refinances by drawing new term debt, within the bank limit, as a new tranche with the configured term', () => {
    const c = halden();
    let s = start(c);
    s = step(c, s);
    s = step(c, s);
    s = step(c, s, (d) => void (d.finance.termDebtChange = 200000));
    const rec = s.history.at(-1)!;
    expect(rec.debt!.drawn).toMatchObject({ amount: 200000, maturesAt: 11 });
    expect(s.debt!.tranches.find((t) => t.id === 'T1')).toMatchObject({ principal: 200000, maturesAt: 11, drawnAt: 3 });
    // An excessive request is limited by the bank, and the tranche records only what was lent.
    s = step(c, s, (d) => void (d.finance.termDebtChange = 1e9));
    const drawn = s.history.at(-1)!.debt!.drawn!;
    expect(drawn.amount).toBeLessThan(1e9);
    expect(s.debt!.tranches.find((t) => t.id === drawn.id)!.principal).toBeCloseTo(drawn.amount, 6);
  });

  it('retires the earliest-maturing tranche first on voluntary repayment', () => {
    const c = halden();
    let s = start(c);
    s = step(c, s, (d) => void (d.finance.termDebtChange = -250000));
    const rec = s.history.at(-1)!;
    expect(rec.debt!.repaid).toEqual([{ id: 'facility-a', amount: 200000 }, { id: 'facility-b', amount: 50000 }]);
    expect(s.debt!.tranches).toEqual([expect.objectContaining({ id: 'facility-b', principal: 350000 })]);
  });

  it('turns a maturity wall the business cannot pay from cash into revolver borrowing', () => {
    const c = halden();
    c.finance.openingTermDebt = 2600000;
    c.finance.debtSchedule!.tranches = [{ id: 'wall', label: 'Wall', amount: 2600000, maturesAt: 1 }];
    const s = step(c, start(c));
    const rec = s.history.at(-1)!;
    expect(rec.debt!.matured[0].amount).toBe(2600000);
    expect(rec.statements.balance.termDebt).toBeCloseTo(0, 6);
    expect(rec.statements.balance.revolver + rec.statements.balance.emergencyLoan).toBeGreaterThan(0);
  });

  it('keeps tranches equal to the term debt balance and the ledger balanced under random decisions', () => {
    for (let run = 0; run < 60; run++) {
      const c = halden();
      let s = start(c, run + 1);
      const rng = stream(run + 1, 0, 'fuzz-debt');
      while (s.status === 'active') {
        s = step(c, s, (d) => {
          d.finance.termDebtChange = Math.round((rng.next() - 0.45) * 800000);
          d.finance.dividend = rng.next() < 0.2 ? Math.round(rng.next() * 200000) : 0;
        });
        const r = s.history.at(-1)!;
        expect(outstanding(s)).toBeCloseTo(r.statements.balance.termDebt, 4);
        for (const v of Object.values(r.statements.checks)) expect(Math.abs(v)).toBeLessThan(1e-4);
        expect(r.debt!.closing.every((t) => t.principal > 0 && t.maturesAt > r.period)).toBe(true);
      }
    }
  });

  it('records a budget only when one is set; the budget never changes the results; the variance reconciles exactly', () => {
    const c = halden();
    const plain = step(c, start(c));
    expect('budget' in plain.history[0].decisions.finance).toBe(false);
    expect(budgetVariance(plain.history[0])).toBeNull();
    const budgeted = step(c, start(c), (d) => void (d.finance.budget = { revenue: 4000000, ebitda: 600000, closingCash: 1200000 }));
    const r = budgeted.history[0];
    expect(r.statements).toEqual(plain.history[0].statements);
    const v = budgetVariance(r)!;
    expect(v.revenue.variance).toBeCloseTo(r.statements.income.revenue - 4000000, 6);
    expect(v.operatingCosts.budget).toBe(3400000);
    expect(v.operatingCosts.favourable).toBe(v.operatingCosts.actual <= 3400000);
    expect(Math.abs(v.reconciliationDifference)).toBeLessThan(1e-6);
    expect(v.closingCash.actual).toBe(r.statements.balance.cash);
    // Junk in the budget is sanitised, not stored.
    const junk = step(c, start(c), (d) => void (d.finance.budget = { revenue: -5, ebitda: Number.NaN, closingCash: 1e15 } as never));
    expect(junk.history[0].decisions.finance.budget).toEqual({ revenue: 0, ebitda: 0, closingCash: 1e12 });
    expect(budgetHistory([plain.history[0], r])).toHaveLength(1);
  });

  it('builds the maturity ladder, marking maturities after the last quarter', () => {
    const ladder = maturityLadder(
      [
        { id: 'a', label: 'A', principal: 100, maturesAt: 6, drawnAt: 0 },
        { id: 'b', label: 'B', principal: 50, maturesAt: 3, drawnAt: 0 },
        { id: 'c', label: 'C', principal: 25, maturesAt: 6, drawnAt: 2 },
        { id: 'd', label: 'D', principal: 10, maturesAt: 11, drawnAt: 3 },
      ],
      8,
    );
    expect(ladder.map((x) => [x.period, x.amount, x.beyondHorizon])).toEqual([[3, 50, false], [6, 125, false], [11, 10, true]]);
  });
});
