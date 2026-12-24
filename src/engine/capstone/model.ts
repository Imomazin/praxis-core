/**
 * PRAXIS CAPSTONE engine. Pure and deterministic: (config, state, decisions,
 * injected events) -> state. Randomness uses named streams derived from the
 * run seed, separate from every CORE stream, so the capstone layer never
 * shifts the enterprise's own random draws.
 *
 * Order of a quarter:
 *  1. posture commitment or recalibration
 *  2. board decisions on proposed initiatives (approved ones become projects)
 *  3. sponsor actions on running projects (continue, accelerate, pause, resume, cancel)
 *  4. project progress and spending; completions queue benefits for next quarter
 *  5. the enterprise quarter (CORE), with programme spend posted to its ledger once
 *  6. board confidence update from enterprise results and governance
 *  7. investigation findings and audits are revealed
 *  8. the next quarter's intelligence inbox is generated
 */
import { initCoreState, stepCore, defaultDecisions, sanitiseDecisions, type MarketContext, type ProgrammeEffects, type ProgrammeInput } from '../core/model';
import type { CoreDecisions, CoreState, PeriodRecord } from '../core/types';
import { DIFFICULTY_PROFILES, type Notice } from '../kernel/types';
import { stream } from '../kernel/rng';
import { clamp, cloneState, sum } from '../kernel/math';
import type {
  BoardState,
  CapstoneConfig,
  CapstoneDecisions,
  CapstonePeriodRecord,
  CapstoneState,
  InitiativeConfig,
  IntelItem,
  OpexAccount,
  Posture,
  ProjectAction,
  ProjectState,
} from './types';

export const CAPSTONE_ENGINE_VERSION = 'capstone-1.0.0';

const POSTURES: Posture[] = ['cost', 'differentiation', 'focus'];
const ACTIONS: ProjectAction[] = ['continue', 'accelerate', 'pause', 'resume', 'cancel'];
/** Acceleration: 40% faster progress at a 25% premium on the rate of spend. */
const ACCEL_SPEED = 1.4;
const ACCEL_PREMIUM = 1.25;
/** Pausing a project costs 2% of its remaining true cost to remobilise. */
const PAUSE_PENALTY = 0.02;

// ---------------------------------------------------------------------------
// Initialisation
// ---------------------------------------------------------------------------

export function initCapstoneState(
  config: CapstoneConfig,
  opts: { scenarioId: string; scenarioVersion: number; seed: number; difficulty: CoreState['difficulty'] },
): CapstoneState {
  const core = initCoreState(config.enterprise, { ...opts, scenarioId: config.enterpriseScenarioId });
  const board: BoardState = { confidence: config.board.openingConfidence, posture: null, postureSetPeriod: null, recalibrations: 0, history: [] };
  const s: CapstoneState = {
    lab: 'capstone',
    engineVersion: CAPSTONE_ENGINE_VERSION,
    scenarioId: opts.scenarioId,
    scenarioVersion: opts.scenarioVersion,
    seed: opts.seed,
    difficulty: opts.difficulty,
    period: 0,
    totalPeriods: core.totalPeriods,
    status: 'active',
    core,
    board,
    projects: [],
    pendingEffects: null,
    pendingNotices: [],
    intel: [],
    history: [],
  };
  s.intel = generateIntel(config, s, 1, []);
  return s;
}

// ---------------------------------------------------------------------------
// Decisions
// ---------------------------------------------------------------------------

export function defaultCapstoneDecisions(config: CapstoneConfig, s: CapstoneState): CapstoneDecisions {
  const core = defaultDecisions(config.enterprise, s.core);
  core.operations.capacityOrders = 0;
  const last = s.history.at(-1)?.decisions;
  const running = s.projects.filter((p) => p.status === 'active' || p.status === 'paused');
  return {
    core,
    board: { posture: s.board.posture, propose: [], projects: Object.fromEntries(running.map((p) => [p.id, last?.board.projects[p.id] === 'accelerate' && p.pace === 'accelerated' ? 'accelerate' : 'continue'])) },
    intelligence: { investigate: [] },
  };
}

