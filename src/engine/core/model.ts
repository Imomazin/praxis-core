/**
 * PRAXIS CORE — period (quarter) simulation.
 *
 * `stepCore` is a pure function: (config, state, decisions) -> new state.
 * Given the same seed it is fully deterministic. All randomness comes from
 * named streams (kernel/rng.ts) keyed by period and mechanism so that
 * counterfactual runs share random draws with the original run.
 *
 * Mechanism order within a quarter:
 *   1. Events resolve (scheduled / conditional / probabilistic / injected)
 *   2. Economy moves (demand index, commodity prices, interest rates)
 *   3. Workforce changes (arrivals, redundancies), hours available
 *   4. Competitors react to last quarter's market
 *   5. Awareness & reach update from this quarter's commercial spend
 *   6. Market demand (multinomial logit with outside option)
 *   7. Supply: deliveries from pipeline and new orders, disruptions
 *   8. Operations: capacity, breakdowns, production / service delivery
 *   9. Sales, fill rate, satisfaction
 *  10. People outcomes (workload, engagement, turnover, learning)
 *  11. Innovation pipeline
 *  12. Finance: journal postings, financing, liquidity, period close
 *  13. KPIs, metrics, mechanism traces
 */
import { DIFFICULTY_PROFILES, ENGINE_VERSION, type MechanismTrace, type Notice } from '../kernel/types';
import { createEventState, modified, resolveEvents } from '../kernel/events';
import { Ledger, closePeriod, emptyBalances, type Balances } from '../kernel/ledger';
import { stream } from '../kernel/rng';
import { clamp, clamp01, cloneState, hhi, saturate, sum } from '../kernel/math';
import type {
  CompetitorState,
  CoreConfig,
  CoreDecisions,
  CoreState,
  PeriodKpis,
  PeriodRecord,
  PoolState,
  ProductConfig,
  SegmentOutcome,
  WorkforcePool,
  QuarterBudget,
} from './types';

export const POOLS: WorkforcePool[] = ['operations', 'sales', 'rnd', 'support'];
const WEEKS = 13;
const DAYS = 91;

export function periodLabel(config: CoreConfig, period: number): string {
  if (period <= 0) return 'Opening';
  const idx = config.startQuarter - 1 + (period - 1);
  return `Q${(idx % 4) + 1} ${config.startYear + Math.floor(idx / 4)}`;
}

function quarterOfYear(config: CoreConfig, period: number): number {
  return (config.startQuarter - 1 + (period - 1)) % 4;
}

function avgSupplierPrice(config: CoreConfig): number {
  if (!config.suppliers.length) return 0;
  return sum(config.suppliers.map((s) => s.unitCost)) / config.suppliers.length;
}

function unitProductionCost(config: CoreConfig, p: ProductConfig): number {
  const wagePerHour = config.workforce.operations.wagePerQuarter / config.people.hoursPerFtePerQuarter;
  return (p.materialKits ?? 1) * avgSupplierPrice(config) + p.labourHoursPerUnit * wagePerHour + config.operations.energyCostPerUnit;
}

// ---------------------------------------------------------------------------
// Initialisation
// ---------------------------------------------------------------------------

export function initCoreState(
  config: CoreConfig,
  opts: { scenarioId: string; scenarioVersion: number; seed: number; difficulty: CoreState['difficulty'] },
): CoreState {
  const b: Balances = emptyBalances();
  const mts = config.archetype === 'make_to_stock';
  const finishedUnits: Record<string, number> = {};
  const finishedValue: Record<string, number> = {};
  const customersByProduct: Record<string, number> = {};
  const activeProducts = config.products.filter((p) => !p.locked);
  for (const p of config.products) {
    const units = mts && !p.locked ? config.finance.openingFinishedUnits / activeProducts.length : 0;
    finishedUnits[p.id] = units;
    finishedValue[p.id] = units * unitProductionCost(config, p);
    customersByProduct[p.id] = config.archetype === 'subscription' ? (p.openingCustomers ?? 0) : 0;
  }
  b.cash = config.finance.openingCash;
  b.receivables = config.finance.openingReceivables;
  b.inventoryMaterials = mts ? config.finance.openingMaterialsUnits * avgSupplierPrice(config) : 0;
  b.inventoryFinished = sum(Object.values(finishedValue));
  b.ppeGross = config.finance.openingPpeGross;
  b.accumDepreciation = -config.finance.openingAccumDepreciation;
  b.payables = -config.finance.openingPayables;
  b.termDebt = -config.finance.openingTermDebt;
  b.shareCapital = -config.finance.shareCapital;
  // Retained earnings is the balancing figure of the opening balance sheet.
  b.retainedEarnings = -sum(Object.values(b));

  const pools = {} as Record<WorkforcePool, PoolState>;
  for (const k of POOLS) {
    const c = config.workforce[k];
    pools[k] = {
      headcount: c.headcount,
      skill: c.skill,
      engagement: c.engagement,
      wagePerQuarter: c.wagePerQuarter,
      pipeline: [0, 0, 0, 0],
      leaversLastPeriod: 0,
      absenteeism: config.people.baseAbsenteeism,
      workload: 1,
    };
  }

  const competitors: CompetitorState[] = config.competitors.map((c) => ({
    id: c.id,
    name: c.name,
    archetype: c.archetype,
    products: c.products.map((p) => ({ ...p, fit: { ...p.fit }, awareness: { ...p.awareness } })),
    reach: c.reach,
    service: c.service,
    sustainability: c.sustainability,
    capacity: c.capacity,
    marketingIntensity: 1,
    lastShare: c.targetShare,
    lastPriceMove: 0,
    postureNote: 'Holding position.',
    customers: config.archetype === 'subscription' ? c.capacity : 0,
    lastDemand: 0,
  }));

  const supplierSustainability = config.suppliers.length
    ? sum(config.suppliers.map((s) => s.sustainability)) / config.suppliers.length
    : 0.5;

  const state: CoreState = {
    lab: 'core',
    engineVersion: ENGINE_VERSION,
    scenarioId: opts.scenarioId,
    scenarioVersion: opts.scenarioVersion,
    seed: opts.seed,
    difficulty: opts.difficulty,
    period: 0,
    totalPeriods: config.periods,
    status: 'active',
    balances: b,
    finishedUnits,
    finishedValue,
    materialsUnits: mts ? config.finance.openingMaterialsUnits : 0,
    customersByProduct,
    lines: config.operations.lines,
    linesOnOrder: [],
    automationLevel: 0,
    condition: config.operations.condition,
    processCapability: 0.3,
    satisfaction: 0.66,
    serviceLevel: 0.95,
    economy: {
      demandIndex: config.economy.demandIndex,
      commodityIndex: config.economy.commodityIndex,
      latentDemand: config.economy.demandIndex,
      latentCommodity: config.economy.commodityIndex,
      interestRate: config.finance.baseInterestRate,
      wageIndex: 1,
    },
    products: config.products.map((p) => ({
      id: p.id,
      name: p.name,
      price: p.basePrice,
      quality: p.quality,
      awareness: { ...p.initialAwareness },
      active: !p.locked,
      locked: !!p.locked,
    })),
    competitors,
    suppliers: config.suppliers.map((s) => ({
      id: s.id,
      relationship: s.relationship,
      inTransit: 0,
      deliveredLastPeriod: 0,
      orderedLastPeriod: 0,
      disruptedLastPeriod: false,
      onTimeRate: s.reliability,
      price: s.unitCost,
    })),
    pools,
    innovation: { qualityPipeline: 0, explorationStock: 0, explorationQuarters: 0, productReady: false, launched: false, costFactor: 1 },
    customers: sum(Object.values(customersByProduct)),
    taxLossCarryForward: 0,
    consecutiveEmergency: 0,
    sustainability: supplierSustainability,
    events: createEventState(),
    lastDecisions: undefined as unknown as CoreDecisions,
    lastMetrics: {},
    history: [],
  };
  const ds = config.finance.debtSchedule;
  if (ds) {
    const total = sum(ds.tranches.map((x) => x.amount));
    if (Math.abs(total - config.finance.openingTermDebt) > 0.5) throw new Error(`Debt schedule tranches total ${total}, but opening term debt is ${config.finance.openingTermDebt}.`);
    state.debt = { tranches: ds.tranches.map((x) => ({ id: x.id, label: x.label, principal: x.amount, maturesAt: x.maturesAt, drawnAt: 0 })), nextSeq: 1 };
  }
  state.lastDecisions = defaultDecisions(config, state);
  state.lastMetrics = { period: 0 };
  if (mts) {
    // Seed a steady-state pipeline so the opening quarter is not artificially short of materials.
    const d0 = state.lastDecisions;
    const kits = sum(config.products.map((p) => (p.locked ? 0 : (d0.operations.production[p.id] ?? 0) * (p.materialKits ?? 1))));
    for (const sc of config.suppliers) {
      const ss = state.suppliers.find((x) => x.id === sc.id)!;
      ss.inTransit = kits * (d0.supply.allocation[sc.id] ?? 0) * clamp01(sc.leadTimeWeeks / WEEKS);
      ss.orderedLastPeriod = kits * (d0.supply.allocation[sc.id] ?? 0);
    }
    // In-transit goods are not yet owned (FOB destination), so they are not on the balance sheet.
  }
  return state;
}

/** Sensible starting decisions: a steady-state plan the participant can edit. */
export function defaultDecisions(config: CoreConfig, state: CoreState): CoreDecisions {
  if (state.history.length) return cloneState(state.history[state.history.length - 1].decisions);
  if (config.initialDecisions) return cloneState(config.initialDecisions);
  const products: CoreDecisions['commercial']['products'] = {};
  const production: Record<string, number> = {};
  const active = config.products.filter((p) => !p.locked);
  const potentialTotal = sum(config.segments.map((s) => s.potential));
  for (const p of config.products) {
    products[p.id] = { price: p.basePrice, marketing: Math.round(potentialTotal * p.basePrice * 0.004 / Math.max(1, active.length)), active: !p.locked };
    production[p.id] = p.locked ? 0 : Math.round((config.operations.lines * config.operations.unitsPerLinePerQuarter * 0.85) / active.length);
  }
  const allocation: Record<string, number> = {};
  for (const s of config.suppliers) allocation[s.id] = 1 / config.suppliers.length;
  return {
    commercial: { products, creditTermsDays: 45, channelInvestment: Math.round(config.workforce.sales.wagePerQuarter * 2) },
    operations: {
      production,
      capacityOrders: 0,
      maintenance: Math.round(config.operations.maintenanceScale * 0.8),
      processImprovement: Math.round(config.operations.processCapabilityScale * 0.3),
      overtimePolicy: 0.1,
      subcontractShare: 0.5,
    },
    supply: { allocation, safetyStockWeeks: 3, contract: 'spot' },
    people: { hires: { operations: 0, sales: 0, rnd: 0, support: 0 }, wageIndex: 1, trainingPerHead: Math.round(config.people.trainingScale * 0.5) },
    innovation: { incremental: Math.round(config.innovation.incrementalScale * 0.6), exploration: 0, launch: false },
    finance: { termDebtChange: 0, equityIssue: 0, dividend: 0, payablesDays: 45 },
  };
}

// ---------------------------------------------------------------------------
// Decision sanitisation (the engine never trusts its inputs)
// ---------------------------------------------------------------------------

/** Fill any missing sections or fields from the previous decisions. */
function mergeWithPrevious(prev: CoreDecisions, d: unknown): CoreDecisions {
  const src = (d && typeof d === 'object' ? d : {}) as Partial<Record<keyof CoreDecisions, Record<string, unknown>>>;
  const out = cloneState(prev) as unknown as Record<string, Record<string, unknown>>;
  for (const cat of Object.keys(out)) {
    const given = src[cat as keyof CoreDecisions];
    if (!given || typeof given !== 'object') continue;
    for (const [k, v] of Object.entries(given)) {
      const base = out[cat][k];
      if (base && typeof base === 'object' && v && typeof v === 'object' && !Array.isArray(v)) {
        const merged: Record<string, unknown> = { ...(base as Record<string, unknown>) };
        for (const [k2, v2] of Object.entries(v as Record<string, unknown>)) {
          const b2 = merged[k2];
          merged[k2] = b2 && typeof b2 === 'object' && v2 && typeof v2 === 'object' ? { ...(b2 as object), ...(v2 as object) } : v2;
        }
        out[cat][k] = merged;
      } else if (v !== undefined) {
        out[cat][k] = v;
      }
    }
  }
  return out as unknown as CoreDecisions;
}

