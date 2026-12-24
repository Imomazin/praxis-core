/**
 * A minimal double-entry ledger.
 *
 * Financial statements in PRAXIS are *derived* from balanced journal entries
 * rather than assembled from independent formulas. This guarantees that the
 * balance sheet balances, that retained earnings roll forward, and that the
 * cash flow statement reconciles to the change in cash. Each guarantee is also
 * asserted in the test-suite (tests/engine/accounting.test.ts).
 *
 * Sign convention: debits positive, credits negative. Asset and expense
 * accounts carry debit (positive) balances; liability, equity and revenue
 * accounts carry credit (negative) balances.
 */

export type AccountType = 'asset' | 'contra_asset' | 'liability' | 'equity' | 'revenue' | 'expense';

export type CashFlowClass = 'operating' | 'investing' | 'financing';

export interface AccountDef {
  code: string;
  name: string;
  type: AccountType;
}

export const ACCOUNTS = {
  cash: { code: 'cash', name: 'Cash', type: 'asset' },
  receivables: { code: 'receivables', name: 'Trade receivables', type: 'asset' },
  inventoryMaterials: { code: 'inventoryMaterials', name: 'Inventory: materials', type: 'asset' },
  inventoryFinished: { code: 'inventoryFinished', name: 'Inventory: finished goods', type: 'asset' },
  ppeGross: { code: 'ppeGross', name: 'Property, plant & equipment (cost)', type: 'asset' },
  accumDepreciation: { code: 'accumDepreciation', name: 'Accumulated depreciation', type: 'contra_asset' },
  payables: { code: 'payables', name: 'Trade payables', type: 'liability' },
  revolver: { code: 'revolver', name: 'Revolving credit facility', type: 'liability' },
  termDebt: { code: 'termDebt', name: 'Term loan', type: 'liability' },
  emergencyLoan: { code: 'emergencyLoan', name: 'Emergency bridge loan', type: 'liability' },
  shareCapital: { code: 'shareCapital', name: 'Share capital', type: 'equity' },
  retainedEarnings: { code: 'retainedEarnings', name: 'Retained earnings', type: 'equity' },
  revenue: { code: 'revenue', name: 'Revenue', type: 'revenue' },
  cogs: { code: 'cogs', name: 'Cost of sales', type: 'expense' },
  unabsorbedLabour: { code: 'unabsorbedLabour', name: 'Unabsorbed capacity cost', type: 'expense' },
  marketing: { code: 'marketing', name: 'Marketing & brand', type: 'expense' },
  salesCost: { code: 'salesCost', name: 'Sales & distribution', type: 'expense' },
  rnd: { code: 'rnd', name: 'Research & development', type: 'expense' },
  people: { code: 'people', name: 'Training, recruitment & severance', type: 'expense' },
  operatingOverhead: { code: 'operatingOverhead', name: 'Maintenance, quality & overheads', type: 'expense' },
  admin: { code: 'admin', name: 'General & administrative', type: 'expense' },
  depreciation: { code: 'depreciation', name: 'Depreciation', type: 'expense' },
  interest: { code: 'interest', name: 'Interest expense', type: 'expense' },
  tax: { code: 'tax', name: 'Corporation tax', type: 'expense' },
} as const satisfies Record<string, AccountDef>;

export type AccountCode = keyof typeof ACCOUNTS;

export interface JournalLine {
  account: AccountCode;
  amount: number; // + debit, - credit
}

export interface JournalEntry {
  memo: string;
  lines: JournalLine[];
  /** Classification of the cash movement (if the entry touches cash). */
  cashClass?: CashFlowClass;
  cashLabel?: string;
}

export type Balances = Record<AccountCode, number>;

export function emptyBalances(): Balances {
  const b = {} as Balances;
  for (const k of Object.keys(ACCOUNTS) as AccountCode[]) b[k] = 0;
  return b;
}

const EPS = 1e-6;

export class Ledger {
  readonly entries: JournalEntry[] = [];
  readonly balances: Balances;
  readonly opening: Balances;

  constructor(opening: Balances) {
    this.opening = { ...opening };
    this.balances = { ...opening };
  }

  post(entry: JournalEntry): void {
    const total = entry.lines.reduce((a, l) => a + l.amount, 0);
    if (Math.abs(total) > EPS * Math.max(1, ...entry.lines.map((l) => Math.abs(l.amount)))) {
      throw new Error(`Unbalanced journal entry "${entry.memo}": ${total}`);
    }
    for (const l of entry.lines) {
      if (!Number.isFinite(l.amount)) throw new Error(`Non-finite amount in "${entry.memo}" (${l.account})`);
    }
    const lines = entry.lines.filter((l) => Math.abs(l.amount) > EPS);
    if (!lines.length) return;
    for (const l of lines) this.balances[l.account] += l.amount;
    this.entries.push({ ...entry, lines });
  }