/** Initiatives the board would consider this quarter (independent of confidence). */
export function availableInitiatives(config: CapstoneConfig, s: CapstoneState): { initiative: InitiativeConfig; available: boolean; reason: string }[] {
  const t = s.period + 1;
  return config.initiatives.map((i) => {
    const existing = s.projects.find((p) => p.initiativeId === i.id && p.status !== 'cancelled');
    if (existing) return { initiative: i, available: false, reason: existing.status === 'completed' ? 'Already completed.' : 'Already under way.' };
    const missing = (i.requires ?? []).filter((r) => !s.projects.some((p) => p.initiativeId === r && p.status === 'completed'));
    if (missing.length) return { initiative: i, available: false, reason: `Needs ${missing.map((m) => config.initiatives.find((x) => x.id === m)?.name ?? m).join(', ')} to be completed first.` };
    if (i.availableFrom && t < i.availableFrom) return { initiative: i, available: false, reason: `The board will consider it from quarter ${i.availableFrom}.` };
    return { initiative: i, available: true, reason: '' };
  });
}

export function attentionBudget(s: CapstoneState): number {
  return DIFFICULTY_PROFILES[s.difficulty].attentionPoints;
}

/** Clamp and clean participant decisions. Never throws on malformed input. */
export function sanitiseCapstoneDecisions(config: CapstoneConfig, s: CapstoneState, raw: unknown): CapstoneDecisions {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<CapstoneDecisions>;
  const core: CoreDecisions = sanitiseDecisions(config.enterprise, s.core, (r.core ?? defaultDecisions(config.enterprise, s.core)) as CoreDecisions);
  // In the capstone, capacity is added only through board-approved projects.
  core.operations.capacityOrders = 0;
  const b = (r.board ?? {}) as Partial<CapstoneDecisions['board']>;
  const posture = POSTURES.includes(b.posture as Posture) ? (b.posture as Posture) : s.board.posture;
  const avail = new Set(availableInitiatives(config, s).filter((x) => x.available).map((x) => x.initiative.id));
  const propose = Array.isArray(b.propose) ? [...new Set(b.propose.filter((x): x is string => typeof x === 'string' && avail.has(x)))] : [];
  const projects: Record<string, ProjectAction> = {};
  for (const p of s.projects) {
    if (p.status !== 'active' && p.status !== 'paused') continue;
    const a = b.projects?.[p.id];
    projects[p.id] = ACTIONS.includes(a as ProjectAction) ? (a as ProjectAction) : 'continue';
  }
  // Investigations: only current inbox items, within the attention budget, in the order given.
  const inbox = new Map(s.intel.filter((i) => i.period === s.period + 1 && i.cost > 0 && !i.revealed).map((i) => [i.id, i]));
  const wanted = Array.isArray(r.intelligence?.investigate) ? r.intelligence!.investigate : [];
  let budget = attentionBudget(s);
  const investigate: string[] = [];
  for (const id of wanted) {
    const item = typeof id === 'string' ? inbox.get(id) : undefined;
    if (!item || investigate.includes(id) || item.cost > budget) continue;
    budget -= item.cost;
    investigate.push(id);
  }
  return { core, board: { posture, propose, projects }, intelligence: { investigate } };
}

// ---------------------------------------------------------------------------
// Step
// ---------------------------------------------------------------------------

export interface CapstoneStepOptions {
  injectEvents?: string[];
  /** Shared market with other executive teams (see ./market.ts). */
  market?: MarketContext;
}

