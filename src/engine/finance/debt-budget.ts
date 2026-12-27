/**
 * Debt maturities and board budgets (G-05), read from closed periods.
 *
 * Nothing here feeds back into the simulation. The budget variance is exact:
 * the budget implies operating costs (revenue − EBITDA), and the EBITDA
 * variance equals the revenue variance minus the cost variance by
 * construction, which the tests assert on every quarter.
 */
import type { DebtTranche, PeriodRecord, QuarterBudget } from '../core/types';

export interface BudgetLine {
  budget: number;
  actual: number;
  /** actual − budget */
  variance: number;
  /** True when the variance helps profit or cash (costs: lower than budget). */
  favourable: boolean;
}
export interface BudgetVariance {
  period: number;
  label: string;
  revenue: BudgetLine;
  operatingCosts: BudgetLine;
  ebitda: BudgetLine;
  closingCash: BudgetLine;
  /** EBITDA variance − (revenue variance − cost variance); zero by construction. */
  reconciliationDifference: number;
}

const line = (budget: number, actual: number, costLike = false): BudgetLine => {
  const variance = actual - budget;
  return { budget, actual, variance, favourable: costLike ? variance <= 0 : variance >= 0 };
};

export function budgetVariance(rec: PeriodRecord): BudgetVariance | null {
  const b: QuarterBudget | undefined = rec.decisions.finance.budget;
  if (!b) return null;
  const inc = rec.statements.income;
  const revenue = line(b.revenue, inc.revenue);
  const operatingCosts = line(b.revenue - b.ebitda, inc.revenue - inc.ebitda, true);
  const ebitda = line(b.ebitda, inc.ebitda);
  return {
    period: rec.period,
    label: rec.label,
    revenue,
    operatingCosts,
    ebitda,
    closingCash: line(b.closingCash, rec.statements.balance.cash),
    reconciliationDifference: ebitda.variance - (revenue.variance - operatingCosts.variance),
  };
}

export const budgetHistory = (history: PeriodRecord[]) => history.map(budgetVariance).filter((x): x is BudgetVariance => x !== null);

export interface MaturityBucket {
  period: number;
  amount: number;
  tranches: { id: string; label: string; amount: number }[];
  /** True when the maturity falls after the simulation's last quarter. */
  beyondHorizon: boolean;
}

/** Outstanding term debt by maturity quarter, earliest first. */
export function maturityLadder(tranches: DebtTranche[], totalPeriods: number): MaturityBucket[] {
  const by = new Map<number, MaturityBucket>();
  for (const t of tranches) {
    const b = by.get(t.maturesAt) ?? { period: t.maturesAt, amount: 0, tranches: [], beyondHorizon: t.maturesAt > totalPeriods };
    b.amount += t.principal;
    b.tranches.push({ id: t.id, label: t.label, amount: t.principal });
    by.set(t.maturesAt, b);
  }
  return [...by.values()].sort((a, b) => a.period - b.period);
}