export function sanitiseDecisions(config: CoreConfig, state: CoreState, d: CoreDecisions): CoreDecisions {
  const out = mergeWithPrevious(state.lastDecisions, d);
  const nn = (v: unknown, lo: number, hi: number, dflt: number) => {
    const n = typeof v === 'number' && Number.isFinite(v) ? v : dflt;
    return clamp(n, lo, hi);
  };
  const prev = state.lastDecisions;
  for (const p of config.products) {
    const cur = out.commercial.products?.[p.id] ?? prev.commercial.products[p.id];
    const productState = state.products.find((x) => x.id === p.id)!;
    out.commercial.products[p.id] = {
      price: nn(cur?.price, p.basePrice * 0.3, p.basePrice * 3, p.basePrice),
      marketing: nn(cur?.marketing, 0, 1e9, 0),
      active: productState.locked ? false : cur?.active !== false,
    };
    out.operations.production[p.id] = nn(out.operations.production?.[p.id], 0, 1e8, 0);
  }
  out.commercial.creditTermsDays = nn(out.commercial.creditTermsDays, 0, 120, 45);
  out.commercial.channelInvestment = nn(out.commercial.channelInvestment, 0, 1e9, 0);
  out.operations.capacityOrders = Math.round(nn(out.operations.capacityOrders, 0, 10, 0));
  out.operations.maintenance = nn(out.operations.maintenance, 0, 1e9, 0);
  out.operations.processImprovement = nn(out.operations.processImprovement, 0, 1e9, 0);
  out.operations.overtimePolicy = nn(out.operations.overtimePolicy, 0, 0.25, 0.1);
  out.operations.subcontractShare = nn(out.operations.subcontractShare, 0, 1, 0.5);
  const alloc: Record<string, number> = {};
  let at = 0;
  for (const s of config.suppliers) {
    alloc[s.id] = nn(out.supply.allocation?.[s.id], 0, 1, 0);
    at += alloc[s.id];
  }
  // Skip re-normalising an already-normalised allocation so that sanitising is
  // idempotent (stored decisions replay bit-for-bit).
  if (Math.abs(at - 1) > 1e-9) {
    for (const s of config.suppliers) alloc[s.id] = at > 0 ? alloc[s.id] / at : 1 / Math.max(1, config.suppliers.length);
  }
  out.supply.allocation = alloc;
  out.supply.safetyStockWeeks = nn(out.supply.safetyStockWeeks, 0, 26, 3);
  out.supply.contract = out.supply.contract === 'fixed' ? 'fixed' : 'spot';
  for (const k of POOLS) {
    const hc = state.pools[k].headcount;
    out.people.hires[k] = Math.round(nn(out.people.hires?.[k], -hc, 500, 0));
  }
  out.people.wageIndex = nn(out.people.wageIndex, 0.7, 1.5, 1);
  out.people.trainingPerHead = nn(out.people.trainingPerHead, 0, 1e6, 0);
  out.innovation.incremental = nn(out.innovation.incremental, 0, 1e9, 0);
  out.innovation.exploration = nn(out.innovation.exploration, 0, 1e9, 0);
  out.innovation.launch = !!out.innovation.launch && state.innovation.productReady && !state.innovation.launched;
  out.finance.termDebtChange = nn(out.finance.termDebtChange, -1e10, 1e10, 0);
  out.finance.equityIssue = nn(out.finance.equityIssue, 0, 1e10, 0);
  out.finance.dividend = nn(out.finance.dividend, 0, 1e10, 0);
  out.finance.payablesDays = nn(out.finance.payablesDays, 15, 120, 45);
  // A budget is kept only when given, so decisions without one replay unchanged.
  const bud = out.finance.budget as Partial<QuarterBudget> | undefined | null;
  if (bud && typeof bud === 'object') {
    out.finance.budget = { revenue: nn(bud.revenue, 0, 1e12, 0), ebitda: nn(bud.ebitda, -1e12, 1e12, 0), closingCash: nn(bud.closingCash, -1e12, 1e12, 0) };
  } else delete out.finance.budget;
  return out;
}

// ---------------------------------------------------------------------------
// Step
// ---------------------------------------------------------------------------

/**
 * One-off effects of strategic programmes that completed (or are being
 * implemented) this period. Supplied by the capstone layer; CORE itself never
 * creates them. All are applied once, before operations run.
 */
export interface ProgrammeEffects {
  /** Production lines (or capacity blocks) commissioned this period. */
  addLines?: number;
  /** Additive change to process capability (0..1 scale). */
  processCapability?: number;
  /** Additive change to the automation level, which reduces labour hours per unit (clamped 0..0.6). */
  automationLevel?: number;
  /** Additive change to product quality (0..1 scale), by product id. */
  productQuality?: Record<string, number>;
  /** Additive change to pool skill (0..1 scale). */
  poolSkill?: Partial<Record<WorkforcePool, number>>;
  /** Additive change to pool engagement (0..1 scale). */
  poolEngagement?: Partial<Record<WorkforcePool, number>>;
  /** Additive change to supplier relationship (0..1 scale), by supplier id. */
  supplierRelationship?: Record<string, number>;
  /** Multiplicative capacity factor for this period only (implementation disruption). */
  capacityFactor?: number;
  /** Additive change to awareness of a product in every segment (0..1 scale), by product id. */
  awareness?: Record<string, number>;
  /** A development programme has made the scenario's new product ready to launch. */
  productReady?: boolean;
}

/**
 * Strategic programme spending and effects for one period. Every amount is
 * posted to the CORE ledger here and only here, so it enters the accounts
 * exactly once.
 */
export interface ProgrammeInput {
  /** Capital spend this period, capitalised in PP&E as assets under construction. */
  capex: number;
  /** Operating spend this period, by expense account. */
  opex: Partial<Record<'rnd' | 'people' | 'operatingOverhead' | 'admin' | 'marketing', number>>;
  /** Assets under construction at the end of this period: inside PP&E but not depreciated. */
  assetsUnderConstruction: number;
  /** Assets under construction written off this period (cancelled programmes). Non-cash. */
  impairment: number;
  effects?: ProgrammeEffects;
  /** Notices describing programme milestones (shown with the period's other notices). */
  notices?: Notice[];
}

/**
 * One human team's offer to the market this quarter: everything the demand
 * model needs to place its products beside the others. Computed by the team's
 * own step before demand (see `market.offer` on the period record).
 */
export interface MarketOffer {
  firm: string;
  name: string;
  /** Mean price of active products (drives scripted competitors' reactions). */
  avgPrice: number;
  products: {
    id: string;
    price: number;
    perceivedQuality: number;
    awareness: Record<string, number>;
    fit: Record<string, number>;
  }[];
  reach: number;
  service: number;
  sustainability: number;
  creditTermsDays: number;
}

/**
 * Shared-market context for one team's quarter. All teams in a market use the
 * same `seed` for market-level randomness (economy, demand noise, competitor
 * moves, scenario events), the same rival offers and the same rival sales, so
 * every team's world holds the same market. Firm-level randomness (supply,
 * operations, people, innovation, intelligence noise) stays on the team's own
 * seed. Absent for single-firm runs, which are unchanged.
 */
export interface MarketContext {
  seed: number;
  /** This team's firm id in the market. */
  firm: string;
  /** Display name other teams see (a team name, never a person's). */
  name?: string;
  rivals: MarketOffer[];
  /** Mean of every team's average price, this team included. */
  avgPrice?: number;
  /**
   * Per-segment market size multiplier, fixed when the market is created, so
   * that N teams each open with the demand one firm has in the single-firm
   * scenario (and scripted competitors keep their calibrated volumes).
   */
  potentialScale?: Record<string, number>;
  /**
   * Share a team holds in an even market of this size, relative to the single
   * firm's share (overall and by segment). Not used by CORE; the capstone
   * board uses it to restate market-share targets for a shared market.
   */
  shareFactor?: { teams: number; overall: number; bySegment: Record<string, number> };
  /** Rival units sold this quarter, overall and by segment (third clearing phase). */
  rivalSales?: Record<string, { units: number; bySegment: Record<string, number> }>;
}

export interface StepOptions {
  /** Instructor- or participant-triggered event ids to inject this period. */
  injectEvents?: string[];
  /** Strategic programmes run by the capstone layer. Absent for standalone CORE runs. */
  programmes?: ProgrammeInput;
  /** Shared market with other human teams. Absent for single-firm runs. */
  market?: MarketContext;
}

/** Event kinds whose effects are market-wide (they fire identically for every team on the market seed). */
const MARKET_WIDE_KINDS = new Set(['scheduled', 'probabilistic']);

export { capitalChargeRate, DEFAULT_CAPITAL_CHARGE_PER_QUARTER } from '../finance/rates';
import { capitalChargeRate } from '../finance/rates';