export function stepCapstone(config: CapstoneConfig, prev: CapstoneState, raw: unknown, opts: CapstoneStepOptions = {}): CapstoneState {
  if (prev.status !== 'active') throw new Error(`Simulation is ${prev.status}; no further periods can be run.`);
  const s = cloneState(prev);
  const d = sanitiseCapstoneDecisions(config, prev, raw);
  const t = s.period + 1;
  const dp = DIFFICULTY_PROFILES[s.difficulty];
  const cur = config.enterprise.currencySymbol;
  const money = (v: number) => `${cur}${Math.round(v).toLocaleString('en-GB')}`;
  const notices: Notice[] = [...s.pendingNotices];
  s.pendingNotices = [];
  const reasons: string[] = [];
  let confidence = s.board.confidence;

  // 1. Posture
  if (d.board.posture && d.board.posture !== s.board.posture) {
    const name = config.postures.find((p) => p.id === d.board.posture)?.name ?? d.board.posture;
    if (s.board.posture !== null && t > config.board.postureLockPeriod) {
      confidence -= config.board.recalibrationCost;
      s.board.recalibrations += 1;
      reasons.push(`Changed strategic posture to ${name} after the board had planned around the previous one.`);
      notices.push({ period: t, title: 'Strategic recalibration', body: `The board accepted the move to ${name} but its confidence fell: commitments made under the previous posture are now in question.`, tone: 'warning', source: 'Board' });
    } else {
      notices.push({ period: t, title: `Posture committed: ${name}`, body: config.postures.find((p) => p.id === d.board.posture)?.boardExpectation ?? '', tone: 'neutral', source: 'Board' });
    }
    s.board.posture = d.board.posture;
    s.board.postureSetPeriod = t;
  }

  // 2. Board decisions on proposals
  const proposals: CapstonePeriodRecord['proposals'] = [];
  for (const id of d.board.propose) {
    const init = config.initiatives.find((i) => i.id === id)!;
    if (init.budget > config.board.delegatedLimit && confidence < config.board.approvalThreshold) {
      const reason = `Declined: the board will not commit ${money(init.budget)} while its confidence in the executive team is low.`;
      proposals.push({ initiativeId: id, approved: false, reason });
      notices.push({ period: t, title: `Board declined: ${init.name}`, body: reason, tone: 'warning', source: 'Board' });
      continue;
    }
    const rs = stream(s.seed, t, `capstone:project:${id}`);
    const vol = dp.volatility;
    const costFactor = Math.exp(rs.normal(0.06, init.costUncertainty * vol));
    const durFactor = Math.exp(rs.normal(0.08, init.durationUncertainty * vol));
    const trueQuarters = Math.max(1, Math.round(init.plannedQuarters * durFactor * dp.lagMultiplier));
    const project: ProjectState = {
      id: `${id}-${t}`,
      initiativeId: id,
      name: init.name,
      status: 'active',
      pace: 'standard',
      approvedPeriod: t,
      completedPeriod: null,
      plannedBudget: init.budget,
      plannedQuarters: init.plannedQuarters,
      trueCost: init.budget * costFactor,
      trueQuarters,
      trueProgress: 0,
      reportingBias: rs.uniform(0.05, 0.2),
      spent: 0,
      capexSpent: 0,
      reportedProgress: 0,
      assetsUnderConstruction: 0,
      auditedPeriod: null,
      audit: null,
      benefitsApplied: false,
      benefitScale: 1,
      progressLog: [],
    };
    s.projects.push(project);
    const fit = s.board.posture ? init.strategicFit[s.board.posture] : 0;
    let reason = init.budget > config.board.delegatedLimit ? 'Approved by the board.' : 'Approved within delegated authority.';
    if (fit < 0) {
      confidence -= 0.05 * Math.abs(fit);
      reasons.push(`${init.name} does not fit the committed posture.`);
      reason += ' The board noted that it sits awkwardly with your committed posture.';
    }
    proposals.push({ initiativeId: id, approved: true, reason });
    notices.push({ period: t, title: `Initiative approved: ${init.name}`, body: `${reason} Business case: ${money(init.budget)} over ${init.plannedQuarters} quarters.`, tone: 'positive', source: 'Board' });
  }

  // 3. Sponsor actions
  let impairment = 0;
  for (const p of s.projects) {
    const a = d.board.projects[p.id];
    if (!a) continue;
    if (a === 'cancel') {
      p.status = 'cancelled';
      impairment += p.assetsUnderConstruction;
      notices.push({ period: t, title: `Cancelled: ${p.name}`, body: `${money(p.spent)} already spent is sunk.${p.assetsUnderConstruction > 0 ? ` ${money(p.assetsUnderConstruction)} of assets under construction is written off.` : ''}`, tone: 'warning', source: 'Programme office' });
      p.assetsUnderConstruction = 0;
    } else if (a === 'pause' && p.status === 'active') {
      p.status = 'paused';
      p.trueCost += (p.trueCost - p.spent) * PAUSE_PENALTY;
    } else if (a === 'resume' && p.status === 'paused') {
      p.status = 'active';
      p.pace = 'standard';
    } else if (a === 'accelerate' && p.status === 'active') {
      p.pace = 'accelerated';
    } else if (a === 'continue' && p.status === 'active') {
      p.pace = 'standard';
    }
  }

  // 4. Progress and spending. Projects completed last quarter are commissioned
  // now: their assets start depreciating in the same quarter their benefits arrive.
  for (const p of s.projects) if (p.status === 'completed' && p.completedPeriod === t - 1) p.assetsUnderConstruction = 0;
  const opex: Partial<Record<OpexAccount, number>> = {};
  let capex = 0;
  let capacityFactor = 1;
  const completed: string[] = [];
  const nextEffects: ProgrammeEffects[] = [];
  for (const p of s.projects) {
    if (p.status !== 'active') continue;
    const init = config.initiatives.find((i) => i.id === p.initiativeId)!;
    const rate = (1 / p.trueQuarters) * (p.pace === 'accelerated' ? ACCEL_SPEED : 1);
    const spendRate = (p.trueCost / p.trueQuarters) * (p.pace === 'accelerated' ? ACCEL_SPEED * ACCEL_PREMIUM : 1);
    const step = Math.min(rate, 1 - p.trueProgress);
    const spend = spendRate * (step / rate);
    const c = spend * init.capexShare;
    capex += c;
    opex[init.opexAccount] = (opex[init.opexAccount] ?? 0) + (spend - c);
    p.spent += spend;
    p.capexSpent += c;
    p.assetsUnderConstruction += c;
    p.trueProgress = Math.min(1, p.trueProgress + step);
    if (init.implementationDrag) capacityFactor *= init.implementationDrag;
    if (p.trueProgress >= 1 - 1e-9) {
      p.status = 'completed';
      p.completedPeriod = t;
      p.reportedProgress = 1;
      p.benefitScale = init.benefitWindow && t > init.benefitWindow.byPeriod ? init.benefitWindow.lateFactor : 1;
      nextEffects.push(scaleEffects(init.benefits, p.benefitScale));
      completed.push(p.id);
      const late = p.benefitScale < 1 ? ` Completed after the window closed: ${init.benefitWindow!.reason}` : '';
      s.pendingNotices.push({ period: t + 1, title: `Benefits arriving: ${p.name}`, body: `${init.benefitStatement}${late}`, tone: p.benefitScale < 1 ? 'warning' : 'positive', source: 'Programme office' });
      notices.push({ period: t, title: `Completed: ${p.name}`, body: `Final cost ${money(p.spent)} against a business case of ${money(p.plannedBudget)}; ${t - p.approvedPeriod + 1} quarters against ${p.plannedQuarters} planned. Benefits take effect next quarter.`, tone: p.spent > p.plannedBudget * 1.1 ? 'warning' : 'positive', source: 'Programme office' });
    } else {
      p.reportedProgress = Math.max(p.reportedProgress, Math.min(0.95, p.trueProgress + p.reportingBias));
    }
    p.progressLog.push({ period: t, reported: p.reportedProgress, actual: p.trueProgress });
  }
  const ongoing = s.projects
    .filter((p) => p.status === 'completed' && p.completedPeriod! < t)
    .map((p) => config.initiatives.find((i) => i.id === p.initiativeId)!.ongoing && scaleEffects(config.initiatives.find((i) => i.id === p.initiativeId)!.ongoing!, p.benefitScale))
    .filter((e): e is ProgrammeEffects => !!e);
  const effects = mergeEffects([...(s.pendingEffects ? [s.pendingEffects] : []), ...ongoing, ...(capacityFactor < 1 ? [{ capacityFactor }] : [])]);
  const programmes: ProgrammeInput = {
    capex,
    opex,
    assetsUnderConstruction: sum(s.projects.map((p) => p.assetsUnderConstruction)),
    impairment,
    effects,
    notices,
  };
  s.pendingEffects = nextEffects.length ? mergeEffects(nextEffects) : null;

  // 5. The enterprise quarter
  s.core = stepCore(config.enterprise, s.core, d.core, { injectEvents: opts.injectEvents, programmes, ...(opts.market ? { market: opts.market } : {}) });
  const rec = s.core.history.at(-1)!;

  // 6. Board confidence
  const judged = judgeBoard(config, s, rec, opts.market?.shareFactor);
  confidence += judged.delta;
  reasons.push(...judged.reasons);
  s.board.confidence = clamp(confidence, 0.05, 0.95);
  s.board.history.push({ period: t, confidence: s.board.confidence, posture: s.board.posture, reasons });

  // 7. Investigations and audits
  for (const id of d.intelligence.investigate) {
    const item = s.intel.find((i) => i.id === id);
    if (!item) continue;
    if (item.related?.projectId) {
      const p = s.projects.find((x) => x.id === item.related!.projectId);
      if (p) {
        const rate = (1 / p.trueQuarters) * (p.pace === 'accelerated' ? ACCEL_SPEED : 1);
        const spendRate = (p.trueCost / p.trueQuarters) * (p.pace === 'accelerated' ? ACCEL_SPEED * ACCEL_PREMIUM : 1);
        const remaining = Math.max(0, 1 - p.trueProgress);
        const eac = p.spent + (remaining / rate) * spendRate;
        const remainingQuarters = p.status === 'completed' ? 0 : Math.ceil(remaining / rate - 1e-9);
        p.auditedPeriod = t;
        p.audit = { period: t, auditedProgress: p.trueProgress, estimateAtCompletion: eac, remainingQuarters };
        item.revealed = {
          period: t,
          text: p.status === 'completed'
            ? `Independent audit: ${p.name} is complete at ${money(p.spent)}.`
            : `Independent audit: ${p.name} is ${Math.round(p.trueProgress * 100)}% complete (the team reported ${Math.round(p.reportedProgress * 100)}%). Estimate at completion ${money(eac)} against a business case of ${money(p.plannedBudget)}; about ${remainingQuarters} more quarter(s) at the current pace.`,
        };
      }
    } else if (item.finding) {
      item.revealed = { period: t, text: item.finding };
    }
  }

  // 8. Record and next inbox
  s.history.push({
    period: t,
    proposals,
    actions: d.board.projects,
    programmeSpend: { capex, opex: sum(Object.values(opex).map((v) => v ?? 0)), impairment },
    completed,
    investigated: d.intelligence.investigate,
    board: { confidence: s.board.confidence, reasons },
    notices,
    injected: opts.injectEvents ?? [],
    decisions: d,
  });
  s.period = t;
  s.status = s.core.status;
  if (s.status === 'active') s.intel.push(...generateIntel(config, s, t + 1, reasons));
  return s;
}

