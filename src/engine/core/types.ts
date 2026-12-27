/**
 * PRAXIS CORE — enterprise management laboratory types.
 *
 * Time step: one quarter (13 weeks). All money values are in the scenario's
 * currency (major units). All rates are per quarter unless stated otherwise.
 */
import type { EventDefinition, EventState } from '../kernel/events';
import type { Balances, Statements } from '../kernel/ledger';
import type { Difficulty, MechanismTrace, Notice } from '../kernel/types';

/**
 * Structural business archetype. Industries are not reskins: the archetype
 * determines how demand becomes revenue, what constrains output and which
 * decisions exist.
 *
 *  - make_to_stock: physical products, finished-goods inventory, materials
 *    from suppliers with lead times, plant capacity in units.
 *  - capacity_service: services delivered by people; no finished inventory;
 *    capacity is delivery hours; unserved demand is lost; subcontractors
 *    supply flexible (expensive) capacity.
 *  - subscription: recurring revenue from a customer base; acquisition via
 *    marketing and sales; churn driven by satisfaction and service level;
 *    capacity is support staff and infrastructure.
 */
export type Archetype = 'make_to_stock' | 'capacity_service' | 'subscription';

export interface SegmentConfig {
  id: string;
  name: string;
  description: string;
  /** Potential category volume per quarter (units / engagements / prospects). */
  potential: number;
  /** Quarterly growth of potential (e.g. 0.01 = 1%/qtr). */
  growth: number;
  /** Seasonality multipliers for quarters 1..4 of the year. */
  seasonality: [number, number, number, number];
  referencePrice: number;
  /** Logit utility weights. */
  wPrice: number; // negative, applied to ln(price/ref)
  wQuality: number;
  wAwareness: number;
  wReach: number;
  wService: number;
  wSustainability: number;
  /** Sensitivity to credit terms (B2B segments). Applied to (termsDays-30)/30. */
  wCreditTerms: number;
  /** Utility of not buying from anyone (market expansion / contraction). */
  outsideUtility: number;
  /** Advertising response scale (spend at which ~63% of unaware become aware). */
  adScale: number;
  /** Quarterly awareness decay (forgetting). */
  awarenessDecay: number;
  /** Demand noise (lognormal sigma), scaled by difficulty volatility. */
  noise: number;
}

export interface ProductConfig {
  id: string;
  name: string;
  /** Fit with each segment (0..1). */
  fit: Record<string, number>;
  basePrice: number;
  /** Design quality 0..1 (R&D lifts it). */
  quality: number;
  /** Materials per unit (make_to_stock) or variable delivery cost per unit (others). */
  unitVariableCost: number;
  /** Labour hours per unit (make_to_stock: production; service: delivery hours per engagement; subscription: support hours per customer). */
  labourHoursPerUnit: number;
  initialAwareness: Record<string, number>;
  /** make_to_stock: material kits consumed per unit produced. */
  materialKits?: number;
  /** subscription: opening customers on this plan. */
  openingCustomers?: number;
  /** Not available until launched via innovation pipeline. */
  locked?: boolean;
}

export interface CompetitorConfig {
  id: string;
  name: string;
  archetype: 'cost_leader' | 'differentiator' | 'aggressive_follower' | 'niche_specialist';
  description: string;
  products: {
    id: string;
    name: string;
    fit: Record<string, number>;
    price: number;
    quality: number;
    awareness: Record<string, number>;
  }[];
  reach: number;
  service: number;
  sustainability: number;
  /** Units/quarter they can supply (Infinity for unconstrained). */
  capacity: number;
  /** Desired overall share; drives reactions. */
  targetShare: number;
  priceResponsiveness: number;
  marketingResponsiveness: number;
  qualityDrift: number;
}

export interface SupplierConfig {
  id: string;
  name: string;
  region: string;
  unitCost: number;
  /** Probability of a clean quarter (no disruption). */
  reliability: number;
  leadTimeWeeks: number;
  capacity: number;
  quality: number; // 0..1, affects defect rate
  sustainability: number; // 0..1
  relationship: number; // 0..1 initial
  description: string;
}

