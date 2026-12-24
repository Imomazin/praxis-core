/**
 * Individual board examination built from a participant's own results.
 *
 * - Every objective question shows an exhibit of figures from the run's own
 *   reconciled statements, and its answer key is computed from exactly those
 *   figures, so the key cannot disagree with what the student sees.
 * - Question choice, quarters and option order come from a seed that includes
 *   the participant, so members of one team get different papers on the same
 *   results.
 * - Keys are produced here and kept on the server until marks are released.
 * - Written "board defence" questions have no key: markers judge them through
 *   the moderation workflow. The objective score is a suggestion, not a mark.
 *
 * Pure and deterministic. Supports CORE and the capstone enterprise (both
 * produce CORE period records).
 */
import type { CoreConfig, PeriodRecord } from '../core/types';
import { stream } from '../kernel/rng';
import { capitalChargeRate } from '../finance/rates';
import { covenantView, valueCreation, varianceVsPrevious } from '../finance/analytics';

export const EXAM_VERSION = 'board-exam-1';

export type ExamUnit = 'currency' | 'percent' | 'ratio';
export interface Exhibit {
  caption: string;
  rows: [string, string][];
}
export type ExamQuestion =
  | { id: string; kind: 'numeric'; topic: string; prompt: string; exhibit: Exhibit; unit: ExamUnit; hint: string }
  | { id: string; kind: 'choice'; topic: string; prompt: string; exhibit: Exhibit; options: { id: string; label: string }[] }
  | { id: string; kind: 'written'; topic: string; prompt: string; guidance: string; maxWords: number };

export type ExamKeyEntry =
  | { kind: 'numeric'; answer: number; tolerance: number; explanation: string }
  | { kind: 'choice'; answer: string; explanation: string }
  | { kind: 'written'; markerGuidance: string };

export interface ExamPaper {
  version: string;
  questions: ExamQuestion[];
  keys: Record<string, ExamKeyEntry>;
}

export type ExamAnswers = Record<string, string | number>;

export interface ExamResult {
  objective: number;
  correct: number;
  /** Percentage of objective questions answered within tolerance, one decimal place. */
  score: number | null;
  perQuestion: Record<string, { correct: boolean | null }>;
}

type Ent = Pick<CoreConfig, 'finance' | 'currencySymbol' | 'archetype'>;

const r1 = (x: number) => (Math.round(x * 10) / 10).toFixed(1);