// ---------------------------------------------------------------------------
// Board
// ---------------------------------------------------------------------------

/** Value of a posture target metric in a period record. */
export function postureMetric(s: CapstoneState, rec: PeriodRecord, metric: string, segmentId?: string): number {
  switch (metric) {
    case 'grossMargin':
      return rec.kpis.grossMargin;
    case 'marketShare':
      return rec.kpis.marketShare;
    case 'satisfaction':
      return rec.kpis.satisfaction;
    case 'quality': {
      const active = s.core.products.filter((p) => p.active);
      return active.length ? sum(active.map((p) => p.quality)) / active.length : 0;
    }
    case 'segmentShare':
      return rec.segments.find((x) => x.segmentId === segmentId)?.playerShare ?? 0;
    case 'economicProfit':
      return rec.kpis.economicProfit;
    default:
      return 0;
  }
}

const TARGET_SCALE: Record<string, number> = { grossMargin: 0.04, marketShare: 0.04, satisfaction: 0.04, quality: 0.04, segmentShare: 0.05, economicProfit: 150_000 };

/**
 * The board judges against a glide path: from where the company stood in the
 * first quarter to the posture's target by the final quarter. Holding course
 * on a declining business therefore disappoints it steadily, while visible
 * progress toward the target earns confidence before the target is reached.
 */