export type WorkforcePool = 'operations' | 'sales' | 'rnd' | 'support';

export interface PoolConfig {
  headcount: number;
  wagePerQuarter: number;
  skill: number;
  engagement: number;
}

export interface CoreConfig {
  archetype: Archetype;
  industry: string;
  companyName: string;
  currency: string;
  currencySymbol: string;
  region: string;
  startYear: number;
  startQuarter: 1 | 2 | 3 | 4;
  periods: number;
  segments: SegmentConfig[];
  products: ProductConfig[];
  competitors: CompetitorConfig[];
  suppliers: SupplierConfig[];
  workforce: Record<WorkforcePool, PoolConfig>;
  operations: {
    /** make_to_stock: production lines. */
    lines: number;
    unitsPerLinePerQuarter: number;
    /** Capex per additional line (make_to_stock) / per capacity block (others). */
    lineCapex: number;
    lineLeadTimeQuarters: number;
    /** Machine/infrastructure condition 0..1. */
    condition: number;
    conditionDecay: number;
    maintenanceScale: number;
    baseBreakdownProbability: number;
    baseDefectRate: number;
    processCapabilityScale: number;
    fixedOverheadPerQuarter: number;
    holdingCostRate: number; // per quarter on inventory value
    logisticsCostPerUnit: number;
    energyCostPerUnit: number;
    /** subscription: infrastructure capacity in customers. */
    infrastructureCapacity?: number;
    /** capacity_service: subcontractor capacity premium (x wage-equivalent). */
    subcontractPremium?: number;
    depreciationYears: number;
  };
  people: {
    hoursPerFtePerQuarter: number;
    recruitmentCostPerHire: number;
    severanceQuarters: number;
    baseTurnover: number; // quarterly
    baseAbsenteeism: number;
    hireLagQuarters: number;
    trainingScale: number;
  };
  innovation: {
    incrementalScale: number;
    incrementalMaxGain: number;
    explorationThreshold: number;
    explorationHazard: number;
    launchProductId?: string;
    qualityObsolescence: number;
  };
  finance: {
    openingCash: number;
    openingReceivables: number;
    openingPayables: number;
    openingPpeGross: number;
    openingAccumDepreciation: number;
    openingTermDebt: number;
    shareCapital: number;
    openingMaterialsUnits: number;
    openingFinishedUnits: number;
    baseInterestRate: number; // annual
    termSpread: number; // annual
    revolverSpread: number; // annual
    revolverLimit: number;
    emergencyRate: number; // annual
    minimumCash: number;
    taxRate: number;
    maxDebtToEbitda: number;
    adminCostPerQuarter: number;
    /**
     * Capital charge per quarter on capital employed, used for economic
     * profit: the board's required return on capital. Defaults to
     * DEFAULT_CAPITAL_CHARGE_PER_QUARTER (2.5%, i.e. 10% a year charged
     * simply). A scenario assumption, not an estimate of any real firm's WACC.
     */
    capitalChargePerQuarter?: number;
    /**
     * Term debt maturities (G-05). Absent: term debt is a single balance, as in
     * every scenario version published before this field existed. Present: the
     * opening term debt is these tranches (they must sum to openingTermDebt);
     * each is repaid from cash in the quarter it matures, and new draws become
     * tranches maturing `newDrawTermQuarters` later.
     */
    debtSchedule?: DebtScheduleConfig;
  };
  /** subscription: base quarterly churn and recurring price unit. */
  subscription?: {
    openingCustomers: number;
    baseChurn: number;
    hostingCostPerCustomer: number;
  };
  economy: {
    demandIndex: number;
    commodityIndex: number;
    commodityVolatility: number;
    wageInflation: number; // quarterly
  };
  events: EventDefinition[];
  /** Opening decisions offered to participants (steady-state plan). */
  initialDecisions?: CoreDecisions;
}

// ---------------------------------------------------------------------------
// Decisions
// ---------------------------------------------------------------------------