export function stepCore(config: CoreConfig, prev: CoreState, rawDecisions: CoreDecisions, opts: StepOptions = {}): CoreState {
  if (prev.status !== 'active') throw new Error(`Simulation is ${prev.status}; no further periods can be run.`);
  const s = cloneState(prev);
  const dp = DIFFICULTY_PROFILES[s.difficulty];
  const d = sanitiseDecisions(config, s, rawDecisions);
  const t = s.period + 1;
  s.period = t;
  const seed = s.seed;
  const mkt = opts.market;
  if (mkt && config.archetype === 'subscription') throw new Error('Shared markets are not available for subscription businesses.');
  /** Market-level randomness: shared by every team in a market; the run's own seed otherwise. */
  const mseed = mkt ? mkt.seed : seed;
  const traces: MechanismTrace[] = [];
  const notices: Notice[] = [];
  const cur = config.currencySymbol;
  const fmt = (v: number) => `${cur}${Math.round(v).toLocaleString('en-GB')}`;
  const mts = config.archetype === 'make_to_stock';
  const svc = config.archetype === 'capacity_service';
  const sub = config.archetype === 'subscription';
  const vol = dp.volatility;

  // ---- 1. Events -----------------------------------------------------------
  if (opts.injectEvents?.length) s.events.queued.push(...opts.injectEvents);
  const fired = resolveEvents(config.events, s.events, t, { ...s.lastMetrics, period: t }, mseed, {
    advancedEvents: dp.advancedEvents,
    volatility: vol,
  });
  for (const e of fired) {
    if (e.visibility === 'public') {
      const def = config.events.find((x) => x.id === e.eventId);
      notices.push({ period: t, title: e.title, body: e.description, tone: def?.tone ?? 'warning', source: 'Event' });
    }
    traces.push({
      id: `event:${e.eventId}`,
      domain: 'event',
      kind: 'event',
      title: e.visibility === 'public' ? e.title : 'Unannounced change in the environment',
      detail: e.visibility === 'public' ? e.description : 'Something changed that was not announced. Look for its consequences in the data.',
      severity: 'watch',
    });
  }
  const mod = (target: string, base: number) => modified(s.events, target, base, t);
  // In a shared market, only market-wide events may move the economy or the
  // size of the market; a team's own conditional or instructor events act on
  // its own demand instead, so every team's world keeps the same market.
  const kindOf = (id: string) => config.events.find((e) => e.id === id)?.kind;
  const marketEvents = mkt ? { ...s.events, modifiers: s.events.modifiers.filter((m) => MARKET_WIDE_KINDS.has(kindOf(m.eventId) ?? '')) } : s.events;
  const mmod = (target: string, base: number) => modified(marketEvents, target, base, t);

  // ---- 1b. Strategic programme effects (capstone only) ---------------------
  const prog = opts.programmes;
  const fx = prog?.effects;
  if (prog?.notices) notices.push(...prog.notices);
  if (fx) {
    if (fx.addLines) s.lines += fx.addLines;
    if (fx.processCapability) s.processCapability = clamp01(s.processCapability + fx.processCapability);
    if (fx.automationLevel) s.automationLevel = clamp(s.automationLevel + fx.automationLevel, 0, 0.6);
    for (const [id, dq] of Object.entries(fx.productQuality ?? {})) {
      const p = s.products.find((x) => x.id === id);
      if (p) p.quality = clamp01(p.quality + dq);
    }
    for (const [k, v] of Object.entries(fx.poolSkill ?? {}) as [WorkforcePool, number][]) s.pools[k].skill = clamp01(s.pools[k].skill + v);
    for (const [k, v] of Object.entries(fx.poolEngagement ?? {}) as [WorkforcePool, number][]) s.pools[k].engagement = clamp01(s.pools[k].engagement + v);
    for (const [id, v] of Object.entries(fx.awareness ?? {})) {
      const p = s.products.find((x) => x.id === id);
      if (p) for (const k of Object.keys(p.awareness)) p.awareness[k] = clamp01(p.awareness[k] + v);
    }
    if (fx.productReady && !s.innovation.productReady) s.innovation.productReady = true;
    for (const [id, v] of Object.entries(fx.supplierRelationship ?? {})) {
      const sup = s.suppliers.find((x) => x.id === id);
      if (sup) sup.relationship = clamp01(sup.relationship + v);
    }
  }

  // ---- 2. Economy ----------------------------------------------------------
  const econ = stream(mseed, t, 'economy');
  // Latent indices follow mean-reverting log processes around their configured
  // anchors; modifiers are applied to the effective value only (no compounding).
  const demandAnchor = Math.log(config.economy.demandIndex);
  const commodityAnchor = Math.log(config.economy.commodityIndex);
  s.economy.latentDemand = Math.exp(
    demandAnchor + 0.75 * (Math.log(s.economy.latentDemand) - demandAnchor) + econ.normal(0, 0.012 * vol),
  );
  s.economy.latentCommodity = Math.exp(
    commodityAnchor + 0.7 * (Math.log(s.economy.latentCommodity) - commodityAnchor) + econ.normal(0, config.economy.commodityVolatility * vol),
  );
  s.economy.demandIndex = clamp(mmod('economy.demandIndex', s.economy.latentDemand), 0.4, 1.8);
  s.economy.commodityIndex = clamp(mmod('economy.commodityIndex', s.economy.latentCommodity), 0.4, 3);
  s.economy.interestRate = clamp(mmod('economy.interestRate', config.finance.baseInterestRate), 0, 0.4);
  s.economy.wageIndex *= 1 + mmod('economy.wageInflation', config.economy.wageInflation);

  // ---- 3. Workforce changes -------------------------------------------------
  const hireLag = Math.round(config.people.hireLagQuarters * dp.lagMultiplier);
  const peopleCost = { recruitment: 0, severance: 0, training: 0 };
  const arrivals: Record<WorkforcePool, number> = { operations: 0, sales: 0, rnd: 0, support: 0 };
  let layoffShock = 0;
  for (const k of POOLS) {
    const pool = s.pools[k];
    const arriving = pool.pipeline.shift() ?? 0;
    pool.pipeline.push(0);
    const h = d.people.hires[k];
    if (h > 0) {
      peopleCost.recruitment += h * config.people.recruitmentCostPerHire;
      if (hireLag <= 0) arrivals[k] += h;
      else pool.pipeline[hireLag - 1] += h;
    } else if (h < 0) {
      const n = Math.min(-h, pool.headcount);
      peopleCost.severance += n * pool.wagePerQuarter * config.people.severanceQuarters;
      pool.headcount -= n;
      layoffShock += n / Math.max(1, sum(POOLS.map((p) => s.pools[p].headcount)));
    }
    arrivals[k] += arriving;
    if (arrivals[k] > 0) {
      const total = pool.headcount + arrivals[k];
      pool.skill = (pool.headcount * pool.skill + arrivals[k] * 0.35) / total;
      pool.headcount = total;
    }
  }
  if (layoffShock > 0.02) {
    traces.push({
      id: 'people:layoff-shock',
      domain: 'people',
      kind: 'feedback',
      title: 'Redundancies affect the people who stay',
      detail: `Redundancies of ${(layoffShock * 100).toFixed(1)}% of the workforce reduce engagement among remaining staff ("survivor" effect), which raises turnover risk next quarter.`,
      severity: 'watch',
    });
  }
  const wageMult = d.people.wageIndex * s.economy.wageIndex;
  const productivity: Record<WorkforcePool, number> = {} as never;
  for (const k of POOLS) {
    const p = s.pools[k];
    productivity[k] = (0.55 + 0.45 * p.skill) * (0.75 + 0.4 * p.engagement);
  }

  // ---- 4. Competitor reactions --------------------------------------------
  const ownAvgPrice =
    sum(s.products.filter((p) => d.commercial.products[p.id]?.active).map((p) => d.commercial.products[p.id].price)) /
    Math.max(1, s.products.filter((p) => d.commercial.products[p.id]?.active).length);
  // Scripted competitors react to the market's human firms, not to one team alone.
  const avgPlayerPrice = mkt?.avgPrice ?? ownAvgPrice;
  const compStream = stream(mseed, t, 'competitors');
  for (const c of s.competitors) {
    const cfg = config.competitors.find((x) => x.id === c.id)!;
    const gap = c.lastShare - cfg.targetShare;
    const react = dp.competitorReactivity;
    let move = 0;
    let note = 'Holding position.';
    const avgPrice = sum(c.products.map((p) => p.price)) / c.products.length;
    if (t > 1 && react > 0) {
      if (gap < -0.02 && cfg.priceResponsiveness > 0) {
        move = -cfg.priceResponsiveness * Math.min(0.1, -gap) * react;
        note = `Cut prices after losing share (${(gap * 100).toFixed(1)} pts below target).`;
      }
      if (cfg.archetype === 'aggressive_follower' && avgPlayerPrice < avgPrice * 0.93) {
        move = Math.min(move, ((avgPlayerPrice - avgPrice) / avgPrice) * 0.5 * react);
        note = 'Matched part of your price cut.';
      }
      if (c.lastDemand > c.capacity * 1.02 && cfg.archetype !== 'aggressive_follower') {
        move = Math.max(move, 0.03);
        note = 'Capacity-constrained: raised prices.';
      }
      if (gap > 0.04 && cfg.archetype === 'differentiator') {
        move = Math.max(move, 0.02);
        note = 'Comfortable with share: nudged prices up.';
      }
      c.marketingIntensity = clamp(c.marketingIntensity + cfg.marketingResponsiveness * Math.max(0, -gap) * 4 * react - 0.05, 0.5, 2.5);
    }
    move += compStream.normal(0, 0.005 * vol);
    c.lastPriceMove = move;
    c.postureNote = note;
    for (const p of c.products) {
      p.price = Math.max(p.price * 0.4, p.price * (1 + move) * (1 + 0.15 * (s.economy.commodityIndex - 1) * 0.1));
      p.quality = clamp01(p.quality + cfg.qualityDrift);
      for (const seg of config.segments) {
        const a = p.awareness[seg.id] ?? 0;
        p.awareness[seg.id] = clamp01(a * (1 - seg.awarenessDecay) + (1 - a) * (1 - Math.exp(-0.18 * c.marketingIntensity * (p.fit[seg.id] ?? 0))));
      }
    }
    if (Math.abs(move) > 0.025) {
      traces.push({
        id: `competitor:${c.id}`,
        domain: 'market',
        kind: 'competitor',
        title: `${c.name} moved prices ${move > 0 ? 'up' : 'down'} ${(Math.abs(move) * 100).toFixed(1)}%`,
        detail: note,
        severity: move < 0 ? 'watch' : 'info',
      });
    }
  }

  // ---- 5. Awareness, reach, launches --------------------------------------
  if (d.innovation.launch && config.innovation.launchProductId) {
    const np = s.products.find((p) => p.id === config.innovation.launchProductId);
    if (np) {
      np.locked = false;
      np.active = true;
      d.commercial.products[np.id].active = true;
      s.innovation.launched = true;
      notices.push({ period: t, title: `${np.name} launched`, body: 'The new product is now available to customers.', tone: 'positive', source: 'Innovation' });
    }
  }
  for (const p of s.products) {
    p.active = !p.locked && d.commercial.products[p.id].active;
    p.price = d.commercial.products[p.id].price;
  }
  const marketingTotal = sum(s.products.map((p) => (p.active ? d.commercial.products[p.id].marketing : 0)));
  for (const p of s.products) {
    if (!p.active) continue;
    const pc = config.products.find((x) => x.id === p.id)!;
    const spend = d.commercial.products[p.id].marketing;
    const fitTotal = sum(config.segments.map((g) => pc.fit[g.id] ?? 0)) || 1;
    for (const seg of config.segments) {
      const segSpend = (spend * (pc.fit[seg.id] ?? 0)) / fitTotal;
      const a = p.awareness[seg.id] ?? 0;
      const adScale = mod(`marketing.adScale:${seg.id}`, seg.adScale);
      p.awareness[seg.id] = clamp01(a * (1 - seg.awarenessDecay) + (1 - a) * saturate(segSpend, adScale));
      if (segSpend > adScale * 1.8) {
        traces.push({
          id: `market:diminishing:${p.id}:${seg.id}`,
          domain: 'market',
          kind: 'diminishing_returns',
          title: `Diminishing returns on ${p.name} advertising in ${seg.name}`,
          detail: `Spend of ${fmt(segSpend)} is well past the point where most reachable customers are already aware; each extra ${cur}1,000 now adds little awareness.`,
          severity: 'info',
        });
      }
    }
  }
  const salesCap = s.pools.sales.headcount * productivity.sales;
  const reachScale = Math.max(1, config.workforce.sales.headcount * 0.9);
  const channelEquivalent = d.commercial.channelInvestment / Math.max(1, config.workforce.sales.wagePerQuarter);
  const reach = clamp(saturate(salesCap + channelEquivalent * 0.6, reachScale), 0.05, 0.99);

  // ---- 6. Market demand ----------------------------------------------------
  const qoy = quarterOfYear(config, t);
  const demandStream = stream(mseed, t, 'demand');
  const segOutcomes: SegmentOutcome[] = [];
  const playerDemand: Record<string, number> = {};
  for (const p of s.products) playerDemand[p.id] = 0;
  const compDemand: Record<string, number> = {};
  for (const c of s.competitors) compDemand[c.id] = 0;

  const perceivedQuality: Record<string, number> = {};
  for (const p of s.products) perceivedQuality[p.id] = p.quality * (0.85 + 0.15 * s.satisfaction);
  const offer: MarketOffer | undefined = mkt
    ? {
        firm: mkt.firm,
        name: mkt.name ?? mkt.firm,
        avgPrice: ownAvgPrice,
        products: s.products
          .filter((p) => p.active)
          .map((p) => ({ id: `${mkt.firm}:${p.id}`, price: p.price, perceivedQuality: perceivedQuality[p.id], awareness: { ...p.awareness }, fit: { ...(config.products.find((x) => x.id === p.id)!.fit) } })),
        reach,
        service: s.serviceLevel * 0.5 + s.satisfaction * 0.5,
        sustainability: s.sustainability,
        creditTermsDays: d.commercial.creditTermsDays,
      }
    : undefined;

  for (const seg of config.segments) {
    const growth = Math.pow(1 + seg.growth, t - 1);
    const segBase = seg.potential * growth * seg.seasonality[qoy];
    const potential = mkt
      ? mmod(`demand.segment:${seg.id}`, segBase) * mmod('demand.all', 1) * s.economy.demandIndex * (mkt.potentialScale?.[seg.id] ?? 1)
      : mod(`demand.segment:${seg.id}`, segBase) * mod('demand.all', 1) * s.economy.demandIndex;
    // A team's own (firm-specific) demand shocks in a shared market.
    const firmFactor = mkt
      ? (mod(`demand.segment:${seg.id}`, segBase) / Math.max(1e-9, mmod(`demand.segment:${seg.id}`, segBase))) * (mod('demand.all', 1) / Math.max(1e-9, mmod('demand.all', 1)))
      : 1;
    const ref = seg.referencePrice;
    const util = (price: number, quality: number, aw: number, rch: number, service: number, sus: number, terms: number, fit: number) =>
      seg.wPrice * Math.log(Math.max(0.01, price) / ref) +
      seg.wQuality * quality +
      seg.wAwareness * Math.log(0.02 + aw) +
      seg.wReach * Math.log(0.05 + rch) +
      seg.wService * (service - 0.7) +
      seg.wSustainability * (sus - 0.5) +
      seg.wCreditTerms * ((terms - 30) / 30) +
      Math.log(Math.max(1e-3, fit));
    const alts: { firm: string; product: string; u: number; key?: string }[] = [];
    for (const p of s.products) {
      if (!p.active) continue;
      const pc = config.products.find((x) => x.id === p.id)!;
      const fit = pc.fit[seg.id] ?? 0;
      if (fit <= 0) continue;
      alts.push({
        firm: 'player',
        product: p.id,
        ...(mkt ? { key: `${mkt.firm}:${p.id}` } : {}),
        u: util(p.price, perceivedQuality[p.id], p.awareness[seg.id] ?? 0, reach, s.serviceLevel * 0.5 + s.satisfaction * 0.5, s.sustainability, d.commercial.creditTermsDays, fit),
      });
    }
    for (const c of s.competitors) {
      for (const p of c.products) {
        const fit = p.fit[seg.id] ?? 0;
        if (fit <= 0) continue;
        alts.push({ firm: c.id, product: p.id, u: util(p.price, p.quality, p.awareness[seg.id] ?? 0, c.reach, c.service, c.sustainability, 45, fit), ...(mkt ? { key: `${c.id}:${p.id}` } : {}) });
      }
    }
    // Rival human teams, ordered by firm id so every world evaluates the same alternatives.
    for (const r of [...(mkt?.rivals ?? [])].sort((a, b) => (a.firm < b.firm ? -1 : a.firm > b.firm ? 1 : 0))) {
      for (const p of r.products) {
        const fit = p.fit[seg.id] ?? 0;
        if (fit <= 0) continue;
        alts.push({ firm: r.firm, product: p.id, u: util(p.price, p.perceivedQuality, p.awareness[seg.id] ?? 0, r.reach, r.service, r.sustainability, r.creditTermsDays, fit), key: p.id });
      }
    }
    // In a shared market every world must add up the same alternatives in the
    // same order, or floating-point rounding lets the worlds drift apart.
    if (mkt) alts.sort((a, b) => (a.key! < b.key! ? -1 : a.key! > b.key! ? 1 : 0));
    const maxU = Math.max(seg.outsideUtility, ...alts.map((a) => a.u));
    const denom = Math.exp(seg.outsideUtility - maxU) + sum(alts.map((a) => Math.exp(a.u - maxU)));
    const noise = demandStream.lognormalFactor(seg.noise * vol);
    let catDemand = 0;
    const firmDemand: Record<string, number> = {};
    for (const a of alts) {
      const q = (potential * Math.exp(a.u - maxU)) / denom;
      // Market noise applies to every human firm alike; scripted competitors are unaffected.
      const human = a.firm === 'player' || (mkt?.rivals.some((r) => r.firm === a.firm) ?? false);
      const qn = a.firm === 'player' ? q * noise * firmFactor : human ? q * noise : q;
      catDemand += qn;
      firmDemand[a.firm] = (firmDemand[a.firm] ?? 0) + qn;
      if (a.firm === 'player') playerDemand[a.product] += qn;
      else compDemand[a.firm] += qn;
    }
    segOutcomes.push({
      segmentId: seg.id,
      potential,
      categoryDemand: catDemand,
      playerDemand: firmDemand.player ?? 0,
      playerSales: 0,
      playerShare: 0,
      shares: firmDemand,
      lostSales: 0,
    });
  }
  const totalPlayerDemand = sum(Object.values(playerDemand));

  // ---- 7. Supply ------------------------------------------------------------
  const supplyStream = stream(seed, t, 'supply');
  const supplyRecords: PeriodRecord['supply'] = [];
  let purchasesValue = 0;
  let deliveredUnits = 0;
  let subcontractCapacity = 0; // capacity_service: engagements available from partners
  let subcontractCostPerUnit = 0;
  let outageShare = 0; // subscription: share of hosting hit by outage
  let hostingUnitCost = 0;
  const plannedKits = mts
    ? sum(config.products.map((p) => (s.products.find((x) => x.id === p.id)!.active ? d.operations.production[p.id] * (p.materialKits ?? 1) : 0)))
    : 0;
  const allocShares = config.suppliers.map((x) => d.supply.allocation[x.id]);
  const concentration = hhi(allocShares);
  let orderQty = 0;
  if (mts) {
    // Order-up-to (base-stock) policy on inventory position: raise
    // (on hand + in transit) to cover this quarter's plan, the lead-time
    // pipeline and the safety stock target.
    const inTransit = sum(s.suppliers.map((x) => x.inTransit));
    const safety = (d.supply.safetyStockWeeks / WEEKS) * plannedKits;
    const leadFrac = sum(config.suppliers.map((x) => d.supply.allocation[x.id] * clamp01(x.leadTimeWeeks / WEEKS)));
    const targetPosition = plannedKits * (1 + leadFrac) + safety;
    orderQty = Math.max(0, targetPosition - s.materialsUnits - inTransit);
  }
  let worstReliability = 1;
  for (const sc of config.suppliers) {
    const ss = s.suppliers.find((x) => x.id === sc.id)!;
    const share = d.supply.allocation[sc.id];
    const prevShare = prev.lastDecisions.supply.allocation[sc.id] ?? 0;
    // Relationship dynamics
    let rel = ss.relationship;
    if (d.finance.payablesDays > 60) rel -= 0.05 * ((d.finance.payablesDays - 60) / 30);
    if (d.supply.contract === 'fixed' && share > 0.05) rel += 0.03;
    if (share > 0.05 && Math.abs(share - prevShare) < 0.1) rel += 0.01;
    if (prevShare - share > 0.3) rel -= 0.12;
    ss.relationship = clamp01(rel);
    const base = mod(`supplier:${sc.id}.reliability`, sc.reliability);
    const regional = mod(`supplier:region:${sc.region}.reliability`, 1);
    const capacity = mod(`supplier:${sc.id}.capacity`, sc.capacity);
    const ordered = mts ? orderQty * share : svc ? share : sub ? share : 0;
    const stress = mts && ordered > capacity * 0.85 ? 0.92 : 1;
    const reliability = clamp01((base * regional * (0.94 + 0.06 * ss.relationship) * stress) / 0.97);
    worstReliability = share > 0.02 ? Math.min(worstReliability, reliability) : worstReliability;
    const disrupted = supplyStream.chance(Math.min(0.95, (1 - reliability) * vol + (regional < 1 ? 1 - regional : 0)));
    const fillFactor = disrupted ? supplyStream.uniform(0.25, 0.65) : supplyStream.uniform(0.97, 1);
    const commodity = d.supply.contract === 'fixed' ? 1.04 : s.economy.commodityIndex;
    const price = mod(`supplier:${sc.id}.price`, sc.unitCost * commodity);
    ss.price = price;
    if (mts) {
      const capped = Math.min(ordered, capacity);
      const nowFrac = clamp01(1 - sc.leadTimeWeeks / WEEKS);
      const arrivingPipeline = ss.inTransit;
      const arrivingNew = capped * nowFrac;
      const delivered = (arrivingPipeline + arrivingNew) * fillFactor;
      ss.inTransit = capped * (1 - nowFrac);
      ss.deliveredLastPeriod = delivered;
      ss.orderedLastPeriod = ordered;
      deliveredUnits += delivered;
      purchasesValue += delivered * price;
      if (disrupted && share > 0.02) {
        traces.push({
          id: `supply:disruption:${sc.id}`,
          domain: 'supply',
          kind: 'stochastic',
          title: `${sc.name} delivered only ${(fillFactor * 100).toFixed(0)}% of scheduled volume`,
          detail: `Effective reliability this quarter was ${(reliability * 100).toFixed(0)}% (base ${(sc.reliability * 100).toFixed(0)}%, relationship ${(ss.relationship * 100).toFixed(0)}%${regional < 1 ? ', regional disruption active' : ''}). ${share > 0.6 ? 'Because this supplier carries most of your volume, the shortfall is hard to absorb.' : ''}`,
          severity: share > 0.5 ? 'warning' : 'watch',
        });
      }
      supplyRecords.push({ id: sc.id, ordered, delivered, disrupted, price });
    } else if (svc) {
      const cap = capacity * share * fillFactor;
      subcontractCapacity += cap;
      subcontractCostPerUnit += share * price;
      supplyRecords.push({ id: sc.id, ordered: capacity * share, delivered: cap, disrupted, price });
      if (disrupted && share > 0.2)
        traces.push({
          id: `supply:partner:${sc.id}`,
          domain: 'supply',
          kind: 'stochastic',
          title: `Partner ${sc.name} could not provide its usual capacity`,
          detail: 'Subcontracted capacity was reduced this quarter; overflow demand is more likely to be lost.',
          severity: 'watch',
        });
    } else if (sub) {
      hostingUnitCost += share * price;
      if (disrupted) outageShare += share;
      supplyRecords.push({ id: sc.id, ordered: share, delivered: disrupted ? share * fillFactor : share, disrupted, price });
      if (disrupted && share > 0.15)
        traces.push({
          id: `supply:outage:${sc.id}`,
          domain: 'supply',
          kind: 'stochastic',
          title: `Service outage at ${sc.name}`,
          detail: `${(share * 100).toFixed(0)}% of your customers are hosted with this provider. The outage reduces service level and satisfaction, which raises churn.`,
          severity: share > 0.5 ? 'warning' : 'watch',
        });
    }
    ss.disruptedLastPeriod = disrupted;
    ss.onTimeRate = 0.7 * ss.onTimeRate + 0.3 * fillFactor;
  }
  if (concentration > 0.7 && config.suppliers.length > 1) {
    traces.push({
      id: 'supply:concentration',
      domain: 'supply',
      kind: 'threshold',
      title: 'Supplier concentration is high',
      detail: `Supply concentration (HHI) is ${(concentration * 100).toFixed(0)}. A single disruption affects most of your volume. Efficiency gains from concentration come at the expense of resilience.`,
      severity: 'watch',
    });
  }

  // ---- 8. Operations ------------------------------------------------------
  const ops = config.operations;
  // Capacity arriving
  const arrivingLines = s.linesOnOrder.filter((o) => o.arrives <= t);
  for (const o of arrivingLines) {
    if (mts) s.lines += o.count;
    else if (svc) s.automationLevel = clamp(s.automationLevel + 0.04 * o.count, 0, 0.4);
    else s.lines += o.count;
    notices.push({ period: t, title: 'New capacity commissioned', body: `${o.count} capacity block(s) ordered earlier are now operational.`, tone: 'positive', source: 'Operations' });
  }
  s.linesOnOrder = s.linesOnOrder.filter((o) => o.arrives > t);
  if (d.operations.capacityOrders > 0) {
    const lead = Math.max(1, Math.round(ops.lineLeadTimeQuarters * dp.lagMultiplier));
    s.linesOnOrder.push({ arrives: t + lead, count: d.operations.capacityOrders });
    traces.push({
      id: 'ops:capex-delay',
      domain: 'operations',
      kind: 'delay',
      title: 'Capacity investment takes time',
      detail: `The ${d.operations.capacityOrders} block(s) ordered now will become available in ${periodLabel(config, t + lead)}. You pay now; the capacity arrives later.`,
      severity: 'info',
    });
  }
  // Condition & breakdowns
  s.condition = clamp01(
    s.condition * (1 - ops.conditionDecay) + (1 - s.condition) * 0.6 * saturate(d.operations.maintenance, ops.maintenanceScale),
  );
  const breakdownP = clamp01(ops.baseBreakdownProbability * Math.exp(3.2 * (1 - s.condition)) * vol);
  const opsStream = stream(seed, t, 'operations');
  const breakdown = opsStream.chance(breakdownP);
  const availability = breakdown ? 1 - opsStream.uniform(0.15, 0.35) : 0.97;
  if (breakdown) {
    traces.push({
      id: 'ops:breakdown',
      domain: 'operations',
      kind: 'stochastic',
      title: 'Equipment breakdown reduced available capacity',
      detail: `Equipment condition is ${(s.condition * 100).toFixed(0)}%. At this condition the quarterly breakdown probability is about ${(breakdownP * 100).toFixed(0)}% — it rises steeply as condition falls (non-linear).`,
      severity: 'warning',
    });
  }
  s.processCapability = clamp01(
    s.processCapability * 0.97 + (1 - s.processCapability) * 0.35 * saturate(d.operations.processImprovement, ops.processCapabilityScale),
  );
  const performance = 0.9 + 0.08 * s.processCapability;
  const capacityUnits = mod('ops.capacity', s.lines * ops.unitsPerLinePerQuarter) * clamp(fx?.capacityFactor ?? 1, 0.5, 1.2);
  const effectiveCapacity = capacityUnits * availability * performance;

  const opsPool = s.pools.operations;
  const prevWorkload = opsPool.workload;
  opsPool.absenteeism = clamp(config.people.baseAbsenteeism + 0.08 * Math.max(0, opsPool.workload - 1.05) + 0.05 * (0.6 - opsPool.engagement), 0.01, 0.2);
  const standardHours = opsPool.headcount * config.people.hoursPerFtePerQuarter * (1 - opsPool.absenteeism);
  const automationFactor = 1 - s.automationLevel;

  let production = 0;
  let hoursRequired = 0;
  let hoursUsed = 0;
  let overtimeHours = 0;
  let utilisation = 0;
  let defectRate = 0;
  let subcontracted = 0;
  let fillRate = 1;
  const sold: Record<string, number> = {};
  const lost: Record<string, number> = {};
  const goodProduced: Record<string, number> = {};
  let materialsConsumedValue = 0;
  let capitalisedLabour = 0;
  let energyCost = 0;
  let unabsorbed = 0;
  let costOfSalesDirect = 0; // service/subscription
  let variableCost = 0;
  let subChurn = 0;
  let subNew = 0;
  const supplierQuality = sum(config.suppliers.map((x) => x.quality * d.supply.allocation[x.id])) || 0.9;
  const fatigue = (w: number) => (w > 1.1 ? Math.max(0.6, 1 - 0.5 * (w - 1.1)) : 1);
  const opsWage = opsPool.wagePerQuarter * wageMult;
  const wagePerHour = opsWage / config.people.hoursPerFtePerQuarter;
  const opsWageBill = opsPool.headcount * opsWage;

  if (mts) {
    const plan: Record<string, number> = {};
    for (const p of config.products) plan[p.id] = s.products.find((x) => x.id === p.id)!.active ? d.operations.production[p.id] : 0;
    const planTotal = sum(Object.values(plan));
    hoursRequired = sum(config.products.map((p) => (plan[p.id] * p.labourHoursPerUnit * automationFactor) / Math.max(0.2, productivity.operations)));
    const overtimeCap = standardHours * d.operations.overtimePolicy;
    const labourAvailable = (standardHours + overtimeCap) * fatigue(prevWorkload);
    const materialsAvail = s.materialsUnits + deliveredUnits;
    const kitsNeeded = sum(config.products.map((p) => plan[p.id] * (p.materialKits ?? 1)));
    const capFactor = planTotal > 0 ? effectiveCapacity / planTotal : 1;
    const matFactor = kitsNeeded > 0 ? materialsAvail / kitsNeeded : 1;
    const labFactor = hoursRequired > 0 ? labourAvailable / hoursRequired : 1;
    const scale = Math.min(1, capFactor, matFactor, labFactor);
    if (scale < 0.999 && planTotal > 0) {
      const binding = scale === capFactor ? 'plant capacity' : scale === matFactor ? 'materials availability' : 'labour hours';
      traces.push({
        id: 'ops:constraint',
        domain: 'operations',
        kind: 'constraint',
        title: `Production limited by ${binding}`,
        detail: `Only ${(scale * 100).toFixed(0)}% of the production plan could be made. Plant capacity covered ${(Math.min(9.99, capFactor) * 100).toFixed(0)}% of the plan, materials ${(Math.min(9.99, matFactor) * 100).toFixed(0)}% and labour ${(Math.min(9.99, labFactor) * 100).toFixed(0)}%.`,
        severity: scale < 0.85 ? 'warning' : 'watch',
      });
    }
    let kitsUsed = 0;
    for (const p of config.products) {
      const u = plan[p.id] * scale;
      production += u;
      kitsUsed += u * (p.materialKits ?? 1);
    }
    hoursUsed = hoursRequired * scale;
    overtimeHours = Math.max(0, hoursUsed - standardHours);
    opsPool.workload = standardHours > 0 ? hoursUsed / standardHours : 0;
    utilisation = capacityUnits > 0 ? production / (capacityUnits * 0.97) : 0;
    defectRate = clamp(
      mod(
        'ops.defectRate',
        ops.baseDefectRate *
          Math.exp(-1.5 * s.processCapability) *
          (1 + 3 * Math.max(0, utilisation - 0.88)) *
          (1.4 - 0.4 * opsPool.skill) *
          (1.3 - 0.3 * supplierQuality) *
          (opsPool.workload > 1.1 ? 1 + (opsPool.workload - 1.1) : 1),
      ),
      0.002,
      0.4,
    );
    if (utilisation > 0.9) {
      traces.push({
        id: 'ops:utilisation',
        domain: 'operations',
        kind: 'threshold',
        title: `Utilisation of ${(utilisation * 100).toFixed(0)}% pushed defect rates up`,
        detail: 'Above roughly 88–90% utilisation there is little slack for changeovers, maintenance and problem-solving, so quality deteriorates disproportionately.',
        severity: 'watch',
      });
    }
    // Materials consumption at weighted average cost
    const matValueAvail = s.balances.inventoryMaterials + purchasesValue;
    const avgKitCost = materialsAvail > 0 ? matValueAvail / materialsAvail : 0;
    materialsConsumedValue = Math.min(matValueAvail, kitsUsed * avgKitCost);
    s.materialsUnits = Math.max(0, materialsAvail - kitsUsed);
    // Labour: absorbed in proportion to hours used vs paid
    const paidStandardHours = opsPool.headcount * config.people.hoursPerFtePerQuarter;
    const usedStandard = Math.min(paidStandardHours, hoursUsed);
    capitalisedLabour = paidStandardHours > 0 ? opsWageBill * (usedStandard / paidStandardHours) + overtimeHours * wagePerHour * 1.5 : 0;
    unabsorbed = opsWageBill + overtimeHours * wagePerHour * 1.5 - capitalisedLabour;
    energyCost = production * mod('ops.energyCost', ops.energyCostPerUnit) * s.innovation.costFactor;
    const productionCost = materialsConsumedValue + capitalisedLabour + energyCost;
    // Allocate cost to products by standard cost weights
    const weights = config.products.map((p) => plan[p.id] * scale * ((p.materialKits ?? 1) + p.labourHoursPerUnit / 10));
    const wt = sum(weights) || 1;
    config.products.forEach((p, i) => {
      const made = plan[p.id] * scale;
      const good = made * (1 - defectRate);
      goodProduced[p.id] = good;
      s.finishedUnits[p.id] += good;
      s.finishedValue[p.id] += (productionCost * weights[i]) / wt;
    });
    // Sales from finished goods
    let soldTotal = 0;
    for (const p of config.products) {
      const avail = s.finishedUnits[p.id];
      const dem = playerDemand[p.id] ?? 0;
      const q = Math.min(avail, dem);
      sold[p.id] = q;
      lost[p.id] = dem - q;
      soldTotal += q;
    }
    fillRate = totalPlayerDemand > 0 ? soldTotal / totalPlayerDemand : 1;
    variableCost = soldTotal * ops.logisticsCostPerUnit * s.innovation.costFactor;
  } else if (svc) {
    // Hours needed to serve all demand
    hoursRequired = sum(config.products.map((p) => ((playerDemand[p.id] ?? 0) * p.labourHoursPerUnit * automationFactor) / Math.max(0.2, productivity.operations)));
    const overtimeCap = standardHours * d.operations.overtimePolicy;
    const hoursAvailable = (standardHours + overtimeCap) * fatigue(prevWorkload);
    const ownServeFrac = hoursRequired > 0 ? Math.min(1, hoursAvailable / hoursRequired) : 1;
    hoursUsed = hoursRequired * ownServeFrac;
    overtimeHours = Math.max(0, hoursUsed - standardHours);
    opsPool.workload = standardHours > 0 ? hoursUsed / standardHours : 0;
    const excess = totalPlayerDemand * (1 - ownServeFrac);
    subcontracted = Math.min(excess * d.operations.subcontractShare, subcontractCapacity);
    const servedFrac = totalPlayerDemand > 0 ? (totalPlayerDemand * ownServeFrac + subcontracted) / totalPlayerDemand : 1;
    let soldTotal = 0;
    for (const p of config.products) {
      const dem = playerDemand[p.id] ?? 0;
      sold[p.id] = dem * servedFrac;
      lost[p.id] = dem - sold[p.id];
      soldTotal += sold[p.id];
    }
    production = soldTotal;
    fillRate = servedFrac;
    utilisation = standardHours > 0 ? hoursUsed / standardHours : 0;
    defectRate = clamp(ops.baseDefectRate * Math.exp(-1.5 * s.processCapability) * (1 + 2.5 * Math.max(0, utilisation - 0.85)) * (1.4 - 0.4 * opsPool.skill), 0.002, 0.4);
    const subCost = subcontracted * subcontractCostPerUnit * (ops.subcontractPremium ?? 1.3);
    costOfSalesDirect = opsWageBill + overtimeHours * wagePerHour * 1.5 + subCost + (soldTotal * sum(config.products.map((p) => p.unitVariableCost)) / config.products.length) * s.innovation.costFactor;
    if (utilisation > 0.9)
      traces.push({
        id: 'ops:utilisation',
        domain: 'operations',
        kind: 'threshold',
        title: `Delivery teams at ${(utilisation * 100).toFixed(0)}% utilisation`,
        detail: 'Highly utilised consultants and service staff make more errors, have less time for clients and are more likely to leave.',
        severity: 'watch',
      });
    if (excess > 0.5 && subcontracted < excess * 0.999) {
      traces.push({
        id: 'ops:lost-demand',
        domain: 'operations',
        kind: 'constraint',
        title: 'Demand exceeded delivery capacity',
        detail: `${Math.round(excess - subcontracted).toLocaleString()} engagements could not be served by your staff or partners and were lost.`,
        severity: 'warning',
      });
    }
  } else {
    // Subscription
    const playerCustomersOpening = sum(Object.values(s.customersByProduct));
    const infraCap = mod('ops.capacity', s.lines * ops.unitsPerLinePerQuarter);
    let newTotal = 0;
    let churnTotal = 0;
    const custStream = stream(seed, t, 'customers');
    for (const p of config.products) {
      const ps = s.products.find((x) => x.id === p.id)!;
      const opening = s.customersByProduct[p.id];
      const priceChange = prev.products.find((x) => x.id === p.id)!.price > 0 ? ps.price / prev.products.find((x) => x.id === p.id)!.price - 1 : 0;
      const compAvg = sum(s.competitors.flatMap((c) => c.products.map((x) => x.price))) / Math.max(1, s.competitors.flatMap((c) => c.products).length);
      const baseChurn = mod('subscription.churn', config.subscription?.baseChurn ?? 0.05);
      const churn = ps.active
        ? clamp(
            baseChurn * Math.exp(-3 * (s.satisfaction - 0.65)) * (1 + 2 * Math.max(0, priceChange)) * Math.pow(ps.price / Math.max(1, compAvg), 0.5) * custStream.lognormalFactor(0.08 * vol),
            0.005,
            0.6,
          )
        : 0.35;
      const lostCust = opening * churn;
      const newCust = ps.active ? playerDemand[p.id] ?? 0 : 0;
      s.customersByProduct[p.id] = Math.max(0, opening - lostCust + newCust);
      sold[p.id] = (opening + s.customersByProduct[p.id]) / 2; // average customers billed
      lost[p.id] = 0;
      newTotal += newCust;
      churnTotal += lostCust;
      if (priceChange > 0.05 && opening > 0)
        traces.push({
          id: `market:price-churn:${p.id}`,
          domain: 'market',
          kind: 'feedback',
          title: `Price rise on ${p.name} increased churn`,
          detail: `A ${(priceChange * 100).toFixed(0)}% increase applies to existing customers immediately. Quarterly churn on this plan was ${(churn * 100).toFixed(1)}%.`,
          severity: 'watch',
        });
    }
    const closingCustomers = sum(Object.values(s.customersByProduct));
    s.customers = closingCustomers;
    const avgCustomers = (playerCustomersOpening + closingCustomers) / 2;
    const supportHoursPerCustomer = sum(config.products.map((p) => p.labourHoursPerUnit)) / config.products.length;
    hoursRequired = (avgCustomers * supportHoursPerCustomer * automationFactor) / Math.max(0.2, productivity.operations);
    const hoursAvailable = (standardHours * (1 + d.operations.overtimePolicy)) * fatigue(prevWorkload);
    hoursUsed = Math.min(hoursRequired, hoursAvailable);
    overtimeHours = Math.max(0, hoursUsed - standardHours);
    opsPool.workload = standardHours > 0 ? hoursUsed / standardHours : 0;
    const supportLevel = hoursRequired > 0 ? Math.min(1, hoursAvailable / hoursRequired) : 1;
    const infraFactor = closingCustomers <= infraCap ? 1 : Math.max(0.35, (infraCap / closingCustomers) ** 2);
    if (infraFactor < 1)
      traces.push({
        id: 'ops:infra',
        domain: 'operations',
        kind: 'constraint',
        title: 'Platform capacity exceeded',
        detail: `${Math.round(closingCustomers).toLocaleString()} customers on infrastructure sized for ${Math.round(infraCap).toLocaleString()}. Performance degrades sharply beyond capacity.`,
        severity: 'warning',
      });
    s.serviceLevel = clamp01(supportLevel * infraFactor * (1 - 0.35 * outageShare));
    utilisation = closingCustomers / Math.max(1, infraCap);
    production = newTotal;
    fillRate = 1;
    defectRate = clamp(ops.baseDefectRate * Math.exp(-1.5 * s.processCapability) * (1.4 - 0.4 * s.pools.rnd.skill), 0.002, 0.3);
    const hosting = avgCustomers * (config.suppliers.length ? hostingUnitCost : config.subscription?.hostingCostPerCustomer ?? 0) * s.innovation.costFactor;
    costOfSalesDirect = opsWageBill + overtimeHours * wagePerHour * 1.5 + hosting;
    subChurn = playerCustomersOpening > 0 ? churnTotal / playerCustomersOpening : 0;
    subNew = newTotal;
  }

  // ---- 9. Sales & customer outcomes ----------------------------------------
  const unitsSold = sum(Object.values(sold));
  const revenue = sum(config.products.map((p) => (sold[p.id] ?? 0) * s.products.find((x) => x.id === p.id)!.price * (sub ? 3 : 1)));
  const lostTotal = sum(Object.values(lost));
  if (lostTotal > 0.5 && mts) {
    traces.push({
      id: 'market:stockout',
      domain: 'market',
      kind: 'constraint',
      title: `Stock-outs: ${Math.round(lostTotal).toLocaleString()} units of demand went unserved`,
      detail: `Fill rate was ${(fillRate * 100).toFixed(1)}%. Lost sales are not recovered, and disappointed customers lower satisfaction, which weakens demand in later quarters (a delayed feedback).`,
      severity: fillRate < 0.9 ? 'warning' : 'watch',
    });
  }
  // allocate player sales and lost to segments proportionally
  for (const so of segOutcomes) {
    const frac = totalPlayerDemand > 0 ? so.playerDemand / totalPlayerDemand : 0;
    so.playerSales = sub ? so.playerDemand : unitsSold * frac;
    so.lostSales = sub ? 0 : lostTotal * frac;
  }
  // Competitor capacity limits and spillover
  for (const c of s.competitors) {
    const dem = compDemand[c.id];
    c.lastDemand = dem;
  }
  const compSales: Record<string, number> = {};
  for (const c of s.competitors) compSales[c.id] = sub ? compDemand[c.id] : Math.min(compDemand[c.id], c.capacity);
  if (sub) {
    for (const c of s.competitors) {
      c.customers = Math.max(0, c.customers * (1 - 0.6 * (config.subscription?.baseChurn ?? 0.04)) + compDemand[c.id]);
    }
  }
  // Shared market: competitors, then every human firm in firm-id order (the same sum in every world).
  const humanUnits = mkt
    ? Object.entries({ ...Object.fromEntries(Object.entries(mkt.rivalSales ?? {}).map(([f, r]) => [f, r.units])), [mkt.firm]: unitsSold })
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([, v]) => v)
    : [];
  const marketTotal = sub
    ? s.customers + sum(s.competitors.map((c) => c.customers))
    : mkt
      ? sum(s.competitors.map((c) => compSales[c.id])) + sum(humanUnits)
      : unitsSold + sum(Object.values(compSales));
  const playerVolume = sub ? s.customers : unitsSold;
  const marketShare = marketTotal > 0 ? playerVolume / marketTotal : 0;
  for (const c of s.competitors) c.lastShare = marketTotal > 0 ? (sub ? c.customers : compSales[c.id]) / marketTotal : 0;
  for (const so of segOutcomes) {
    const rivalSeg: Record<string, number> = {};
    for (const [firm, r] of Object.entries(mkt?.rivalSales ?? {})) rivalSeg[firm] = r.bySegment[so.segmentId] ?? 0;
    const segTotal = mkt
      ? sum(s.competitors.map((c) => so.shares[c.id] ?? 0)) +
        sum(
          Object.entries({ ...rivalSeg, [mkt.firm]: so.playerSales })
            .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
            .map(([, v]) => v),
        )
      : so.playerSales + sum(s.competitors.map((c) => so.shares[c.id] ?? 0));
    so.playerShare = segTotal > 0 ? so.playerSales / segTotal : 0;
    const shares: Record<string, number> = { player: so.playerShare };
    for (const c of s.competitors) shares[c.id] = segTotal > 0 ? (so.shares[c.id] ?? 0) / segTotal : 0;
    for (const [firm, v] of Object.entries(rivalSeg)) shares[firm] = segTotal > 0 ? v / segTotal : 0;
    so.shares = shares;
  }

  const escapedDefects = defectRate * 0.25;
  const quality = sum(s.products.filter((p) => p.active).map((p) => p.quality)) / Math.max(1, s.products.filter((p) => p.active).length);
  if (!sub) s.serviceLevel = clamp01(fillRate * (svc ? 1 - Math.max(0, utilisation - 0.9) : 1));
  const satTarget = 0.45 * (sub ? s.serviceLevel : fillRate) + 0.35 * quality * (1 - escapedDefects * 4) + 0.2 * s.serviceLevel;
  const prevSatisfaction = s.satisfaction;
  s.satisfaction = clamp01(0.6 * s.satisfaction + 0.4 * satTarget);
  if (s.satisfaction < prevSatisfaction - 0.03) {
    traces.push({
      id: 'market:satisfaction',
      domain: 'market',
      kind: 'feedback',
      title: 'Customer satisfaction fell',
      detail: `Satisfaction moved from ${(prevSatisfaction * 100).toFixed(0)} to ${(s.satisfaction * 100).toFixed(0)}. It responds to service level, quality and defects with a lag, and it feeds into next quarter's demand${sub ? ' and churn' : ''}.`,
      severity: 'watch',
    });
  }
  s.sustainability = clamp01(0.7 * s.sustainability + 0.3 * (sum(config.suppliers.map((x) => x.sustainability * d.supply.allocation[x.id])) || 0.5));

  // ---- 10. People outcomes --------------------------------------------------
  const peopleRecord = {} as PeriodRecord['people'];
  const peopleStream = stream(seed, t, 'people');
  const profitableLast = (prev.history[prev.history.length - 1]?.statements.income.netIncome ?? 0) > 0;
  let totalLeavers = 0;
  let totalHeadcount = 0;
  for (const k of POOLS) {
    const pool = s.pools[k];
    const workload = k === 'operations' ? pool.workload : k === 'sales' ? clamp(totalPlayerDemand / Math.max(1, (prev.history.at(-1)?.kpis.demand ?? totalPlayerDemand)), 0.7, 1.5) : 1;
    pool.workload = workload;
    const trainingEffect = saturate(d.people.trainingPerHead, config.people.trainingScale);
    pool.engagement = clamp(
      pool.engagement +
        0.25 * (d.people.wageIndex - 1) +
        0.05 * trainingEffect -
        0.6 * Math.max(0, workload - 1) ** 2 -
        1.5 * layoffShock +
        0.12 * (0.62 - pool.engagement) +
        (profitableLast ? 0.01 : -0.01) +
        mod(`people.engagement:${k}`, 0),
      0.05,
      0.98,
    );
    const rate = clamp(
      mod('people.turnover', config.people.baseTurnover) *
        Math.exp(2.2 * (0.62 - pool.engagement) + 3 * Math.max(0, 1 - d.people.wageIndex) + 1.5 * Math.max(0, workload - 1.05)) *
        peopleStream.lognormalFactor(0.15 * vol),
      0,
      0.35,
    );
    const leavers = pool.headcount * rate;
    if (pool.headcount - leavers > 0.5) pool.skill = clamp01((pool.headcount * pool.skill - leavers * Math.min(1, pool.skill + 0.05)) / (pool.headcount - leavers));
    pool.headcount = Math.max(0, pool.headcount - leavers);
    pool.leaversLastPeriod = leavers;
    pool.skill = clamp01(pool.skill + 0.04 * (1 - pool.skill) * (0.4 + trainingEffect));
    pool.wagePerQuarter = config.workforce[k].wagePerQuarter * s.economy.wageIndex;
    totalLeavers += leavers;
    totalHeadcount += pool.headcount + leavers;
    peopleRecord[k] = { headcount: pool.headcount, leavers, hires: arrivals[k], engagement: pool.engagement, skill: pool.skill, workload };
    if (rate > config.people.baseTurnover * 2.2 && pool.headcount > 2) {
      traces.push({
        id: `people:turnover:${k}`,
        domain: 'people',
        kind: 'feedback',
        title: `Turnover in ${k} reached ${(rate * 100).toFixed(1)}% this quarter`,
        detail: `Engagement ${(pool.engagement * 100).toFixed(0)}, workload ${(workload * 100).toFixed(0)}% of standard hours, pay index ${d.people.wageIndex.toFixed(2)}. Leavers tend to be experienced staff, so average skill falls and the remaining team's workload rises — a reinforcing loop.`,
        severity: 'warning',
      });
    }
  }
  const turnoverRate = totalHeadcount > 0 ? totalLeavers / totalHeadcount : 0;
  peopleCost.training = d.people.trainingPerHead * sum(POOLS.map((k) => s.pools[k].headcount));

  // ---- 11. Innovation ----------------------------------------------------------
  const inn = config.innovation;
  const capability = clamp01(s.pools.rnd.skill * saturate(s.pools.rnd.headcount, Math.max(1, config.workforce.rnd.headcount * 0.8)) * (0.6 + 0.6 * s.pools.rnd.engagement));
  const qualityGainArriving = s.innovation.qualityPipeline;
  for (const p of s.products) {
    p.quality = clamp01(p.quality * (1 - inn.qualityObsolescence) + qualityGainArriving * (1 - p.quality));
  }
  s.innovation.qualityPipeline = inn.incrementalMaxGain * saturate(d.innovation.incremental, inn.incrementalScale) * capability;
  if (d.innovation.incremental > 0) {
    traces.push({
      id: 'innovation:delay',
      domain: 'innovation',
      kind: 'delay',
      title: 'Product improvement arrives next quarter',
      detail: `This quarter's incremental R&D will lift product quality by about ${(s.innovation.qualityPipeline * 100).toFixed(1)}% of the remaining headroom next quarter. Without continued investment quality erodes by ${(inn.qualityObsolescence * 100).toFixed(1)}% a quarter as competitors improve.`,
      severity: 'info',
    });
  }
  if (d.innovation.exploration > 0 && !s.innovation.productReady) {
    s.innovation.explorationStock += d.innovation.exploration;
    s.innovation.explorationQuarters += 1;
    const progress = s.innovation.explorationStock / inn.explorationThreshold;
    if (progress >= 0.5) {
      const hazard = clamp01(inn.explorationHazard * capability * Math.min(1.5, progress));
      const success = stream(seed, t, 'exploration').chance(hazard);
      if (success) {
        s.innovation.productReady = true;
        if (inn.launchProductId) {
          notices.push({ period: t, title: 'Exploration succeeded', body: 'A new offering is ready to launch. You can launch it next quarter from the innovation panel.', tone: 'positive', source: 'Innovation' });
        } else {
          s.innovation.costFactor *= 0.92;
          s.innovation.launched = true;
          notices.push({ period: t, title: 'Process innovation succeeded', body: 'Exploration produced a process breakthrough that cuts variable costs by 8%.', tone: 'positive', source: 'Innovation' });
        }
      } else {
        traces.push({
          id: 'innovation:uncertain',
          domain: 'innovation',
          kind: 'stochastic',
          title: 'Exploration has not yet produced a result',
          detail: `Cumulative exploration investment is ${(progress * 100).toFixed(0)}% of the expected requirement. This quarter's chance of a breakthrough was about ${(hazard * 100).toFixed(0)}%. Spending does not guarantee success.`,
          severity: 'info',
        });
      }
    }
  }

  // ---- 12. Finance -----------------------------------------------------------
  const L = new Ledger(s.balances);
  const fin = config.finance;
  // Purchases on credit, then payments
  if (purchasesValue > 0) L.move('Materials purchased on credit', 'inventoryMaterials', 'payables', purchasesValue);
  const openingAP = -prev.balances.payables;
  const targetAP = (purchasesValue * d.finance.payablesDays) / DAYS;
  const paidSuppliers = Math.max(0, openingAP + purchasesValue - targetAP);
  L.move('Paid to suppliers', 'payables', 'cash', paidSuppliers, 'operating', 'Paid to suppliers');

  if (mts) {
    L.move('Materials issued to production', 'inventoryFinished', 'inventoryMaterials', materialsConsumedValue);
    L.move('Production wages & energy (capitalised)', 'inventoryFinished', 'cash', capitalisedLabour + energyCost, 'operating', 'Wages, salaries & energy');
    L.move('Idle production capacity', 'unabsorbedLabour', 'cash', unabsorbed, 'operating', 'Wages, salaries & energy');
    // COGS
    let cogs = 0;
    for (const p of config.products) {
      const units = s.finishedUnits[p.id];
      const avgCost = units > 0 ? s.finishedValue[p.id] / units : 0;
      const c = (sold[p.id] ?? 0) * avgCost;
      cogs += c;
      s.finishedUnits[p.id] = Math.max(0, units - (sold[p.id] ?? 0));
      s.finishedValue[p.id] = Math.max(0, s.finishedValue[p.id] - c);
    }
    L.move('Cost of goods sold', 'cogs', 'inventoryFinished', cogs);
    // Reconcile rounding drift between per-product values and ledger
    const drift = sum(Object.values(s.finishedValue)) - L.balances.inventoryFinished;
    if (Math.abs(drift) > 1e-6) L.move('Inventory valuation rounding', drift > 0 ? 'inventoryFinished' : 'cogs', drift > 0 ? 'cogs' : 'inventoryFinished', Math.abs(drift));
    const invValue = L.balances.inventoryFinished + L.balances.inventoryMaterials;
    const holding = invValue * ops.holdingCostRate;
    L.move('Inventory holding & warehousing', 'operatingOverhead', 'cash', holding, 'operating', 'Operating overheads');
    if (holding > revenue * 0.03 && revenue > 0)
      traces.push({
        id: 'finance:holding',
        domain: 'finance',
        kind: 'feedback',
        title: 'Inventory is tying up cash',
        detail: `Holding costs reached ${fmt(holding)} this quarter on ${fmt(invValue)} of inventory. Inventory protects service but consumes working capital.`,
        severity: 'watch',
      });
  } else {
    L.move('Delivery staff & direct costs', 'cogs', 'cash', costOfSalesDirect, 'operating', 'Wages, salaries & energy');
  }
  // Revenue on credit and collections
  L.move('Sales invoiced', 'receivables', 'revenue', revenue);
  const stress = s.economy.demandIndex < 0.95 ? 1.15 : 1;
  const dso = d.commercial.creditTermsDays * stress * mod('finance.collectionDelay', 1);
  const targetAR = (revenue * dso) / DAYS;
  const collected = Math.max(0, L.balances.receivables - targetAR);
  L.move('Collected from customers', 'cash', 'receivables', collected, 'operating', 'Collected from customers');

  L.move('Marketing', 'marketing', 'cash', marketingTotal, 'operating', 'Marketing & sales');
  const salesWages = s.pools.sales.headcount * s.pools.sales.wagePerQuarter * d.people.wageIndex;
  L.move('Sales salaries, channel programmes & logistics', 'salesCost', 'cash', salesWages + d.commercial.channelInvestment + variableCost, 'operating', 'Marketing & sales');
  const rndWages = s.pools.rnd.headcount * s.pools.rnd.wagePerQuarter * d.people.wageIndex;
  L.move('R&D salaries & programmes', 'rnd', 'cash', rndWages + d.innovation.incremental + d.innovation.exploration, 'operating', 'Research & development');
  L.move('Training, recruitment & severance', 'people', 'cash', peopleCost.training + peopleCost.recruitment + peopleCost.severance, 'operating', 'People programmes');
  L.move(
    'Maintenance, process improvement & fixed overheads',
    'operatingOverhead',
    'cash',
    d.operations.maintenance + d.operations.processImprovement + mod('ops.fixedOverhead', ops.fixedOverheadPerQuarter),
    'operating',
    'Operating overheads',
  );
  const supportWages = sub ? 0 : s.pools.support.headcount * s.pools.support.wagePerQuarter * d.people.wageIndex;
  const supportForSub = sub ? s.pools.support.headcount * s.pools.support.wagePerQuarter * d.people.wageIndex : 0;
  L.move('Administration & support', 'admin', 'cash', mod('finance.adminCost', fin.adminCostPerQuarter) + supportWages + supportForSub, 'operating', 'Administration');
  // Capex
  const capex = d.operations.capacityOrders * ops.lineCapex;
  L.move('Capacity investment', 'ppeGross', 'cash', capex, 'investing', 'Capital expenditure');
  // Strategic programmes (capstone): capital spend, operating spend and write-offs
  if (prog) {
    L.move('Strategic programme capital expenditure', 'ppeGross', 'cash', prog.capex, 'investing', 'Capital expenditure');
    const opexLabels = { rnd: 'Programme spend: R&D', people: 'Programme spend: people', operatingOverhead: 'Programme spend: operations', admin: 'Programme spend: systems & change', marketing: 'Programme spend: marketing' } as const;
    for (const [acct, amt] of Object.entries(prog.opex) as [keyof typeof opexLabels, number][]) L.move(opexLabels[acct], acct, 'cash', amt ?? 0, 'operating', 'Strategic programmes');
    // Non-cash: reported with depreciation ("depreciation and impairment") so the indirect cash flow adds it back.
    L.move('Impairment of cancelled programme assets', 'depreciation', 'ppeGross', prog.impairment);
  }
  // Depreciation (assets under construction are not depreciated until commissioned)
  const auc = prog ? Math.max(0, prog.assetsUnderConstruction) : 0;
  const netBook = L.balances.ppeGross + L.balances.accumDepreciation - auc;
  const dep = Math.min(Math.max(0, netBook), Math.max(0, L.balances.ppeGross - auc) / (ops.depreciationYears * 4));
  L.move('Depreciation', 'depreciation', 'accumDepreciation', dep);
  // Interest on opening balances
  const rate = s.economy.interestRate;
  const interest =
    (-prev.balances.termDebt * (rate + fin.termSpread) + -prev.balances.revolver * (rate + fin.revolverSpread) + -prev.balances.emergencyLoan * fin.emergencyRate) / 4;
  L.move('Interest', 'interest', 'cash', interest, 'operating', 'Interest paid');

  // Term debt maturities (debt schedule only): repaid from cash before any new borrowing, so a
  // maturity wall becomes a cash call that the revolver and then the emergency bridge must cover.
  const debtNow = s.debt;
  const debtLog = debtNow ? { matured: [] as { id: string; label: string; amount: number }[], drawn: null as { id: string; amount: number; maturesAt: number } | null, repaid: [] as { id: string; amount: number }[] } : null;
  if (debtNow && debtLog) {
    for (const tr of debtNow.tranches.filter((x) => x.maturesAt <= t)) {
      L.move(`Term debt matured (${tr.label})`, 'termDebt', 'cash', tr.principal, 'financing', 'Term debt repaid at maturity');
      debtLog.matured.push({ id: tr.id, label: tr.label, amount: tr.principal });
    }
    debtNow.tranches = debtNow.tranches.filter((x) => x.maturesAt > t);
    if (debtLog.matured.length) {
      const total = sum(debtLog.matured.map((x) => x.amount));
      notices.push({ period: t, title: 'Term debt matured', body: `${fmt(total)} of term debt fell due and was repaid from cash. Draw new term debt to refinance, if the bank's limit allows; otherwise the revolver covers any shortfall.`, tone: 'warning', source: 'Finance' });
    }
  }

  // Financing decisions
  const trailingEbitda = sum(s.history.slice(-3).map((h) => h.statements.income.ebitda));
  const annualisedEbitda = s.history.length ? (trailingEbitda / Math.min(3, s.history.length)) * 4 : fin.openingCash * 0.4;
  if (d.finance.termDebtChange > 0) {
    const maxDebt = Math.max(0, fin.maxDebtToEbitda * annualisedEbitda);
    const headroom = Math.max(0, maxDebt + L.balances.termDebt);
    const approved = Math.min(d.finance.termDebtChange, headroom);
    L.move('Term debt drawn', 'cash', 'termDebt', approved, 'financing', 'Term debt drawn');
    if (debtNow && debtLog && approved > 0) {
      const id = `T${debtNow.nextSeq++}`;
      const maturesAt = t + Math.max(1, Math.round(fin.debtSchedule!.newDrawTermQuarters));
      debtNow.tranches.push({ id, label: `Drawn ${periodLabel(config, t)}`, principal: approved, maturesAt, drawnAt: t });
      debtLog.drawn = { id, amount: approved, maturesAt };
    }
    if (approved < d.finance.termDebtChange - 1) {
      notices.push({
        period: t,
        title: 'Bank limited your borrowing',
        body: `You requested ${fmt(d.finance.termDebtChange)}; the bank approved ${fmt(approved)} based on a maximum of ${fin.maxDebtToEbitda}x trailing EBITDA.`,
        tone: 'warning',
        source: 'Finance',
      });
    }
  } else if (d.finance.termDebtChange < 0) {
    const repay = Math.min(-d.finance.termDebtChange, -L.balances.termDebt, Math.max(0, L.balances.cash - fin.minimumCash));
    L.move('Term debt repaid', 'termDebt', 'cash', repay, 'financing', 'Term debt repaid');
    if (debtNow && debtLog) {
      // Voluntary repayment retires the earliest-maturing tranches first.
      let left = repay;
      for (const tr of [...debtNow.tranches].sort((a, b) => a.maturesAt - b.maturesAt || a.id.localeCompare(b.id))) {
        if (left <= 0) break;
        const x = Math.min(left, tr.principal);
        tr.principal -= x;
        left -= x;
        if (x > 0) debtLog.repaid.push({ id: tr.id, amount: x });
      }
      debtNow.tranches = debtNow.tranches.filter((x) => x.principal > 1e-6);
    }
  }
  if (d.finance.equityIssue > 0) {
    L.move('Equity issued (net of 4% costs)', 'cash', 'shareCapital', d.finance.equityIssue * 0.96, 'financing', 'Equity issued');
  }

  // Tax (with loss carry-forward)
  const pbt = -L.activity('revenue') - (['cogs', 'unabsorbedLabour', 'marketing', 'salesCost', 'rnd', 'people', 'operatingOverhead', 'admin', 'depreciation', 'interest'] as const).reduce(
    (a, k) => a + L.activity(k),
    0,
  );
  let tax = 0;
  if (pbt > 0) {
    const use = Math.min(pbt, s.taxLossCarryForward);
    s.taxLossCarryForward -= use;
    tax = (pbt - use) * fin.taxRate;
  } else {
    s.taxLossCarryForward += -pbt;
  }
  L.move('Corporation tax', 'tax', 'cash', tax, 'operating', 'Tax paid');

  // Dividends: board approves only from positive retained earnings and adequate cash
  let dividend = 0;
  if (d.finance.dividend > 0) {
    const reAfter = -(L.balances.retainedEarnings) + (pbt - tax);
    dividend = Math.max(0, Math.min(d.finance.dividend, reAfter, L.balances.cash - fin.minimumCash));
    L.move('Dividends paid', 'retainedEarnings', 'cash', dividend, 'financing', 'Dividends paid');
    if (dividend < d.finance.dividend - 1)
      notices.push({ period: t, title: 'Dividend reduced by the board', body: `Only ${fmt(dividend)} could be paid without breaching minimum cash or distributing more than retained earnings.`, tone: 'warning', source: 'Finance' });
  }

  // Liquidity management: revolver, then emergency bridge
  if (L.balances.cash < fin.minimumCash) {
    const need = fin.minimumCash - L.balances.cash;
    // Repay nothing; draw revolver up to limit
    const headroom = Math.max(0, mod('finance.revolverLimit', fin.revolverLimit) + L.balances.revolver);
    const draw = Math.min(need, headroom);
    L.move('Revolver drawn', 'cash', 'revolver', draw, 'financing', 'Revolver drawn');
    if (draw > 0)
      traces.push({
        id: 'finance:revolver',
        domain: 'finance',
        kind: 'constraint',
        title: `Drew ${fmt(draw)} on the revolving credit facility`,
        detail: `Cash would otherwise have fallen below the ${fmt(fin.minimumCash)} operating minimum. Revolver interest is ${(((rate + fin.revolverSpread) * 100)).toFixed(1)}% a year.`,
        severity: 'watch',
      });
    if (L.balances.cash < 0) {
      const bridge = -L.balances.cash + fin.minimumCash * 0.25;
      L.move('Emergency bridge loan', 'cash', 'emergencyLoan', bridge, 'financing', 'Emergency loan drawn');
      s.consecutiveEmergency += 1;
      traces.push({
        id: 'finance:emergency',
        domain: 'finance',
        kind: 'threshold',
        title: 'Liquidity crisis: emergency financing required',
        detail: `The credit facility was exhausted. An emergency bridge loan of ${fmt(bridge)} at ${(fin.emergencyRate * 100).toFixed(0)}% a year was arranged. Two consecutive quarters of emergency funding will put the company into administration.`,
        severity: 'critical',
      });
      notices.push({ period: t, title: 'Liquidity crisis', body: 'The company ran out of committed credit and needed emergency funding.', tone: 'critical', source: 'Finance' });
    } else {
      s.consecutiveEmergency = 0;
    }
  } else {
    s.consecutiveEmergency = 0;
    let surplus = L.balances.cash - fin.minimumCash * 1.5;
    if (surplus > 0 && L.balances.emergencyLoan < 0) {
      const r = Math.min(surplus, -L.balances.emergencyLoan);
      L.move('Emergency loan repaid', 'emergencyLoan', 'cash', r, 'financing', 'Emergency loan repaid');
      surplus -= r;
    }
    if (surplus > 0 && L.balances.revolver < 0) {
      const r = Math.min(surplus, -L.balances.revolver);
      L.move('Revolver repaid', 'revolver', 'cash', r, 'financing', 'Revolver repaid');
    }
  }

  const { statements, closing } = closePeriod(L, dividend);
  s.balances = closing;
  const inc = statements.income;
  if (inc.netIncome > 0 && statements.cashFlow.netChange < 0 && statements.cashFlow.operating < inc.netIncome * 0.5) {
    traces.push({
      id: 'finance:profit-not-cash',
      domain: 'finance',
      kind: 'feedback',
      title: 'Profitable, but cash went down',
      detail: `Net income was ${fmt(inc.netIncome)} but operating cash flow was ${fmt(statements.cashFlow.operating)}. Working capital absorbed cash: receivables ${fmt(-statements.cashFlow.changeReceivables)}, inventory ${fmt(-statements.cashFlow.changeInventory)}, payables ${fmt(statements.cashFlow.changePayables)}.`,
      severity: 'warning',
    });
  }

  // ---- 13. KPIs ---------------------------------------------------------------
  const bs = statements.balance;
  const ebitdaQ = inc.ebitda;
  const debt = bs.termDebt + bs.revolver + bs.emergencyLoan;
  const plannedPerWeek = mts ? Math.max(1, plannedKits / WEEKS) : 1;
  const salesPerWeek = Math.max(1e-6, unitsSold / WEEKS);
  const capitalEmployed = Math.max(1, bs.totalAssets - bs.payables);
  const nopat = inc.ebit * (1 - fin.taxRate);
  const dsoActual = revenue > 0 ? (bs.receivables / revenue) * DAYS : 0;
  const dio = inc.costOfSales > 0 ? ((bs.inventoryFinished + bs.inventoryMaterials) / inc.costOfSales) * DAYS : 0;
  const dpo = purchasesValue > 0 ? (bs.payables / purchasesValue) * DAYS : 0;
  const kpis: PeriodKpis = {
    revenue,
    netIncome: inc.netIncome,
    ebitda: ebitdaQ,
    cash: bs.cash,
    marketShare,
    unitsSold: sub ? subNew : unitsSold,
    demand: totalPlayerDemand,
    fillRate,
    serviceLevel: s.serviceLevel,
    utilisation,
    defectRate,
    satisfaction: s.satisfaction,
    engagement: sum(POOLS.map((k) => s.pools[k].engagement * s.pools[k].headcount)) / Math.max(1, sum(POOLS.map((k) => s.pools[k].headcount))),
    turnoverRate,
    grossMargin: revenue > 0 ? inc.grossProfit / revenue : 0,
    inventoryCoverageWeeks: mts ? sum(Object.values(s.finishedUnits)) / salesPerWeek : 0,
    materialsCoverageWeeks: mts ? s.materialsUnits / plannedPerWeek : 0,
    supplierReliabilityMin: worstReliability,
    supplierConcentration: concentration,
    debtToEbitda: ebitdaQ > 0 ? debt / (ebitdaQ * 4) : debt > 0 ? 99 : 0,
    interestCover: inc.interest > 0 ? inc.ebit / inc.interest : 99,
    currentRatio: bs.currentLiabilities > 0 ? bs.currentAssets / bs.currentLiabilities : 99,
    cashConversionDays: dsoActual + dio - dpo,
    customers: sub ? s.customers : undefined,
    churn: sub ? subChurn : undefined,
    innovationProgress: s.innovation.productReady ? 1 : Math.min(1, s.innovation.explorationStock / inn.explorationThreshold),
    capability,
    sustainability: s.sustainability,
    economicProfit: nopat - capitalEmployed * capitalChargeRate(config),
  };

  const market: PeriodRecord['market'] = mkt
    ? {
        firm: mkt.firm,
        offer: offer!,
        sales: { units: unitsSold, bySegment: Object.fromEntries(segOutcomes.map((so) => [so.segmentId, so.playerSales])) },
        rivals: [...mkt.rivals]
          .sort((a, b) => (a.firm < b.firm ? -1 : 1))
          .map((r) => {
            const noise = stream(seed, t, `intel:${r.firm}`).normal(0, dp.estimateNoise);
            const units = mkt.rivalSales?.[r.firm]?.units ?? 0;
            return { firm: r.firm, name: r.name, avgPrice: r.avgPrice, shareEstimate: clamp01((marketTotal > 0 ? units / marketTotal : 0) * (1 + noise)) };
          }),
      }
    : undefined;
  const competitorView = s.competitors.map((c) => {
    const noise = stream(seed, t, `intel:${c.id}`).normal(0, dp.estimateNoise);
    return {
      id: c.id,
      name: c.name,
      avgPrice: sum(c.products.map((p) => p.price)) / c.products.length,
      shareEstimate: clamp01(c.lastShare * (1 + noise)),
      posture: c.postureNote,
    };
  });

  const record: PeriodRecord = {
    period: t,
    label: periodLabel(config, t),
    decisions: d,
    statements,
    kpis,
    segments: segOutcomes,
    products: s.products.map((p) => ({
      id: p.id,
      name: p.name,
      price: p.price,
      demand: playerDemand[p.id] ?? 0,
      sold: sold[p.id] ?? 0,
      lost: lost[p.id] ?? 0,
      quality: p.quality,
      awareness: sum(config.segments.map((g) => (p.awareness[g.id] ?? 0) * g.potential)) / Math.max(1, sum(config.segments.map((g) => g.potential))),
    })),
    traces,
    notices,
    events: fired.map((e) => e.eventId),
    injected: opts.injectEvents ?? [],
    competitorView,
    ...(market ? { market } : {}),
    ...(debtNow && debtLog ? { debt: { ...debtLog, closing: debtNow.tranches.map((x) => ({ ...x })) } } : {}),
    operations: {
      capacityUnits,
      effectiveCapacity,
      production,
      breakdown,
      oee: availability * performance * (1 - defectRate),
      materialsAvailable: s.materialsUnits,
      finishedOpening: sum(Object.values(prev.finishedUnits)),
      finishedClosing: sum(Object.values(s.finishedUnits)),
      subcontracted,
      hoursRequired,
      hoursAvailable: standardHours,
    },
    supply: supplyRecords,
    people: peopleRecord,
  };
  s.history.push(record);
  s.lastDecisions = d;
  s.lastMetrics = computeCoreMetrics(s, record);

  if (s.consecutiveEmergency >= 2) {
    s.status = 'insolvent';
    record.notices.push({
      period: t,
      title: 'The company has entered administration',
      body: 'Two consecutive quarters of emergency funding exhausted lender patience. The simulation ends here; use the replay and counterfactual tools to examine how the liquidity crisis developed.',
      tone: 'critical',
      source: 'Finance',
    });
  } else if (t >= s.totalPeriods) {
    s.status = 'completed';
  }
  return s;
}