export function glideTarget(s: CapstoneState, base: number, target: number, t: number): number {
  return base + (target - base) * Math.min(1, t / s.totalPeriods);
}

/** Debt over trailing four-quarter EBITDA (quarterly annualised until four quarters exist). */
export function trailingLeverage(s: CapstoneState): number {
  const h = s.core.history.slice(-4);
  const ebitda = sum(h.map((r) => r.statements.income.ebitda)) * (4 / h.length);
  const b = s.core.balances;
  const debt = -(b.termDebt + b.revolver + b.emergencyLoan);
  return ebitda > 0 ? debt / ebitda : debt > 0 ? Infinity : 0;
}

function judgeBoard(config: CapstoneConfig, s: CapstoneState, rec: PeriodRecord, shared?: MarketContext['shareFactor']): { delta: number; reasons: string[] } {
  const reasons: string[] = [];
  let delta = 0;
  const t = rec.period;
  const posture = config.postures.find((p) => p.id === s.board.posture);
  if (!posture) {
    delta -= 0.05;
    reasons.push('No competitive posture has been committed; the board cannot judge the strategy.');
  } else {
    const first = s.core.history[0];
    const scores = posture.targets.map((tg) => {
      // In a shared market a fair share is smaller: share targets are restated for the number of teams.
      const adj = !shared || shared.teams <= 1 ? 1 : tg.metric === 'marketShare' ? shared.overall : tg.metric === 'segmentShare' ? (shared.bySegment[tg.segmentId ?? ''] ?? 1) : 1;
      const target = tg.target * adj;
      const label = adj === 1 ? tg.label : `${tg.label} (${(target * 100).toFixed(0)}% with ${shared!.teams} teams in the market)`;
      const v = postureMetric(s, rec, tg.metric, tg.segmentId);
      const opening = config.enterprise.products.filter((p) => !p.locked);
      const base = tg.metric === 'quality' ? sum(opening.map((p) => p.quality)) / Math.max(1, opening.length) : postureMetric(s, first, tg.metric, tg.segmentId);
      const goal = tg.metric === 'economicProfit' ? target : glideTarget(s, Math.min(base, target), target, t);
      const sc = clamp((v - goal) / (TARGET_SCALE[tg.metric] * adj), -1, 1);
      reasons.push(`${label}: ${sc >= 0 ? 'on track' : sc > -0.5 ? 'slightly behind' : 'behind'}.`);
      return sc;
    });
    delta += 0.06 * (sum(scores) / scores.length);
  }
  if (s.core.balances.emergencyLoan < -1) {
    delta -= 0.1;
    reasons.push('The company needed an emergency bridge loan.');
  }
  if (t >= 2 && trailingLeverage(s) > config.enterprise.finance.maxDebtToEbitda) {
    delta -= 0.04;
    reasons.push('Debt is above three times trailing EBITDA, the bank covenant.');
  }
  if (rec.kpis.economicProfit > 0) {
    delta += 0.02;
    reasons.push('Positive economic profit this quarter.');
  }
  return { delta, reasons };
}