  /** Convenience: debit one account, credit another. */
  move(memo: string, debit: AccountCode, credit: AccountCode, amount: number, cashClass?: CashFlowClass, cashLabel?: string) {
    if (Math.abs(amount) < EPS) return;
    this.post({
      memo,
      lines: [
        { account: debit, amount },
        { account: credit, amount: -amount },
      ],
      cashClass,
      cashLabel,
    });
  }

  /** Activity on an account during the period (debit positive). */
  activity(account: AccountCode): number {
    return this.balances[account] - this.opening[account];
  }
}

export interface IncomeStatement {
  revenue: number;
  costOfSales: number;
  grossProfit: number;
  unabsorbedCapacity: number;
  marketing: number;
  salesAndDistribution: number;
  researchAndDevelopment: number;
  peopleCosts: number;
  operatingOverhead: number;
  generalAndAdmin: number;
  ebitda: number;
  depreciation: number;
  ebit: number;
  interest: number;
  profitBeforeTax: number;
  tax: number;
  netIncome: number;
}

export interface BalanceSheet {
  cash: number;
  receivables: number;
  inventoryMaterials: number;
  inventoryFinished: number;
  currentAssets: number;
  ppeNet: number;
  totalAssets: number;
  payables: number;
  revolver: number;
  currentLiabilities: number;
  termDebt: number;
  emergencyLoan: number;
  totalLiabilities: number;
  shareCapital: number;
  retainedEarnings: number;
  totalEquity: number;
  totalLiabilitiesAndEquity: number;
}

export interface CashFlowStatement {
  /** Indirect method. */
  netIncome: number;
  depreciation: number;
  changeReceivables: number;
  changeInventory: number;
  changePayables: number;
  operating: number;
  capex: number;
  investing: number;
  debtDrawn: number;
  debtRepaid: number;
  equityIssued: number;
  dividends: number;
  financing: number;
  netChange: number;
  openingCash: number;
  closingCash: number;
  /** Direct method lines (from cash postings), for teaching and reconciliation. */
  direct: { label: string; class: CashFlowClass; amount: number }[];
}

export interface Statements {
  income: IncomeStatement;
  balance: BalanceSheet;
  cashFlow: CashFlowStatement;
  checks: {
    balanceSheetDifference: number;
    cashFlowDifference: number;
    directIndirectDifference: number;
    retainedEarningsDifference: number;
  };
}

/** Expense/revenue accounts read as positive amounts. */
const pl = (b: Balances, o: Balances, a: AccountCode) => b[a] - o[a];

/**
 * Close the period: compute statements, transfer P&L to retained earnings, and
 * return closing balances with temporary accounts reset to zero.
 */