/** Flat metric map used by event conditions, assessment and STUDIO. */
export function computeCoreMetrics(s: CoreState, r: PeriodRecord): Record<string, number> {
  const k = r.kpis;
  return {
    period: r.period,
    'finance.cash': k.cash,
    'finance.netIncome': k.netIncome,
    'finance.revenue': k.revenue,
    'finance.ebitda': k.ebitda,
    'finance.revolverUsed': r.statements.balance.revolver,
    'finance.debtToEbitda': k.debtToEbitda,
    'finance.currentRatio': k.currentRatio,
    'finance.grossMargin': k.grossMargin,
    'market.share': k.marketShare,
    'market.fillRate': k.fillRate,
    'market.satisfaction': k.satisfaction,
    'market.demand': k.demand,
    'ops.utilisation': k.utilisation,
    'ops.defectRate': k.defectRate,
    'ops.condition': s.condition,
    'ops.serviceLevel': k.serviceLevel,
    'supply.reliabilityMin': k.supplierReliabilityMin,
    'supply.coverageWeeks': k.materialsCoverageWeeks,
    'supply.concentration': k.supplierConcentration,
    'inventory.coverageWeeks': k.inventoryCoverageWeeks,
    'people.engagement': k.engagement,
    'people.turnover': k.turnoverRate,
    'people.workload': s.pools.operations.workload,
    'innovation.progress': k.innovationProgress,
    'customers.total': k.customers ?? 0,
    'customers.churn': k.churn ?? 0,
    'economy.demandIndex': s.economy.demandIndex,
    'economy.commodityIndex': s.economy.commodityIndex,
  };
}

