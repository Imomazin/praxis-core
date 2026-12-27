/**
 * Finance analytics derived from the reconciled ledger.
 *
 * Nothing here feeds back into the simulation: every figure is recomputed from
 * the period statements the engine already closed, so it cannot manufacture
 * performance. The tests assert that economic profit computed here equals the
 * engine's own KPI, and that every decomposition sums exactly to the change
 * it explains.
 *
 * Definitions (also on the method page):
 * - Capital employed = total assets − trade payables (closing). Same as the engine.
 * - NOPAT = EBIT × (1 − tax rate).
 * - ROIC (annualised) = 4 × NOPAT / capital employed.
 * - Capital charge = capital employed × the scenario's charge per quarter.
 * - Economic profit = NOPAT − capital charge.
 * - Free cash flow = operating cash flow − capital expenditure.
 * - Leverage = total debt / trailing EBITDA (up to four quarters, annualised),
 *   the definition the capstone board applies to the bank covenant.
 */
import type { CoreConfig, PeriodRecord } from '../core/types';

/** Only the public finance parameters are needed, so the redacted client config works too. */
export type FinanceConfig = Pick<CoreConfig, 'finance'>;
import { capitalChargeRate } from './rates';

export interface ValueCreation {
  period: number;
  label: string;
  nopat: number;
  capitalEmployed: number;
  capitalCharge: number;
  economicProfit: number;
  roicAnnual: number;
  hurdleAnnual: number;
  /** ROIC minus the hurdle, annual. Positive means value created. */
  spread: number;
  operatingCashFlow: number;
  capex: number;
  freeCashFlow: number;
}

export interface CovenantView {
  debt: number;
  trailingEbitdaAnnual: number;
  quartersInTrailing: number;
  leverage: number | null;
  maxLeverage: number;
  /** Additional debt the covenant would allow now; negative means in breach. */
  debtHeadroom: number | null;
  breached: boolean;
  cash: number;
  minimumCash: number;
  cashHeadroom: number;
  interestCover: number | null;
}

export interface VarianceLine {
  key: string;
  label: string;
  previous: number;
  current: number;
  change: number;
  /** True when a rise in this line is good for profit. */
  favourableWhenUp: boolean;
}

export interface RevenueBridge {
  previous: number;
  current: number;
  /** Σ (p₁ − p₀) × q₁ over products sold in either quarter. */
  priceEffect: number;
  /** Σ (q₁ − q₀) × p₀. */
  volumeEffect: number;
  /** Revenue change not explained by list price × units (e.g. subscriptions, credit terms). */
  other: number;
}

export interface FinanceView {
  value: ValueCreation[];
  cumulativeEconomicProfit: number;
  covenant: CovenantView | null;
  variance: { from: string; to: string; lines: VarianceLine[]; revenue: RevenueBridge } | null;
}

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

export function valueCreation(config: FinanceConfig, rec: PeriodRecord): ValueCreation {
  const rate = capitalChargeRate(config);
  const inc = rec.statements.income;
  const bs = rec.statements.balance;
  const cf = rec.statements.cashFlow;
  const capitalEmployed = Math.max(1, bs.totalAssets - bs.payables);
  const nopat = inc.ebit * (1 - config.finance.taxRate);
  const capitalCharge = capitalEmployed * rate;
  const roicAnnual = (4 * nopat) / capitalEmployed;
  const hurdleAnnual = 4 * rate;
  return {
    period: rec.period,
    label: rec.label,
    nopat,
    capitalEmployed,
    capitalCharge,
    economicProfit: nopat - capitalCharge,
    roicAnnual,
    hurdleAnnual,
    spread: roicAnnual - hurdleAnnual,
    operatingCashFlow: cf.operating,
    capex: cf.capex,
    freeCashFlow: cf.operating - cf.capex,
  };
}

