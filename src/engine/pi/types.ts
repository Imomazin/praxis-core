/**
 * PRAXIS PI — Project Intelligence Laboratory: configuration, decisions and state.
 *
 * The participant leads a programme through governance periods (4 weeks each).
 * The engine keeps a hidden "true" project (true progress, latent threats,
 * assumption validity, stakeholder intentions) and a reported project (status
 * reports with optimism bias, signals of uneven reliability). Good project
 * intelligence is the work of closing that gap in time to act.
 */
import type { Difficulty, MechanismTrace, Notice } from '../kernel/types';
import type { EventDefinition, EventState } from '../kernel/events';
import type { Distribution } from '../kernel/math';

export type Rag = 'green' | 'amber' | 'red';

export interface PiPoolConfig {
  id: string;
  name: string;
  description: string;
  /** Loaded cost per FTE per week. */
  ratePerWeek: number;
  maxFte: number;
  /** Periods before additional FTE arrive (scaled by difficulty). */
  hireLagPeriods: number;
}

export interface PiActivityConfig {
  id: string;
  code: string;
  name: string;
  description: string;
  workstream: string;
  pool: string;
  /** Planned effort, person-weeks. */
  work: number;
  /** Planned team size; planned duration = work / plannedFte. */
  plannedFte: number;
  /** Non-labour cost (licences, devices, fees) incurred pro rata with true progress. */
  otherCost: number;
  predecessors: string[];
  /** Estimating uncertainty as multipliers of planned duration (triangular). */
  uncertainty: { optimistic: number; likely: number; pessimistic: number };
  /** Completing this activity is the go-live (cutover) milestone. */
  goLive?: boolean;
  /** UAT-type activity that needs a stakeholder's sign-off to complete. */
  signOff?: { stakeholder: string; minSupport: number };
}

export interface PiScopeItemConfig {
  id: string;
  name: string;
  description: string;
  /** Fraction of each activity's work removed if this item is cut. */
  workReduction: Record<string, number>;
  /** Fraction of each activity's non-labour cost removed. */
  costReduction?: Record<string, number>;
  /** Fraction of full benefits lost. */
  benefitLoss: number;
  readinessLoss?: number;
  /** Support change for stakeholders when cut. */
  stakeholderImpact: Record<string, number>;
}

export type SignalSource =
  | 'Status report'
  | 'Vendor report'
  | 'Team stand-up'
  | 'Design authority'
  | 'Email'
  | 'Steering group'
  | 'Site visit'
  | 'Corridor conversation'
  | 'News'
  | 'Finance';

export interface PiSignalTemplate {
  id: string;
  source: SignalSource;
  text: string;
  /** Threat level at which this signal can start to appear. */
  minLevel: number;
  /** Probability per period of the signal surfacing once eligible. */
  reliability: number;
  /** Only surfaces if the stakeholder trusts the programme director enough. */
  gatedBy?: { stakeholder: string; minTrust: number };
}

export interface PiThreatConfig {
  id: string;
  name: string;
  category: 'technical' | 'data' | 'people' | 'supplier' | 'external' | 'regulatory' | 'financial';
  /** Described to the participant once identified. */
  description: string;
  initialLevel: number;
  /** Level growth per period (before difficulty and mitigation). */
  growth: number;
  activeFrom?: number;
  /** Level at which the threat becomes an issue that everyone can see. */
  materialiseAt: number;
  impacts: {
    /** Extra effort on activities at threat level 1 (e.g. 0.6 = +60%). */
    effort?: Record<string, number>;
    /** Productivity loss on pools at level 1. */
    productivity?: Record<string, number>;
    /** Reduction in the adoption ceiling at level 1. */
    adoption?: number;
    /** Additional go-live incident probability at level 1. */
    goLiveRisk?: number;
    /** Go-live cannot proceed while the level is above this. */
    blocksGoLiveAbove?: number;
    /** One-off cost when it materialises. */
    materialiseCost?: number;
  };
  mitigation: { name: string; description: string; cost: number; levelReduction: number; growthFactor: number };
  signals: PiSignalTemplate[];
  /** Assumption that, if invalid, is the root of this threat. */
  rootAssumption?: string;
}

export interface PiNoiseSignal {
  id: string;
  source: SignalSource;
  text: string;
  probability: number;
  fromPeriod?: number;
}

export interface PiAssumptionConfig {
  id: string;
  statement: string;
  owner: string;
  criticality: 'high' | 'medium' | 'low';
  /** Hidden truth. */
  valid: boolean;
  test: { name: string; attention: number; cost: number; accuracy: number };
  evidenceIfValid: string;
  evidenceIfInvalid: string;
  /** Effect on benefits if invalid (multiplier). */
  benefitFactorIfInvalid?: number;
}