export function buildBoardExam(ent: Ent, history: PeriodRecord[], seedKey: string): ExamPaper {
  if (!history.length) throw new Error('The examination needs at least one completed quarter.');
  const rng = stream(seedKey, 0, 'board-exam');
  const cur = ent.currencySymbol;
  const m = (v: number) => `${v < 0 ? '−' : ''}${cur}${Math.round(Math.abs(v)).toLocaleString('en-GB')}`;
  const pickQuarter = (from = 0) => history[from + Math.floor(rng.next() * (history.length - from))];
  const shuffle = <T,>(xs: T[]) => {
    const a = [...xs];
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(rng.next() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  };
  const rate = capitalChargeRate(ent);
  const tax = ent.finance.taxRate;
  const keys: Record<string, ExamKeyEntry> = {};

  type Builder = () => ExamQuestion | null;
  const builders: Builder[] = [
    () => {
      const r = pickQuarter();
      const inc = r.statements.income;
      if (inc.revenue <= 0) return null;
      const answer = ((inc.revenue - inc.costOfSales) / inc.revenue) * 100;
      keys['gross-margin'] = { kind: 'numeric', answer, tolerance: 0.5, explanation: `Gross margin = (revenue − cost of sales) ÷ revenue = (${m(inc.revenue)} − ${m(inc.costOfSales)}) ÷ ${m(inc.revenue)} = ${r1(answer)}%.` };
      return { id: 'gross-margin', kind: 'numeric', topic: 'Financial literacy', unit: 'percent', hint: 'Percent, one decimal place (e.g. 42.5).', prompt: `What was your gross margin in ${r.label}?`, exhibit: { caption: `Your income statement, ${r.label}`, rows: [['Revenue', m(inc.revenue)], ['Cost of sales', m(inc.costOfSales)]] } };
    },
    () => {
      const r = pickQuarter();
      const v = valueCreation(ent, r);
      const ebit = r.statements.income.ebit;
      keys['economic-profit'] = { kind: 'numeric', answer: v.economicProfit, tolerance: Math.max(500, Math.abs(v.economicProfit) * 0.01), explanation: `NOPAT = EBIT × (1 − tax) = ${m(ebit)} × ${1 - tax} = ${m(v.nopat)}. Capital charge = ${m(v.capitalEmployed)} × ${(rate * 100).toFixed(1)}% = ${m(v.capitalCharge)}. Economic profit = ${m(v.economicProfit)}.` };
      return { id: 'economic-profit', kind: 'numeric', topic: 'Corporate finance', unit: 'currency', hint: `${cur}, whole number; use a minus sign for a loss.`, prompt: `Using the board's required return, what was your economic profit in ${r.label}?`, exhibit: { caption: `Your figures, ${r.label}`, rows: [['EBIT', m(ebit)], ['Tax rate', `${(tax * 100).toFixed(0)}%`], ['Capital employed (total assets − payables)', m(v.capitalEmployed)], ['Required return per quarter', `${(rate * 100).toFixed(1)}%`]] } };
    },
    () => {
      const r = pickQuarter();
      const v = valueCreation(ent, r);
      const answer = v.roicAnnual * 100;
      keys['roic'] = { kind: 'numeric', answer, tolerance: 0.5, explanation: `Annualised ROIC = 4 × NOPAT ÷ capital employed = 4 × ${m(v.nopat)} ÷ ${m(v.capitalEmployed)} = ${r1(answer)}%. NOPAT = EBIT × (1 − tax).` };
      return { id: 'roic', kind: 'numeric', topic: 'Corporate finance', unit: 'percent', hint: 'Percent a year, one decimal place; negative if NOPAT is negative.', prompt: `What was your annualised return on capital employed in ${r.label}?`, exhibit: { caption: `Your figures, ${r.label}`, rows: [['EBIT', m(r.statements.income.ebit)], ['Tax rate', `${(tax * 100).toFixed(0)}%`], ['Capital employed', m(v.capitalEmployed)]] } };
    },
    () => {
      const r = pickQuarter();
      const cf = r.statements.cashFlow;
      const answer = cf.operating - cf.capex;
      keys['free-cash-flow'] = { kind: 'numeric', answer, tolerance: 1, explanation: `Free cash flow = operating cash flow − capital expenditure = ${m(cf.operating)} − ${m(cf.capex)} = ${m(answer)}.` };
      return { id: 'free-cash-flow', kind: 'numeric', topic: 'Financial literacy', unit: 'currency', hint: `${cur}, whole number.`, prompt: `What was your free cash flow in ${r.label}?`, exhibit: { caption: `Your cash flow statement, ${r.label}`, rows: [['Operating cash flow', m(cf.operating)], ['Capital expenditure', m(cf.capex)], ['Debt drawn', m(cf.debtDrawn)], ['Dividends', m(cf.dividends)]] } };
    },
    () => {
      const r = pickQuarter();
      const bs = r.statements.balance;
      if (bs.currentLiabilities <= 0) return null;
      const answer = bs.currentAssets / bs.currentLiabilities;
      keys['current-ratio'] = { kind: 'numeric', answer, tolerance: 0.02, explanation: `Current ratio = current assets ÷ current liabilities = ${m(bs.currentAssets)} ÷ ${m(bs.currentLiabilities)} = ${answer.toFixed(2)}.` };
      return { id: 'current-ratio', kind: 'numeric', topic: 'Working capital', unit: 'ratio', hint: 'A ratio, two decimal places (e.g. 1.85).', prompt: `What was your current ratio at the end of ${r.label}?`, exhibit: { caption: `Your balance sheet, end of ${r.label}`, rows: [['Current assets', m(bs.currentAssets)], ['Current liabilities', m(bs.currentLiabilities)], ['Term debt', m(bs.termDebt)]] } };
    },
    () => {
      // Only quarters where the price actually changed: a zero price effect would be a trivial question.
      const pairs: { a: PeriodRecord; b: PeriodRecord; id: string }[] = [];
      for (let i = 1; i < history.length; i++)
        for (const p of history[i].products) {
          const before = history[i - 1].products.find((x) => x.id === p.id);
          if (before && p.sold > 0 && before.sold > 0 && Math.abs(p.price - before.price) >= 0.5) pairs.push({ a: history[i - 1], b: history[i], id: p.id });
        }
      if (!pairs.length) return null;
      const pick = pairs[Math.floor(rng.next() * pairs.length)];
      const { a, b } = pick;
      const prod = b.products.find((x) => x.id === pick.id)!;
      const p0 = a.products.find((x) => x.id === prod.id)!;
      const answer = (prod.price - p0.price) * prod.sold;
      keys['price-effect'] = { kind: 'numeric', answer, tolerance: Math.max(1, Math.abs(answer) * 0.005), explanation: `Price effect = (new price − old price) × this quarter's units = (${m(prod.price)} − ${m(p0.price)}) × ${Math.round(prod.sold).toLocaleString('en-GB')} = ${m(answer)}. The volume effect uses last quarter's price.` };
      return { id: 'price-effect', kind: 'numeric', topic: 'Marketing and pricing', unit: 'currency', hint: `${cur}, whole number; negative if the price fell.`, prompt: `For ${prod.name}, what was the price effect on revenue between ${a.label} and ${b.label}?`, exhibit: { caption: `${prod.name}: your prices and units`, rows: [[`Price, ${a.label}`, m(p0.price)], [`Units sold, ${a.label}`, Math.round(p0.sold).toLocaleString('en-GB')], [`Price, ${b.label}`, m(prod.price)], [`Units sold, ${b.label}`, Math.round(prod.sold).toLocaleString('en-GB')]] } };
    },
    () => {
      if (ent.archetype !== 'make_to_stock') return null;
      const r = pickQuarter();
      if (r.kpis.demand <= 0) return null;
      const answer = (r.kpis.unitsSold / r.kpis.demand) * 100;
      keys['fill-rate'] = { kind: 'numeric', answer, tolerance: 0.5, explanation: `Share of demand served = units sold ÷ units demanded = ${Math.round(r.kpis.unitsSold).toLocaleString('en-GB')} ÷ ${Math.round(r.kpis.demand).toLocaleString('en-GB')} = ${r1(answer)}%. Unserved demand is lost sales and, over time, lost reputation.` };
      return { id: 'fill-rate', kind: 'numeric', topic: 'Operations', unit: 'percent', hint: 'Percent, one decimal place.', prompt: `What share of the demand for your products did you serve in ${r.label}?`, exhibit: { caption: `Your operations, ${r.label}`, rows: [['Units demanded', Math.round(r.kpis.demand).toLocaleString('en-GB')], ['Units sold', Math.round(r.kpis.unitsSold).toLocaleString('en-GB')], ['Capacity utilisation', `${(r.kpis.utilisation * 100).toFixed(0)}%`]] } };
    },
    () => {
      const c = covenantView(ent, history)!;
      const last = history[history.length - 1];
      const answer = c.breached ? 'breach' : 'within';
      keys['covenant'] = { kind: 'choice', answer, explanation: c.leverage === null ? `Trailing EBITDA was not positive while ${m(c.debt)} of debt was outstanding, so the leverage test fails.` : `Leverage = debt ÷ trailing EBITDA = ${m(c.debt)} ÷ ${m(c.trailingEbitdaAnnual)} = ${c.leverage.toFixed(2)}×, against a limit of ${c.maxLeverage.toFixed(1)}×.` };
      return { id: 'covenant', kind: 'choice', topic: 'Financing and risk', prompt: `At the end of ${last.label}, was the business within its bank covenant (debt no more than ${c.maxLeverage.toFixed(1)}× trailing EBITDA)?`, exhibit: { caption: `Your position, end of ${last.label}`, rows: [['Total debt', m(c.debt)], [`Trailing EBITDA, annualised (${c.quartersInTrailing} quarter${c.quartersInTrailing === 1 ? '' : 's'})`, m(c.trailingEbitdaAnnual)], ['Covenant limit', `${c.maxLeverage.toFixed(1)}×`]] }, options: shuffle([{ id: 'within', label: 'Within the covenant' }, { id: 'breach', label: 'In breach of the covenant' }]) };
    },
    () => {
      if (history.length < 3) return null;
      const vs = history.map((r) => valueCreation(ent, r));
      const best = vs.reduce((a, b) => (b.economicProfit > a.economicProfit ? b : a));
      const others = shuffle(vs.filter((v) => v.period !== best.period)).slice(0, 3);
      const shown = [...others, best].sort((a, b) => a.period - b.period);
      keys['best-quarter'] = { kind: 'choice', answer: `q${best.period}`, explanation: `Economic profit = NOPAT − capital charge. ${shown.map((v) => `${v.label}: ${m(v.economicProfit)}`).join('; ')}.` };
      return { id: 'best-quarter', kind: 'choice', topic: 'Value creation', prompt: 'In which of these quarters did the business create the most economic profit?', exhibit: { caption: 'Your NOPAT and capital charge', rows: shown.flatMap((v) => [[`${v.label}: NOPAT`, m(v.nopat)], [`${v.label}: capital charge`, m(v.capitalCharge)]] as [string, string][]) }, options: shuffle(shown.map((v) => ({ id: `q${v.period}`, label: v.label }))) };
    },
    () => {
      if (history.length < 2) return null;
      const i = 1 + Math.floor(rng.next() * (history.length - 1));
      const variance = varianceVsPrevious(history.slice(0, i + 1))!;
      const lines = variance.lines.filter((l) => !['grossProfit', 'ebitda', 'netIncome'].includes(l.key));
      const effect = (l: (typeof lines)[number]) => (l.favourableWhenUp ? l.change : -l.change);
      const worst = lines.reduce((a, b) => (effect(b) < effect(a) ? b : a));
      if (effect(worst) >= 0) return null;
      const options = shuffle([worst, ...shuffle(lines.filter((l) => l.key !== worst.key)).slice(0, 3)]);
      keys['adverse-line'] = { kind: 'choice', answer: worst.key, explanation: `${worst.label} moved from ${m(worst.previous)} to ${m(worst.current)}, reducing profit by ${m(-effect(worst))}, the largest adverse movement of any line.` };
      return { id: 'adverse-line', kind: 'choice', topic: 'Variance analysis', prompt: `Which line reduced profit the most between ${variance.from} and ${variance.to}?`, exhibit: { caption: `Your income statement lines, ${variance.from} → ${variance.to}`, rows: options.map((l) => [l.label, `${m(l.previous)} → ${m(l.current)}`] as [string, string]) }, options: options.map((l) => ({ id: l.key, label: l.label })) };
    },
  ];

  const objective: ExamQuestion[] = [];
  for (const b of shuffle(builders)) {
    if (objective.length >= 6) break;
    const q = b();
    if (q) objective.push(q);
  }
  for (const id of Object.keys(keys)) if (!objective.some((q) => q.id === id)) delete keys[id];

  const fv = history.map((r) => valueCreation(ent, r));
  const cumEP = fv.reduce((a, v) => a + v.economicProfit, 0);
  const last = history[history.length - 1];
  const lastV = fv[fv.length - 1];
  const written: ExamQuestion[] = [
    {
      id: 'board-defence',
      kind: 'written',
      topic: 'Strategic judgement',
      maxWords: 400,
      prompt: `The board notes cumulative economic profit of ${m(cumEP)} and an annualised return on capital of ${r1(lastV.roicAnnual * 100)}% in ${last.label}, against a required ${r1(lastV.hurdleAnnual * 100)}%. Defend your strategy: which two decisions most drove this result, what in your accounts shows it, and what would you change?`,
      guidance: 'Name the decisions and quarters, cite figures from your own statements, and separate what you controlled from what the market did.',
    },
    {
      id: 'assumption',
      kind: 'written',
      topic: 'Critical analysis',
      maxWords: 300,
      prompt: 'Identify one assumption behind your decisions that the results contradicted. What evidence shows it was wrong, when could you first have seen that evidence, and how should you have responded?',
      guidance: 'Refer to a specific quarter and figure. An assumption that proved right but was untested also counts.',
    },
    {
      id: 'stakeholders',
      kind: 'written',
      topic: 'Ethics and stakeholders',
      maxWords: 300,
      prompt: `In ${last.label} employee engagement was ${Math.round(last.kpis.engagement * 100)}%, staff turnover ${r1(last.kpis.turnoverRate * 100)}% and customer satisfaction ${Math.round(last.kpis.satisfaction * 100)}%. Explain one trade-off you made between financial results and employees, customers or suppliers, and whether you would make it again.`,
      guidance: 'Weigh the consequences for each stakeholder, not only for profit.',
    },
  ];
  const chosenWritten = [written[0], shuffle(written.slice(1))[0]];
  for (const w of chosenWritten) keys[w.id] = { kind: 'written', markerGuidance: w.kind === 'written' ? w.guidance : '' };

  return { version: EXAM_VERSION, questions: [...objective, ...chosenWritten], keys };
}

export function parseNumeric(v: string | number | undefined): number | null {
  if (v === undefined || v === '') return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const cleaned = v.replace(/[£$€,\s%×x]/gi, '').replace(/^−/, '-').replace(/^\((.*)\)$/, '-$1');
  if (!/^-?\d*\.?\d+$/.test(cleaned)) return null;
  return Number(cleaned);
}

export function scoreExam(paper: ExamPaper, answers: ExamAnswers): ExamResult {
  const perQuestion: ExamResult['perQuestion'] = {};
  let objective = 0;
  let correct = 0;
  for (const q of paper.questions) {
    const k = paper.keys[q.id];
    if (!k || k.kind === 'written') {
      perQuestion[q.id] = { correct: null };
      continue;
    }
    objective++;
    let ok = false;
    if (k.kind === 'numeric') {
      const x = parseNumeric(answers[q.id]);
      ok = x !== null && Math.abs(x - k.answer) <= k.tolerance + 1e-9;
    } else ok = answers[q.id] === k.answer;
    if (ok) correct++;
    perQuestion[q.id] = { correct: ok };
  }
  return { objective, correct, score: objective ? Math.round((correct / objective) * 1000) / 10 : null, perQuestion };
}