export function confidenceBand(c: number): string {
  return c >= 0.7 ? 'strong' : c >= 0.55 ? 'steady' : c >= 0.45 ? 'guarded' : c >= 0.3 ? 'low' : 'very low';
}

// ---------------------------------------------------------------------------
// Effects
// ---------------------------------------------------------------------------

function addRecord(a: Record<string, number> | undefined, b: Record<string, number> | undefined): Record<string, number> | undefined {
  if (!a && !b) return undefined;
  const out: Record<string, number> = { ...(a ?? {}) };
  for (const [k, v] of Object.entries(b ?? {})) out[k] = (out[k] ?? 0) + v;
  return out;
}

export function mergeEffects(list: ProgrammeEffects[]): ProgrammeEffects {
  const out: ProgrammeEffects = {};
  for (const e of list) {
    if (e.addLines) out.addLines = (out.addLines ?? 0) + e.addLines;
    if (e.processCapability) out.processCapability = (out.processCapability ?? 0) + e.processCapability;
    if (e.automationLevel) out.automationLevel = (out.automationLevel ?? 0) + e.automationLevel;
    if (e.capacityFactor !== undefined) out.capacityFactor = (out.capacityFactor ?? 1) * e.capacityFactor;
    if (e.productReady) out.productReady = true;
    out.productQuality = addRecord(out.productQuality, e.productQuality);
    out.awareness = addRecord(out.awareness, e.awareness);
    out.supplierRelationship = addRecord(out.supplierRelationship, e.supplierRelationship);
    out.poolSkill = addRecord(out.poolSkill, e.poolSkill as Record<string, number>) as ProgrammeEffects['poolSkill'];
    out.poolEngagement = addRecord(out.poolEngagement, e.poolEngagement as Record<string, number>) as ProgrammeEffects['poolEngagement'];
  }
  for (const k of Object.keys(out) as (keyof ProgrammeEffects)[]) if (out[k] === undefined) delete out[k];
  return out;
}