export type Concern = 'cost' | 'schedule' | 'scope' | 'quality' | 'safety' | 'workload' | 'benefits' | 'transparency';

export interface PiStakeholderConfig {
  id: string;
  name: string;
  role: string;
  organisation: string;
  description: string;
  power: number;
  interest: number;
  initialSupport: number;
  initialTrust: number;
  concerns: Concern[];
  /** What the stakeholder does if support falls below the threshold. */
  behaviour?: { kind: 'withhold-contingency' | 'withhold-signoff' | 'terminate' | 'escalate'; threshold: number };
}

export interface PiChangeRequestConfig {
  id: string;
  title: string;
  description: string;
  raisedBy: string;
  /** Raised in this period, or when the named event fires. */
  period?: number;
  onEvent?: string;
  effects: {
    workIncrease?: Record<string, number>;
    otherCostIncrease?: Record<string, number>;
    benefitChange?: number;
    readinessChange?: number;
    removesScope?: string;
  };
  onApprove: Record<string, number>;
  onReject: Record<string, number>;
}

export interface PiConfig {
  projectName: string;
  organisation: string;
  sector: string;
  currency: string;
  currencySymbol: string;
  startLabel: string;
  periodWeeks: number;
  periods: number;
  contingency: number;
  /** Schedule contingency added to the critical path to set the approved go-live date. */
  scheduleContingencyWeeks: number;
  pools: PiPoolConfig[];
  activities: PiActivityConfig[];
  scopeItems: PiScopeItemConfig[];
  threats: PiThreatConfig[];
  noiseSignals: PiNoiseSignal[];
  assumptions: PiAssumptionConfig[];
  stakeholders: PiStakeholderConfig[];
  changeRequests: PiChangeRequestConfig[];
  benefits: {
    description: string;
    /** Monetised benefit per period at full adoption with full scope. */
    perPeriodAtFullAdoption: number;
    /** Periods over which benefits are appraised after go-live (whole-life view). */
    appraisalPeriods: number;
    discountRatePerPeriod: number;
    initialAdoption: number;
    adoptionCeiling: number;
    rampRate: number;
  };
  goLive: { baseIncidentProbability: number; incidentCost: number; incidentAdoptionLoss: number };
  governance: {
    independentReviewCost: number;
    replaceSupplierCost: number;
    replaceSupplierPool: string;
    replaceSupplierThreats: string[];
    phasedExtraWork: Record<string, number>;
    readinessProgrammeCost: number;
    terminationCost: number;
  };
  events: EventDefinition[];
  /** Optimism bias in team-reported progress (0..1). */
  reportingBias: number;
}

export type GovernanceAction =
  | 'continue'
  | 're-baseline'
  | 'reduce-scope'
  | 'change-approach'
  | 'replace-supplier'
  | 'escalate'
  | 'independent-review'
  | 'readiness-programme'
  | 'terminate';

export interface PiDecisions {
  /** Target FTE per pool. Increases arrive after the hiring lag; reductions are immediate. */
  staffing: Record<string, number>;
  governance: {
    action: GovernanceAction;
    scopeItems?: string[];
    escalateTo?: string;
  };
  /** Signal instance ids to investigate (each costs attention). */
  investigateSignals: string[];
  /** Assumption ids to test. */
  testAssumptions: string[];
  /** Threat ids (identified) to fund mitigation for. */
  mitigate: string[];
  /** Attention points spent engaging each stakeholder. */
  engagement: Record<string, number>;
  changeRequests: Record<string, 'approve' | 'reject' | 'defer'>;
  /** Contingency release requested from the sponsor/finance. */
  contingencyRequest: number;
  /** Status declared to the steering group and the forecast you stand behind. */
  report: { status: Rag; forecastGoLivePeriod: number; forecastCost: number };
}

export interface ActivityState {
  id: string;
  /** True effort required now (person-weeks), including estimating error, threats and scope. */
  effort: number;
  /** True work done (person-weeks). */
  done: number;
  status: 'not-started' | 'in-progress' | 'complete';
  startWeek?: number;
  finishWeek?: number;
  /** Progress as reported by the team (biased). */
  reportedPct: number;
  /** Hidden estimating error multiplier sampled at initialisation. */
  estimatingError: number;
  scopeFactor: number;
  extraWork: number;
  otherCostIncurred: number;
  otherCostBudget: number;
  waitingForSignOff: boolean;
}

export interface ThreatState {
  id: string;
  level: number;
  identified: boolean;
  identifiedPeriod?: number;
  identifiedBy?: 'investigation' | 'assumption-test' | 'materialised' | 'review';
  materialised: boolean;
  materialisedPeriod?: number;
  mitigations: number;
  growthFactor: number;
  /** Latest estimate the participant holds (if investigated). */
  estimate?: { level: number; period: number };
  firstSignalPeriod?: number;
}