/** Metrics available to event conditions (for STUDIO validation). */
export const CORE_METRIC_KEYS = [
  'period',
  'finance.cash',
  'finance.netIncome',
  'finance.revenue',
  'finance.ebitda',
  'finance.revolverUsed',
  'finance.debtToEbitda',
  'finance.currentRatio',
  'finance.grossMargin',
  'market.share',
  'market.fillRate',
  'market.satisfaction',
  'market.demand',
  'ops.utilisation',
  'ops.defectRate',
  'ops.condition',
  'ops.serviceLevel',
  'supply.reliabilityMin',
  'supply.coverageWeeks',
  'supply.concentration',
  'inventory.coverageWeeks',
  'people.engagement',
  'people.turnover',
  'people.workload',
  'innovation.progress',
  'customers.total',
  'customers.churn',
  'economy.demandIndex',
  'economy.commodityIndex',
] as const;

/** Modifier targets recognised by the CORE engine (for STUDIO validation). Patterns use <id>. */
export const CORE_MODIFIER_TARGETS = [
  'economy.demandIndex',
  'economy.commodityIndex',
  'economy.interestRate',
  'economy.wageInflation',
  'demand.all',
  'demand.segment:<segmentId>',
  'marketing.adScale:<segmentId>',
  'supplier:<supplierId>.reliability',
  'supplier:<supplierId>.capacity',
  'supplier:<supplierId>.price',
  'supplier:region:<region>.reliability',
  'ops.capacity',
  'ops.defectRate',
  'ops.energyCost',
  'ops.fixedOverhead',
  'people.turnover',
  'people.engagement:<pool>',
  'subscription.churn',
  'finance.collectionDelay',
  'finance.revolverLimit',
  'finance.adminCost',
] as const;