export interface CoreDecisions {
  commercial: {
    products: Record<string, { price: number; marketing: number; active: boolean }>;
    /** Credit terms offered to customers, days (30..90). */
    creditTermsDays: number;
    /** Spend on distribution partners / channel programmes. */
    channelInvestment: number;
  };
  operations: {
    /** make_to_stock: production plan per product (units). */
    production: Record<string, number>;
    /** Number of additional lines / capacity blocks ordered this quarter. */
    capacityOrders: number;
    maintenance: number;
    processImprovement: number;
    /** Max overtime as share of standard hours (0..0.25). */
    overtimePolicy: number;
    /** capacity_service: share of excess demand to subcontract (0..1). */
    subcontractShare: number;
  };
  supply: {
    /** Order allocation share per supplier (normalised). */
    allocation: Record<string, number>;
    /** Target materials safety stock in weeks of planned production. */
    safetyStockWeeks: number;
    /** Fixed-price annual contract vs spot purchasing. */
    contract: 'spot' | 'fixed';
  };
  people: {
    /** Positive = hires (arrive after lag), negative = redundancies (immediate). */
    hires: Record<WorkforcePool, number>;
    /** Pay relative to market (1.0 = market). */
    wageIndex: number;
    trainingPerHead: number;
  };
  innovation: {
    incremental: number;
    exploration: number;
    /** Launch an available new product this quarter. */
    launch: boolean;
  };
  finance: {
    /** Positive draws term debt, negative repays. */
    termDebtChange: number;
    equityIssue: number;
    dividend: number;
    payablesDays: number;
    /** The board's budget for this quarter (G-05). Optional; it never changes the simulation, only what results are compared against. */
    budget?: QuarterBudget;
  };
}

export interface QuarterBudget {
  revenue: number;
  ebitda: number;
  closingCash: number;
}

export interface DebtScheduleConfig {
  tranches: { id: string; label: string; amount: number; maturesAt: number }[];
  newDrawTermQuarters: number;
}

export interface DebtTranche {
  id: string;
  label: string;
  principal: number;
  /** Repaid in this quarter (period number). */
  maturesAt: number;
  /** Period drawn (0 = before the simulation). */
  drawnAt: number;
}

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

export interface PoolState {
  headcount: number;
  skill: number;
  engagement: number;
  wagePerQuarter: number;
  /** Hires arriving in future quarters: index 0 = next quarter. */
  pipeline: number[];
  leaversLastPeriod: number;
  absenteeism: number;
  workload: number;
}

export interface SupplierState {
  id: string;
  relationship: number;
  /** Units ordered but not yet delivered (arrive next quarter). */
  inTransit: number;
  deliveredLastPeriod: number;
  orderedLastPeriod: number;
  disruptedLastPeriod: boolean;
  onTimeRate: number; // smoothed observed fill rate
  price: number;
}

export interface ProductState {
  id: string;
  name: string;
  price: number;
  quality: number;
  awareness: Record<string, number>;
  active: boolean;
  locked: boolean;
}

export interface CompetitorState {
  id: string;
  name: string;
  archetype: CompetitorConfig['archetype'];
  products: { id: string; name: string; fit: Record<string, number>; price: number; quality: number; awareness: Record<string, number> }[];
  reach: number;
  service: number;
  sustainability: number;
  capacity: number;
  marketingIntensity: number;
  lastShare: number;
  lastPriceMove: number;
  postureNote: string;
  /** subscription: installed customer base. */
  customers: number;
  lastDemand: number;
}

export interface SegmentOutcome {
  segmentId: string;
  potential: number;
  categoryDemand: number;
  playerDemand: number;
  playerSales: number;
  playerShare: number;
  shares: Record<string, number>; // firmId -> share of category sales
  lostSales: number;
}