export interface SignalInstance {
  id: string;
  period: number;
  source: SignalSource;
  text: string;
  investigated: boolean;
  finding?: string;
  /** Hidden: the threat it relates to (null = noise). */
  threatId: string | null;
  templateId: string;
}

export interface AssumptionState {
  id: string;
  tested: boolean;
  testedPeriod?: number;
  finding?: 'valid' | 'invalid' | 'inconclusive';
}

export interface StakeholderState {
  id: string;
  support: number;
  trust: number;
  blocking: boolean;
  /** Persisting effect of one-off impulses (decisions, events), fading 10% per period. */
  offset: number;
}

export interface ChangeRequestState {
  id: string;
  raisedPeriod: number;
  status: 'pending' | 'approved' | 'rejected';
  deferrals: number;
  decidedPeriod?: number;
}

export interface EvmSnapshot {
  bac: number;
  pv: number;
  ev: number;
  ac: number;
  cv: number;
  sv: number;
  cpi: number;
  spi: number;
  /** Earned schedule (periods) and time-based SPI. */
  es: number;
  spiT: number;
  eac: number;
  etc: number;
  vac: number;
  tcpi: number;
  percentComplete: number;
}

export interface PiPeriodRecord {
  period: number;
  label: string;
  decisions: PiDecisions;
  injected: string[];
  events: string[];
  /** EVM on reported progress (what the participant sees) and true progress (revealed in debrief). */
  evmReported: EvmSnapshot;
  evmTrue: EvmSnapshot;
  forecast: { reportedFinishWeek: number; trueFinishWeek: number; baselineGoLiveWeek: number };
  trueStatus: Rag;
  activities: { id: string; status: ActivityState['status']; reportedPct: number; truePct: number }[];
  staffing: Record<string, { fte: number; productivity: number; onboarding: number }>;
  costThisPeriod: number;
  costBreakdown: Record<string, number>;
  newSignals: string[];
  findings: { kind: 'signal' | 'assumption' | 'review'; ref: string; text: string }[];
  stakeholders: Record<string, { support: number; trust: number; blocking: boolean; concern: number }>;
  attentionUsed: number;
  attentionAvailable: number;
  goLive?: { happened: boolean; incident: boolean; blockedBy?: string };
  benefitsThisPeriod: number;
  adoption: number;
  readiness: number;
  contingencyReleased: number;
  traces: MechanismTrace[];
  notices: Notice[];
}

export interface PiState {
  lab: 'pi';
  engineVersion: string;
  scenarioId: string;
  scenarioVersion: number;
  seed: number;
  difficulty: Difficulty;
  period: number;
  totalPeriods: number;
  status: 'active' | 'completed' | 'terminated';
  terminatedBy?: 'participant' | 'sponsor';
  week: number;
  activities: Record<string, ActivityState>;
  pools: Record<string, { fte: number; pipeline: number[]; onboarding: number; morale: number }>;
  threats: Record<string, ThreatState>;
  assumptions: Record<string, AssumptionState>;
  stakeholders: Record<string, StakeholderState>;
  signals: SignalInstance[];
  /** Signals generated but not yet visible (information lag). */
  pendingSignals: SignalInstance[];
  changeRequests: ChangeRequestState[];
  scopeRemoved: string[];
  approach: 'big-bang' | 'phased';
  supplierReplaced: boolean;
  readiness: number;
  /** Readiness added by programmes and change requests (or removed by scope cuts). */
  readinessBoost: number;
  /** Accumulated gap between declared and true status (hidden). */
  credibilityDebt: number;
  baseline: { version: number; bac: number; pvByPeriod: number[]; goLiveWeek: number; finishWeek: number; labourFactors: Record<string, number> };
  rebaselines: number;
  actualCost: number;
  contingencyRemaining: number;
  contingencyReleased: number;
  budgetAuthorised: number;
  benefitFactor: number;
  goLive: { period?: number; week?: number; incident?: boolean; blockedPeriods: number };
  adoption: number;
  benefitsRealised: number;
  pausedThisPeriod: boolean;
  events: EventState;
  lastDecisions: PiDecisions;
  lastMetrics: Record<string, number>;
  history: PiPeriodRecord[];
}

export interface PiOutcome {
  goLivePeriod: number | null;
  goLiveDelayWeeks: number | null;
  totalCost: number;
  costVariance: number;
  benefitsRealised: number;
  benefitsProjectedNpv: number;
  netValue: number;
  incident: boolean;
  terminated: boolean;
}

export type { Distribution };