/** Scale additive benefits (capacity is whole lines and readiness is binary, so they are not scaled). */
function scaleEffects(e: ProgrammeEffects, f: number): ProgrammeEffects {
  if (f === 1) return e;
  const sc = (r?: Record<string, number>) => (r ? Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v * f])) : undefined);
  return mergeEffects([
    {
      addLines: e.addLines,
      productReady: e.productReady,
      capacityFactor: e.capacityFactor !== undefined ? 1 + (e.capacityFactor - 1) * f : undefined,
      processCapability: e.processCapability !== undefined ? e.processCapability * f : undefined,
      automationLevel: e.automationLevel !== undefined ? e.automationLevel * f : undefined,
      productQuality: sc(e.productQuality),
      awareness: sc(e.awareness),
      supplierRelationship: sc(e.supplierRelationship),
      poolSkill: sc(e.poolSkill as Record<string, number>) as ProgrammeEffects['poolSkill'],
      poolEngagement: sc(e.poolEngagement as Record<string, number>) as ProgrammeEffects['poolEngagement'],
    },
  ]);
}

// ---------------------------------------------------------------------------
// Intelligence
// ---------------------------------------------------------------------------

/**
 * Generate the inbox for decision period `forPeriod`. Every item comes from a
 * mechanism: the board's judgement, the ledger, project reports, scheduled or
 * probabilistic scenario events, workforce state, competitor behaviour or the
 * scenario's list of noise rumours.
 */