export function closePeriod(ledger: Ledger, dividends: number): { statements: Statements; closing: Balances } {
  const b = ledger.balances;
  const o = ledger.opening;

  const revenue = -pl(b, o, 'revenue');
  const costOfSales = pl(b, o, 'cogs');
  const unabsorbedCapacity = pl(b, o, 'unabsorbedLabour');
  const marketing = pl(b, o, 'marketing');
  const salesAndDistribution = pl(b, o, 'salesCost');
  const researchAndDevelopment = pl(b, o, 'rnd');
  const peopleCosts = pl(b, o, 'people');
  const operatingOverhead = pl(b, o, 'operatingOverhead');
  const generalAndAdmin = pl(b, o, 'admin');
  const depreciation = pl(b, o, 'depreciation');
  const interest = pl(b, o, 'interest');
  const tax = pl(b, o, 'tax');
  const grossProfit = revenue - costOfSales;
  const ebitda =
    grossProfit - unabsorbedCapacity - marketing - salesAndDistribution - researchAndDevelopment - peopleCosts - operatingOverhead - generalAndAdmin;
  const ebit = ebitda - depreciation;
  const profitBeforeTax = ebit - interest;
  const netIncome = profitBeforeTax - tax;

  // Closing entry: zero temporary accounts into retained earnings.
  const temp: AccountCode[] = [
    'revenue',
    'cogs',
    'unabsorbedLabour',
    'marketing',
    'salesCost',
    'rnd',
    'people',
    'operatingOverhead',
    'admin',
    'depreciation',
    'interest',
    'tax',
  ];
  const closingLines: JournalLine[] = temp.map((a) => ({ account: a, amount: -b[a] }));
  closingLines.push({ account: 'retainedEarnings', amount: temp.reduce((acc, a) => acc + b[a], 0) });
  ledger.post({ memo: 'Period close: transfer profit to retained earnings', lines: closingLines });

  const closing = { ...ledger.balances };
  const inv = closing.inventoryMaterials + closing.inventoryFinished;
  const openInv = o.inventoryMaterials + o.inventoryFinished;
  const balance: BalanceSheet = {
    cash: closing.cash,
    receivables: closing.receivables,
    inventoryMaterials: closing.inventoryMaterials,
    inventoryFinished: closing.inventoryFinished,
    currentAssets: closing.cash + closing.receivables + inv,
    ppeNet: closing.ppeGross + closing.accumDepreciation,
    totalAssets: closing.cash + closing.receivables + inv + closing.ppeGross + closing.accumDepreciation,
    payables: -closing.payables,
    revolver: -closing.revolver,
    currentLiabilities: -closing.payables - closing.revolver,
    termDebt: -closing.termDebt,
    emergencyLoan: -closing.emergencyLoan,
    totalLiabilities: -(closing.payables + closing.revolver + closing.termDebt + closing.emergencyLoan),
    shareCapital: -closing.shareCapital,
    retainedEarnings: -closing.retainedEarnings,
    totalEquity: -(closing.shareCapital + closing.retainedEarnings),
    totalLiabilitiesAndEquity: 0,
  };
  balance.totalLiabilitiesAndEquity = balance.totalLiabilities + balance.totalEquity;

  // Cash flow (indirect)
  const changeReceivables = -(closing.receivables - o.receivables);
  const changeInventory = -(inv - openInv);
  const changePayables = -(closing.payables - o.payables);
  const operating = netIncome + depreciation + changeReceivables + changeInventory + changePayables;

  const direct: CashFlowStatement['direct'] = [];
  const byLabel = new Map<string, { class: CashFlowClass; amount: number }>();
  for (const e of ledger.entries) {
    const cashLine = e.lines.find((l) => l.account === 'cash');
    if (!cashLine) continue;
    const cls = e.cashClass ?? 'operating';
    const label = e.cashLabel ?? e.memo;
    const prev = byLabel.get(label);
    byLabel.set(label, { class: cls, amount: (prev?.amount ?? 0) + cashLine.amount });
  }
  for (const [label, v] of byLabel) direct.push({ label, class: v.class, amount: v.amount });

  const sumClass = (c: CashFlowClass) => direct.filter((d) => d.class === c).reduce((a, d) => a + d.amount, 0);
  const capex = -sumClass('investing');
  const debtFlows = direct.filter((d) => d.class === 'financing' && /debt|revolver|loan/i.test(d.label));
  const debtDrawn = debtFlows.filter((d) => d.amount > 0).reduce((a, d) => a + d.amount, 0);
  const debtRepaid = -debtFlows.filter((d) => d.amount < 0).reduce((a, d) => a + d.amount, 0);
  const equityIssued = direct.filter((d) => d.class === 'financing' && /equity/i.test(d.label)).reduce((a, d) => a + d.amount, 0);
  const dividendsPaid = -direct.filter((d) => d.class === 'financing' && /dividend/i.test(d.label)).reduce((a, d) => a + d.amount, 0);
  const financing = sumClass('financing');
  const investing = sumClass('investing');
  const netChange = closing.cash - o.cash;

  const cashFlow: CashFlowStatement = {
    netIncome,
    depreciation,
    changeReceivables,
    changeInventory,
    changePayables,
    operating,
    capex,
    investing,
    debtDrawn,
    debtRepaid,
    equityIssued,
    dividends: dividendsPaid,
    financing,
    netChange,
    openingCash: o.cash,
    closingCash: closing.cash,
    direct,
  };

  const statements: Statements = {
    income: {
      revenue,
      costOfSales,
      grossProfit,
      unabsorbedCapacity,
      marketing,
      salesAndDistribution,
      researchAndDevelopment,
      peopleCosts,
      operatingOverhead,
      generalAndAdmin,
      ebitda,
      depreciation,
      ebit,
      interest,
      profitBeforeTax,
      tax,
      netIncome,
    },
    balance,
    cashFlow,
    checks: {
      balanceSheetDifference: balance.totalAssets - balance.totalLiabilitiesAndEquity,
      cashFlowDifference: operating + investing + financing - netChange,
      directIndirectDifference: sumClass('operating') - operating,
      retainedEarningsDifference: -closing.retainedEarnings - (-o.retainedEarnings + netIncome - dividends),
    },
  };
  return { statements, closing };
}