export interface PeriodKpis {
  revenue: number;
  netIncome: number;
  ebitda: number;
  cash: number;
  marketShare: number;
  unitsSold: number;
  demand: number;
  fillRate: number;
  serviceLevel: number;
  utilisation: number;
  defectRate: number;
  satisfaction: number;
  engagement: number;
  turnoverRate: number;
  grossMargin: number;
  inventoryCoverageWeeks: number;
  materialsCoverageWeeks: number;
  supplierReliabilityMin: number;
  supplierConcentration: number;
  debtToEbitda: number;
  interestCover: number;
  currentRatio: number;
  cashConversionDays: number;
  customers?: number;
  churn?: number;
  innovationProgress: number;
  capability: number;
  sustainability: number;
  economicProfit: number;
}

export interface PeriodRecord {
  period: number;
  label: string;
  decisions: CoreDecisions;
  statements: Statements;
  kpis: PeriodKpis;
  segments: SegmentOutcome[];
  products: { id: string; name: string; price: number; demand: number; sold: number; lost: number; quality: number; awareness: number }[];
  traces: MechanismTrace[];
  notices: Notice[];
  events: string[];
  /** Instructor/participant-injected events applied this period (needed for exact replay). */
  injected: string[];
  /** Present only with a debt schedule: what happened to term debt this quarter, and the closing tranches. */
  debt?: {
    matured: { id: string; label: string; amount: number }[];
    drawn: { id: string; amount: number; maturesAt: number } | null;
    repaid: { id: string; amount: number }[];
    closing: DebtTranche[];
  };
  competitorView: { id: string; name: string; avgPrice: number; shareEstimate: number; posture: string }[];
  /** Shared-market quarters only: this team's offer and sales, and estimates of rival teams. */
  market?: {
    firm: string;
    offer: import('./model').MarketOffer;
    sales: { units: number; bySegment: Record<string, number> };
    rivals: { firm: string; name: string; avgPrice: number; shareEstimate: number }[];
  };
  operations: {
    capacityUnits: number;
    effectiveCapacity: number;
    production: number;
    breakdown: boolean;
    oee: number;
    materialsAvailable: number;
    finishedOpening: number;
    finishedClosing: number;
    subcontracted: number;
    hoursRequired: number;
    hoursAvailable: number;
  };
  supply: { id: string; ordered: number; delivered: number; disrupted: boolean; price: number }[];
  people: Record<WorkforcePool, { headcount: number; leavers: number; hires: number; engagement: number; skill: number; workload: number }>;
}

export interface CoreState {
  lab: 'core';
  engineVersion: string;
  scenarioId: string;
  scenarioVersion: number;
  seed: number;
  difficulty: Difficulty;
  period: number; // number of completed periods
  totalPeriods: number;
  status: 'active' | 'completed' | 'insolvent';
  balances: Balances;
  /** Finished goods (units) and its carrying value is in balances.inventoryFinished. */
  finishedUnits: Record<string, number>;
  /** Carrying value of finished goods per product (sums to balances.inventoryFinished). */
  finishedValue: Record<string, number>;
  materialsUnits: number;
  /** subscription: customers per plan. */
  customersByProduct: Record<string, number>;
  lines: number;
  linesOnOrder: { arrives: number; count: number }[];
  automationLevel: number;
  condition: number;
  processCapability: number;
  satisfaction: number;
  serviceLevel: number;
  /**
   * Effective indices (after event modifiers) plus the latent mean-reverting
   * processes they are derived from. Event modifiers act on the effective value
   * only, so a temporary shock does not compound or persist after it expires.
   */
  economy: { demandIndex: number; commodityIndex: number; interestRate: number; wageIndex: number; latentDemand: number; latentCommodity: number };
  products: ProductState[];
  competitors: CompetitorState[];
  suppliers: SupplierState[];
  pools: Record<WorkforcePool, PoolState>;
  innovation: { qualityPipeline: number; explorationStock: number; explorationQuarters: number; productReady: boolean; launched: boolean; costFactor: number };
  customers: number;
  taxLossCarryForward: number;
  consecutiveEmergency: number;
  sustainability: number;
  events: EventState;
  /** Present only when the scenario has a debt schedule. */
  debt?: { tranches: DebtTranche[]; nextSeq: number };
  lastDecisions: CoreDecisions;
  lastMetrics: Record<string, number>;
  history: PeriodRecord[];
}