export function generateIntel(config: CapstoneConfig, s: CapstoneState, forPeriod: number, boardReasons: string[]): IntelItem[] {
  const items: IntelItem[] = [];
  const dp = DIFFICULTY_PROFILES[s.difficulty];
  const ix = stream(s.seed, forPeriod, 'capstone:intel');
  const cur = config.enterprise.currencySymbol;
  const money = (v: number) => `${cur}${Math.round(v).toLocaleString('en-GB')}`;
  const id = (k: string) => `${forPeriod}:${k}`;
  const rec = s.core.history.at(-1);
  const posture = config.postures.find((p) => p.id === s.board.posture);

  // Board memo
  items.push({
    id: id('board'),
    period: forPeriod,
    kind: 'memo',
    reliability: 'verified',
    source: 'Chair of the board',
    title: forPeriod === 1 ? 'Your appointment: what the board expects' : `Board view: confidence is ${confidenceBand(s.board.confidence)}`,
    body:
      forPeriod === 1
        ? config.appointment.mandate.join(' ')
        : [posture ? `You committed to ${posture.name}. ${posture.boardExpectation}` : 'You have not committed to a competitive posture.', ...boardReasons].join(' '),
    cost: 0,
  });

  // Quarter close (fact)
  if (rec) {
    items.push({
      id: id('close'),
      period: forPeriod,
      kind: 'fact',
      reliability: 'verified',
      source: 'Finance (ledger)',
      title: `${rec.label} closed: revenue ${money(rec.kpis.revenue)}, net income ${money(rec.kpis.netIncome)}`,
      body: `Closing cash ${money(rec.kpis.cash)}. Gross margin ${(rec.kpis.grossMargin * 100).toFixed(1)}%. Economic profit ${money(rec.kpis.economicProfit)}. Figures are from the reconciled ledger.`,
      cost: 0,
    });
    // Cash runway estimate
    const prevCash = s.core.history.at(-2)?.kpis.cash ?? config.enterprise.finance.openingCash;
    const burn = prevCash - rec.kpis.cash;
    if (burn > 0) {
      const headroom = Math.max(0, config.enterprise.finance.revolverLimit + s.core.balances.revolver);
      const quarters = (rec.kpis.cash - config.enterprise.finance.minimumCash + headroom) / burn;
      items.push({
        id: id('runway'),
        period: forPeriod,
        kind: 'estimate',
        reliability: 'medium',
        source: 'Finance (treasury)',
        title: `Cash fell ${money(burn)} last quarter`,
        body: `If cash kept falling at this rate, the minimum cash level and the remaining revolver (${money(headroom)}) would last about ${Math.max(0, quarters).toFixed(1)} quarters. This extrapolates one quarter; seasonality and your decisions will change it.`,
        cost: 0,
      });
    }
  }

  // Project reports
  for (const p of s.projects) {
    if (p.status !== 'active' && p.status !== 'paused') continue;
    const elapsed = forPeriod - p.approvedPeriod;
    items.push({
      id: id(`project:${p.id}`),
      period: forPeriod,
      kind: 'report',
      reliability: 'medium',
      source: `${p.name} project team`,
      title: `${p.name}: reported ${Math.round(p.reportedProgress * 100)}% complete${p.status === 'paused' ? ' (paused)' : ''}`,
      body: `Spent ${money(p.spent)} of a ${money(p.plannedBudget)} business case after ${elapsed} quarter(s) of ${p.plannedQuarters} planned. Progress is self-reported by the delivery team. Spend is from the ledger.`,
      cost: 2,
      related: { projectId: p.id },
    });
  }

  // Scenario events: advance warning of scheduled events, rumours of hidden ones, signals of probabilistic risks
  for (const e of config.enterprise.events) {
    if (e.kind === 'scheduled' && e.trigger.period === forPeriod) {
      if (e.visibility === 'public') {
        if (dp.informationLag === 0 || ix.chance(0.6))
          items.push({ id: id(`event:${e.id}`), period: forPeriod, kind: 'forecast', reliability: 'high', source: 'Economics and industry desk', title: `Expected this quarter: ${e.title}`, body: `${e.description} Timing and size are forecasts, not certainties.`, cost: 0, related: { eventId: e.id } });
      } else if (ix.chance(0.75)) {
        items.push({ id: id(`event:${e.id}`), period: forPeriod, kind: 'rumour', reliability: 'low', source: 'Sales team (anecdotal)', title: 'Customers mention an unfamiliar brand', body: 'Two account managers heard about a new competitor approaching the same buyers. Nothing is confirmed.', cost: 1, finding: `Confirmed: ${e.title}. ${e.description}`, related: { eventId: e.id } });
      }
    }
    if (e.kind === 'probabilistic' && e.visibility === 'public') {
      const from = e.trigger.fromPeriod ?? 1;
      const to = e.trigger.toPeriod ?? Infinity;
      const fired = (s.core.events.fired[e.id] ?? []).length > 0;
      // Re-issued at most every third quarter, so a standing risk does not flood the inbox.
      const recent = s.intel.some((i) => i.related?.eventId === e.id && i.kind === 'signal' && forPeriod - i.period < 3);
      if (forPeriod >= from && forPeriod <= to && !(fired && e.trigger.once) && !recent) {
        const pct = Math.round((e.trigger.probability ?? 0) * dp.volatility * 100);
        items.push({ id: id(`risk:${e.id}`), period: forPeriod, kind: 'signal', reliability: 'low', source: 'Logistics and risk monitoring', title: `Risk indicator: ${e.title}`, body: 'Indicators suggest this risk is live. How likely it is this quarter is not yet established.', cost: 1, finding: `Risk assessment: about a ${pct}% chance this quarter, based on the indicator history. If it happens: ${e.description}`, related: { eventId: e.id } });
      }
    }
  }

  // Workforce signal
  const ops = s.core.pools.operations;
  if (rec && (ops.workload > 1.05 || ops.engagement < 0.55)) {
    items.push({ id: id('people'), period: forPeriod, kind: 'signal', reliability: 'medium', source: 'Employee forum', title: 'Production staff raise concerns about workload', body: 'Representatives say overtime is becoming routine and morale is slipping. They have asked to meet.', cost: 1, finding: `HR data: operations workload is ${(ops.workload * 100).toFixed(0)}% of standard hours, engagement ${(ops.engagement * 100).toFixed(0)}%, ${rec.people.operations.leavers} leavers last quarter. Sustained workload above 125% risks a formal dispute.` });
  }

  // Competitor estimate (noisy)
  if (rec?.competitorView.length) {
    const c = [...rec.competitorView].sort((a, b) => b.shareEstimate - a.shareEstimate)[0];
    const noisy = c.shareEstimate * (1 + ix.normal(0, 0.08 + dp.estimateNoise));
    items.push({ id: id('competitor'), period: forPeriod, kind: 'estimate', reliability: 'medium', source: 'Market research panel', title: `${c.name} estimated at about ${(noisy * 100).toFixed(0)}% of the market`, body: `Panel estimate with sampling error. Recent posture: ${c.posture}`, cost: 0 });
  }

  // Noise rumour
  const used = new Set(s.intel.filter((i) => i.kind === 'rumour' && i.id.includes(':rumour:')).map((i) => i.id.split(':rumour:')[1]));
  const fresh = config.rumours.filter((r) => !used.has(r.id));
  if (fresh.length && ix.chance(0.35)) {
    const r = fresh[Math.floor(ix.uniform(0, fresh.length))];
    items.push({ id: id(`rumour:${r.id}`), period: forPeriod, kind: 'rumour', reliability: 'unverified', source: r.source, title: r.title, body: r.body, cost: 1, finding: r.finding });
  }
  return items;
}