export function covenantView(config: FinanceConfig, history: PeriodRecord[]): CovenantView | null {
  if (!history.length) return null;
  const last = history[history.length - 1];
  const bs = last.statements.balance;
  const trail = history.slice(-4);
  const trailingEbitdaAnnual = sum(trail.map((r) => r.statements.income.ebitda)) * (4 / trail.length);
  const debt = bs.termDebt + bs.revolver + bs.emergencyLoan;
  const maxLeverage = config.finance.maxDebtToEbitda;
  const leverage = trailingEbitdaAnnual > 0 ? debt / trailingEbitdaAnnual : debt > 0 ? null : 0;
  const debtHeadroom = trailingEbitdaAnnual > 0 ? maxLeverage * trailingEbitdaAnnual - debt : null;
  const inc = last.statements.income;
  return {
    debt,
    trailingEbitdaAnnual,
    quartersInTrailing: trail.length,
    leverage,
    maxLeverage,
    debtHeadroom,
    breached: leverage === null ? debt > 0 : leverage > maxLeverage,
    cash: bs.cash,
    minimumCash: config.finance.minimumCash,
    cashHeadroom: bs.cash - config.finance.minimumCash,
    interestCover: inc.interest > 0 ? inc.ebit / inc.interest : null,
  };
}

const LINES: { key: keyof PeriodRecord['statements']['income']; label: string; up: boolean }[] = [
  { key: 'revenue', label: 'Revenue', up: true },
  { key: 'costOfSales', label: 'Cost of sales', up: false },
  { key: 'grossProfit', label: 'Gross profit', up: true },
  { key: 'unabsorbedCapacity', label: 'Unabsorbed capacity', up: false },
  { key: 'marketing', label: 'Marketing', up: false },
  { key: 'salesAndDistribution', label: 'Sales and distribution', up: false },
  { key: 'researchAndDevelopment', label: 'Research and development', up: false },
  { key: 'peopleCosts', label: 'People costs', up: false },
  { key: 'operatingOverhead', label: 'Operating overhead', up: false },
  { key: 'generalAndAdmin', label: 'General and administration', up: false },
  { key: 'ebitda', label: 'EBITDA', up: true },
  { key: 'depreciation', label: 'Depreciation', up: false },
  { key: 'interest', label: 'Interest', up: false },
  { key: 'tax', label: 'Tax', up: false },
  { key: 'netIncome', label: 'Net income', up: true },
];

export function revenueBridge(prev: PeriodRecord, cur: PeriodRecord): RevenueBridge {
  const ids = new Set([...prev.products.map((p) => p.id), ...cur.products.map((p) => p.id)]);
  let priceEffect = 0;
  let volumeEffect = 0;
  for (const id of ids) {
    const a = prev.products.find((p) => p.id === id);
    const b = cur.products.find((p) => p.id === id);
    const p0 = a?.price ?? b?.price ?? 0;
    const q0 = a?.sold ?? 0;
    const p1 = b?.price ?? p0;
    const q1 = b?.sold ?? 0;
    priceEffect += (p1 - p0) * q1;
    volumeEffect += (q1 - q0) * p0;
  }
  const previous = prev.statements.income.revenue;
  const current = cur.statements.income.revenue;
  return { previous, current, priceEffect, volumeEffect, other: current - previous - priceEffect - volumeEffect };
}

export function varianceVsPrevious(history: PeriodRecord[]): FinanceView['variance'] {
  if (history.length < 2) return null;
  const prev = history[history.length - 2];
  const cur = history[history.length - 1];
  return {
    from: prev.label,
    to: cur.label,
    lines: LINES.map((l) => ({
      key: l.key,
      label: l.label,
      previous: prev.statements.income[l.key],
      current: cur.statements.income[l.key],
      change: cur.statements.income[l.key] - prev.statements.income[l.key],
      favourableWhenUp: l.up,
    })),
    revenue: revenueBridge(prev, cur),
  };
}

export function financeView(config: FinanceConfig, history: PeriodRecord[]): FinanceView {
  const value = history.map((r) => valueCreation(config, r));
  return {
    value,
    cumulativeEconomicProfit: sum(value.map((v) => v.economicProfit)),
    covenant: covenantView(config, history),
    variance: varianceVsPrevious(history),
  };
}
