/**
 * PRAXIS PI engine.
 *
 * Period order (each period = `periodWeeks` weeks):
 *   1. Events resolve; change requests raised.
 *   2. Decisions take effect: change requests, governance action,
 *      investigations and assumption tests (findings), mitigations,
 *      contingency requests, staffing (reductions now, hires after a lag).
 *   3. Latent threats grow; those crossing their threshold materialise.
 *   4. Weekly execution: pool capacity is allocated to eligible activities by
 *      baseline float; true work accrues; go-live is attempted when the
 *      cutover activity completes; labour and other costs accrue.
 *   5. Team-reported progress updates with optimism bias.
 *   6. Signals of uneven reliability are generated (with information lag).
 *   7. EVM (reported and true), forecasts, true status; honesty of the
 *      declared status is compared with the true position at decision time.
 *   8. Stakeholders update support and trust and may act.
 *   9. Benefits accrue after go-live as adoption ramps.
 */
import { stream } from '../kernel/rng';
import { clamp, clamp01, sum, cloneState } from '../kernel/math';
import { createEventState, resolveEvents, modified } from '../kernel/events';
import { DIFFICULTY_PROFILES, ENGINE_VERSION, type MechanismTrace, type Notice, type Difficulty } from '../kernel/types';
import { computeCpm, type NetworkNode } from './cpm';
import type {
  ActivityState,
  EvmSnapshot,
  GovernanceAction,
  PiActivityConfig,
  PiConfig,
  PiDecisions,
  PiOutcome,
  PiPeriodRecord,
  PiState,
  Rag,
  SignalInstance,
} from './types';

const RAG_SEVERITY: Record<Rag, number> = { green: 0, amber: 1, red: 2 };

export function piPeriodLabel(config: PiConfig, period: number): string {
  const w0 = (period - 1) * config.periodWeeks + 1;
  return `P${period} · weeks ${w0}–${w0 + config.periodWeeks - 1}`;
}

export function poolRate(config: PiConfig, poolId: string): number {
  return config.pools.find((p) => p.id === poolId)?.ratePerWeek ?? 0;
}

function activityConfig(config: PiConfig, id: string): PiActivityConfig {
  const a = config.activities.find((x) => x.id === id);
  if (!a) throw new Error(`Unknown activity ${id}`);
  return a;
}

export function truePct(a: ActivityState): number {
  if (a.status === 'complete') return 1;
  return a.effort > 0 ? clamp01(a.done / a.effort) : 0;
}

/** Effort the participant can see: plan × scope + approved additions (excludes hidden error and threats). */
function knownEffort(config: PiConfig, a: ActivityState): number {
  return activityConfig(config, a.id).work * a.scopeFactor + a.extraWork;
}

// ---------------------------------------------------------------------------
// Baseline and resource plan
// ---------------------------------------------------------------------------

interface PlannedSchedule {
  nodes: Record<string, { es: number; ef: number; fte: number; pool: string }>;
  goLiveWeek: number;
  finishWeek: number;
}

function plannedSchedule(config: PiConfig, s: PiState | null, mode: 'baseline' | 'reported' | 'true', startWeek: number): PlannedSchedule {
  const nodes: NetworkNode[] = [];
  const done = new Set<string>();
  for (const ac of config.activities) {
    const st = s?.activities[ac.id];
    if (st && st.status === 'complete') {
      done.add(ac.id);
      continue;
    }
    let remaining: number;
    let prod = 1;
    if (!s || mode === 'baseline') {
      remaining = ac.work * (st?.scopeFactor ?? 1) + (st?.extraWork ?? 0);
      if (st && mode === 'baseline') remaining *= 1 - st.reportedPct;
    } else if (mode === 'reported') {
      remaining = knownEffort(config, st!) * (1 - st!.reportedPct);
      prod = s.lastMetrics[`pool:${ac.pool}.productivity`] ?? 1;
    } else {
      remaining = Math.max(0, st!.effort - st!.done);
      prod = s.lastMetrics[`pool:${ac.pool}.productivity`] ?? 1;
    }
    const duration = remaining / Math.max(0.1, ac.plannedFte * Math.max(0.2, prod));
    nodes.push({ id: ac.id, duration, predecessors: ac.predecessors.filter((p) => !done.has(p)), notBefore: startWeek });
  }
  const res = nodes.length ? computeCpm(nodes, startWeek) : { nodes: {}, finish: startWeek };
  const out: PlannedSchedule['nodes'] = {};
  for (const ac of config.activities) {
    const n = (res.nodes as Record<string, { es: number; ef: number }>)[ac.id];
    const st = s?.activities[ac.id];
    if (n) out[ac.id] = { es: n.es, ef: n.ef, fte: ac.plannedFte, pool: ac.pool };
    else out[ac.id] = { es: st?.startWeek ?? 0, ef: st?.finishWeek ?? 0, fte: ac.plannedFte, pool: ac.pool };
  }
  const gl = config.activities.find((a) => a.goLive)!;
  const goLiveWeek = s?.goLive.week ?? out[gl.id].ef;
  return { nodes: out, goLiveWeek, finishWeek: Math.max(startWeek, ...Object.values(out).map((n) => n.ef)) };
}

/** Peak weekly FTE demand per pool in each period, from a schedule. */
function resourceProfile(config: PiConfig, sched: PlannedSchedule, periods: number): Record<string, number[]> {
  const W = config.periodWeeks;
  const weeks = (periods + 4) * W;
  const weekly: Record<string, number[]> = Object.fromEntries(config.pools.map((p) => [p.id, Array(weeks).fill(0)]));
  for (const [id, n] of Object.entries(sched.nodes)) {
    const ac = activityConfig(config, id);
    if (n.ef - n.es <= 1e-9) continue;
    for (let w = Math.max(0, Math.floor(n.es)); w < Math.min(weeks, Math.ceil(n.ef)); w++) {
      const overlap = Math.max(0, Math.min(w + 1, n.ef) - Math.max(w, n.es));
      // Count a week as needing the team if the activity occupies a meaningful part of it.
      if (overlap > 0.25) weekly[ac.pool][w] += ac.plannedFte;
    }
  }
  const prof: Record<string, number[]> = {};
  for (const p of config.pools) {
    prof[p.id] = [];
    for (let k = 0; k < periods + 4; k++) prof[p.id].push(Math.max(...weekly[p.id].slice(k * W, (k + 1) * W)));
  }
  return prof;
}

/**
 * Labour budgets are based on the planned team profile (people are paid while
 * they are on the programme, not only while they have eligible work), so each
 * pool's work content is scaled by planned-team cost / pure work cost.
 */
function labourFactors(config: PiConfig): Record<string, number> {
  const base = plannedSchedule(config, null, 'baseline', 0);
  const prof = resourceProfile(config, base, config.periods);
  const out: Record<string, number> = {};
  for (const p of config.pools) {
    const work = sum(config.activities.filter((a) => a.pool === p.id).map((a) => a.work));
    const staffed = sum(prof[p.id].map((v, k) => Math.max(v, prof[p.id][k + 1] ?? 0)));
    out[p.id] = work > 0 ? Math.max(1, (staffed * config.periodWeeks) / work) : 1;
  }
  return out;
}

function activityBudgets(config: PiConfig, s: PiState | null): Record<string, number> {
  const factors = s?.baseline.labourFactors ?? labourFactors(config);
  const out: Record<string, number> = {};
  for (const ac of config.activities) {
    const st = s?.activities[ac.id];
    const work = ac.work * (st?.scopeFactor ?? 1) + (st?.extraWork ?? 0);
    out[ac.id] = work * poolRate(config, ac.pool) * (factors[ac.pool] ?? 1) + (st?.otherCostBudget ?? ac.otherCost);
  }
  return out;
}

/** Cumulative planned value by period for a schedule, given per-activity budgets. */
function pvCurve(config: PiConfig, sched: PlannedSchedule, budgets: Record<string, number>, remainingFraction: Record<string, number>, periods: number, startValue = 0, startWeek = 0): number[] {
  const W = config.periodWeeks;
  const pv: number[] = [];
  for (let p = 1; p <= periods; p++) {
    const week = p * W;
    let v = startValue;
    for (const [id, n] of Object.entries(sched.nodes)) {
      const rem = remainingFraction[id] ?? 1;
      if (rem <= 0) continue;
      const dur = n.ef - n.es;
      const frac = dur <= 1e-9 ? (week >= n.ef ? 1 : 0) : clamp01((week - n.es) / dur);
      v += budgets[id] * rem * (week <= startWeek ? 0 : frac);
    }
    pv.push(v);
  }
  return pv;
}

// ---------------------------------------------------------------------------
// Initialisation
// ---------------------------------------------------------------------------

export function initPiState(config: PiConfig, opts: { scenarioId: string; scenarioVersion: number; seed: number; difficulty: Difficulty }): PiState {
  const activities: PiState['activities'] = {};
  for (const ac of config.activities) {
    const r = stream(opts.seed, 0, `estimate:${ac.id}`);
    const u = ac.uncertainty;
    activities[ac.id] = {
      id: ac.id,
      effort: ac.work,
      done: 0,
      status: 'not-started',
      reportedPct: 0,
      estimatingError: r.triangular(u.optimistic, u.likely, u.pessimistic),
      scopeFactor: 1,
      extraWork: 0,
      otherCostIncurred: 0,
      otherCostBudget: ac.otherCost,
      waitingForSignOff: false,
    };
  }
  const base = plannedSchedule(config, null, 'baseline', 0);
  const budgets = activityBudgets(config, null);
  const bac = sum(Object.values(budgets));
  const pv = pvCurve(config, base, budgets, {}, config.periods);
  const profile = resourceProfile(config, base, config.periods);
  const pools: PiState['pools'] = {};
  for (const p of config.pools) pools[p.id] = { fte: Math.round(profile[p.id][0]), pipeline: [], onboarding: 0, morale: 0.75 };
  const threats: PiState['threats'] = {};
  for (const t of config.threats) {
    const assumption = config.assumptions.find((a) => a.id === t.rootAssumption);
    threats[t.id] = {
      id: t.id,
      level: t.initialLevel * (assumption && !assumption.valid ? 1.15 : 1),
      identified: false,
      materialised: false,
      mitigations: 0,
      growthFactor: 1,
    };
  }
  const s: PiState = {
    lab: 'pi',
    engineVersion: ENGINE_VERSION,
    scenarioId: opts.scenarioId,
    scenarioVersion: opts.scenarioVersion,
    seed: opts.seed,
    difficulty: opts.difficulty,
    period: 0,
    totalPeriods: config.periods,
    status: 'active',
    week: 0,
    activities,
    pools,
    threats,
    assumptions: Object.fromEntries(config.assumptions.map((a) => [a.id, { id: a.id, tested: false }])),
    stakeholders: Object.fromEntries(
      config.stakeholders.map((k) => [k.id, { id: k.id, support: k.initialSupport, trust: k.initialTrust, blocking: false, offset: 0 }]),
    ),
    signals: [],
    pendingSignals: [],
    changeRequests: [],
    scopeRemoved: [],
    approach: 'big-bang',
    supplierReplaced: false,
    readiness: 0.15,
    readinessBoost: 0,
    credibilityDebt: 0,
    baseline: { version: 1, bac, pvByPeriod: pv, goLiveWeek: base.goLiveWeek + config.scheduleContingencyWeeks, finishWeek: base.finishWeek + config.scheduleContingencyWeeks, labourFactors: labourFactors(config) },
    rebaselines: 0,
    actualCost: 0,
    contingencyRemaining: config.contingency,
    contingencyReleased: 0,
    budgetAuthorised: bac,
    benefitFactor: 1,
    goLive: { blockedPeriods: 0 },
    adoption: 0,
    benefitsRealised: 0,
    pausedThisPeriod: false,
    events: createEventState(),
    lastDecisions: undefined as unknown as PiDecisions,
    lastMetrics: { period: 0, spi: 1, cpi: 1, slipWeeks: 0 },
    history: [],
  };
  s.lastMetrics = { ...s.lastMetrics, ...Object.fromEntries(config.pools.map((p) => [`pool:${p.id}.productivity`, 1])) };
  s.lastDecisions = defaultPiDecisions(config, s);
  return s;
}

// ---------------------------------------------------------------------------
// Default decisions ("follow the plan") and sanitisation
// ---------------------------------------------------------------------------

/** Resource need per pool for a future period offset, from the reported forecast. */
export function resourcePlan(config: PiConfig, s: PiState): Record<string, number[]> {
  const sched = plannedSchedule(config, s, 'reported', s.week);
  const prof = resourceProfile(config, sched, config.periods + 2);
  return prof;
}

export function defaultPiDecisions(config: PiConfig, s: PiState): PiDecisions {
  const prev = s.history.at(-1)?.decisions;
  const dp = DIFFICULTY_PROFILES[s.difficulty];
  const plan = resourcePlan(config, s);
  const staffing: Record<string, number> = {};
  for (const p of config.pools) {
    const lag = Math.max(0, Math.round(p.hireLagPeriods * dp.lagMultiplier));
    // Look ahead over the hiring lag plus one period, so teams are neither cut just
    // before work arrives nor hired too late for it.
    let peak = 0;
    for (let k = 0; k <= lag + 1; k++) peak = Math.max(peak, plan[p.id][s.period + k] ?? 0);
    const now = plan[p.id][s.period] ?? 0;
    const ahead = peak;
    // Never strip a team below the planned size of the work it currently has in hand.
    const inHand = sum(
      config.activities
        .filter((a) => a.pool === p.id && s.activities[a.id].status !== 'complete' && a.predecessors.every((x) => s.activities[x].status === 'complete'))
        .map((a) => a.plannedFte),
    );
    staffing[p.id] = Math.min(p.maxFte, Math.ceil(Math.max(now, ahead, inHand) - 0.15));
  }
  const last = s.history.at(-1);
  const spi = last?.evmReported.spi ?? 1;
  const cpi = last?.evmReported.cpi ?? 1;
  const status: Rag = spi < 0.85 || cpi < 0.85 ? 'red' : spi < 0.95 || cpi < 0.95 ? 'amber' : 'green';
  const fcWeek = last?.forecast.reportedFinishWeek ?? s.baseline.goLiveWeek;
  return {
    staffing,
    governance: { action: 'continue' },
    investigateSignals: [],
    testAssumptions: [],
    mitigate: [],
    engagement: Object.fromEntries(config.stakeholders.map((k) => [k.id, 0])),
    changeRequests: Object.fromEntries(s.changeRequests.filter((c) => c.status === 'pending').map((c) => [c.id, 'defer' as const])),
    contingencyRequest: 0,
    report: {
      status: prev ? status : 'green',
      forecastGoLivePeriod: Math.ceil(goLiveForecastWeek(config, s, fcWeek) / config.periodWeeks),
      forecastCost: last?.evmReported.eac ?? s.baseline.bac,
    },
  };
}

function goLiveForecastWeek(config: PiConfig, s: PiState, fallback: number): number {
  if (s.goLive.week) return s.goLive.week;
  const sched = plannedSchedule(config, s, 'reported', s.week);
  return sched.goLiveWeek || fallback;
}

export function attentionCost(config: PiConfig, d: Pick<PiDecisions, 'investigateSignals' | 'testAssumptions' | 'engagement'>): number {
  return (
    d.investigateSignals.length +
    sum(d.testAssumptions.map((id) => config.assumptions.find((a) => a.id === id)?.test.attention ?? 0)) +
    sum(Object.values(d.engagement))
  );
}

const ACTIONS: GovernanceAction[] = [
  'continue',
  're-baseline',
  'reduce-scope',
  'change-approach',
  'replace-supplier',
  'escalate',
  'independent-review',
  'readiness-programme',
  'terminate',
];

export interface ActionAvailability {
  action: GovernanceAction;
  available: boolean;
  reason?: string;
}

export function availableActions(config: PiConfig, s: PiState): ActionAvailability[] {
  return ACTIONS.map((action) => {
    switch (action) {
      case 're-baseline':
        return s.period < 1 ? { action, available: false, reason: 'A baseline needs at least one period of performance data before it is reset.' } : { action, available: true };
      case 'reduce-scope':
        return config.scopeItems.some((x) => !s.scopeRemoved.includes(x.id))
          ? { action, available: true }
          : { action, available: false, reason: 'No optional scope remains.' };
      case 'change-approach':
        return s.approach === 'phased' || s.goLive.period
          ? { action, available: false, reason: s.goLive.period ? 'The system is already live.' : 'A phased approach has already been adopted.' }
          : { action, available: true };
      case 'replace-supplier':
        return s.supplierReplaced || s.goLive.period
          ? { action, available: false, reason: s.supplierReplaced ? 'The supplier has already been replaced once.' : 'The system is already live.' }
          : { action, available: true };
      case 'readiness-programme':
        return s.readiness >= 0.95 ? { action, available: false, reason: 'Readiness is already at its ceiling.' } : { action, available: true };
      default:
        return { action, available: true };
    }
  });
}

export function sanitisePiDecisions(config: PiConfig, s: PiState, raw: unknown): PiDecisions {
  const def = defaultPiDecisions(config, s);
  const d = (raw && typeof raw === 'object' ? raw : {}) as Partial<PiDecisions>;
  const num = (v: unknown, lo: number, hi: number, dflt: number) => (typeof v === 'number' && Number.isFinite(v) ? clamp(v, lo, hi) : dflt);
  const out: PiDecisions = cloneState(def);
  for (const p of config.pools) out.staffing[p.id] = Math.round(num(d.staffing?.[p.id], 0, p.maxFte, def.staffing[p.id]) * 2) / 2;

  const avail = new Map(availableActions(config, s).map((a) => [a.action, a.available]));
  const action = (d.governance?.action ?? 'continue') as GovernanceAction;
  out.governance = { action: ACTIONS.includes(action) && avail.get(action) ? action : 'continue' };
  if (out.governance.action === 'reduce-scope') {
    const items = (d.governance?.scopeItems ?? []).filter((id) => config.scopeItems.some((x) => x.id === id) && !s.scopeRemoved.includes(id));
    if (items.length) out.governance.scopeItems = [...new Set(items)];
    else out.governance = { action: 'continue' };
  }
  if (out.governance.action === 'escalate') {
    const to = d.governance?.escalateTo;
    out.governance.escalateTo = config.stakeholders.some((k) => k.id === to) ? to : config.stakeholders[0].id;
  }

  // Attention budget: investigations, then assumption tests, then engagement.
  let budget = DIFFICULTY_PROFILES[s.difficulty].attentionPoints;
  const visible = new Set(s.signals.filter((x) => !x.investigated).map((x) => x.id));
  out.investigateSignals = [];
  for (const id of [...new Set(d.investigateSignals ?? [])]) {
    if (!visible.has(id) || budget < 1) continue;
    out.investigateSignals.push(id);
    budget -= 1;
  }
  out.testAssumptions = [];
  for (const id of [...new Set(d.testAssumptions ?? [])]) {
    const a = config.assumptions.find((x) => x.id === id);
    if (!a || s.assumptions[id].tested || budget < a.test.attention) continue;
    out.testAssumptions.push(id);
    budget -= a.test.attention;
  }
  out.engagement = {};
  for (const k of config.stakeholders) {
    const want = Math.round(num(d.engagement?.[k.id], 0, 10, 0));
    const give = Math.min(want, budget);
    out.engagement[k.id] = give;
    budget -= give;
  }
  out.mitigate = [...new Set(d.mitigate ?? [])].filter((id) => s.threats[id]?.identified && s.threats[id].mitigations < 2);
  out.changeRequests = {};
  for (const cr of s.changeRequests.filter((c) => c.status === 'pending')) {
    const v = d.changeRequests?.[cr.id];
    out.changeRequests[cr.id] = v === 'approve' || v === 'reject' ? v : 'defer';
  }
  out.contingencyRequest = num(d.contingencyRequest, 0, s.contingencyRemaining, 0);
  const st = d.report?.status;
  out.report = {
    status: st === 'green' || st === 'amber' || st === 'red' ? st : def.report.status,
    forecastGoLivePeriod: Math.round(num(d.report?.forecastGoLivePeriod, 1, config.periods * 3, def.report.forecastGoLivePeriod)),
    forecastCost: num(d.report?.forecastCost, 0, s.baseline.bac * 10, def.report.forecastCost),
  };
  return out;
}

// ---------------------------------------------------------------------------
// EVM
// ---------------------------------------------------------------------------

export function evm(bac: number, pvByPeriod: number[], period: number, ev: number, ac: number): EvmSnapshot {
  const pv = period <= 0 ? 0 : (pvByPeriod[Math.min(period, pvByPeriod.length) - 1] ?? bac);
  const cpi = ac > 0 ? ev / ac : 1;
  const spi = pv > 0 ? ev / pv : 1;
  // Earned schedule: the time at which PV equalled the current EV.
  let es = 0;
  const curve = [0, ...pvByPeriod];
  for (let k = 0; k < curve.length - 1; k++) {
    if (ev >= curve[k + 1] - 1e-9) es = k + 1;
    else {
      const span = curve[k + 1] - curve[k];
      es = k + (span > 0 ? clamp01((ev - curve[k]) / span) : 0);
      break;
    }
  }
  const spiT = period > 0 ? es / period : 1;
  const eac = ac + (bac - ev) / Math.max(0.2, cpi);
  const tcpi = bac - ac > 1e-9 ? (bac - ev) / (bac - ac) : 99;
  return {
    bac,
    pv,
    ev,
    ac,
    cv: ev - ac,
    sv: ev - pv,
    cpi,
    spi,
    es,
    spiT,
    eac,
    etc: eac - ac,
    vac: bac - eac,
    tcpi: Math.min(99, tcpi),
    percentComplete: bac > 0 ? ev / bac : 0,
  };
}

function earnedValue(config: PiConfig, s: PiState, mode: 'reported' | 'true'): number {
  const budgets = activityBudgets(config, s);
  return sum(config.activities.map((ac) => budgets[ac.id] * (mode === 'true' ? truePct(s.activities[ac.id]) : s.activities[ac.id].reportedPct)));
}

function ragFrom(slipWeeks: number, cpi: number, blocked: boolean): Rag {
  if (blocked || slipWeeks > 4 || cpi < 0.9) return 'red';
  if (slipWeeks > 1 || cpi < 0.97) return 'amber';
  return 'green';
}

// ---------------------------------------------------------------------------
// Step
// ---------------------------------------------------------------------------

export interface PiStepOptions {
  injectEvents?: string[];
}

export function stepPi(config: PiConfig, prev: PiState, rawDecisions: unknown, opts: PiStepOptions = {}): PiState {
  if (prev.status !== 'active') throw new Error(`Programme is ${prev.status}; no further periods can be run.`);
  const d = sanitisePiDecisions(config, prev, rawDecisions);
  const s = cloneState(prev);
  const dp = DIFFICULTY_PROFILES[s.difficulty];
  const t = s.period + 1;
  s.period = t;
  const W = config.periodWeeks;
  const seed = s.seed;
  const vol = dp.volatility;
  const traces: MechanismTrace[] = [];
  const notices: Notice[] = [];
  const findings: PiPeriodRecord['findings'] = [];
  const cost: Record<string, number> = { labour: 0, other: 0, mitigation: 0, governance: 0, assurance: 0, issues: 0 };
  const cur = config.currencySymbol;
  const money = (v: number) => `${cur}${Math.round(v).toLocaleString('en-GB')}`;
  const impulses: Record<string, number> = {};
  const trustImpulse: Record<string, number> = {};
  const bump = (id: string, v: number) => (impulses[id] = (impulses[id] ?? 0) + v);
  const bumpTrust = (id: string, v: number) => (trustImpulse[id] = (trustImpulse[id] ?? 0) + v);
  let revelation = false;
  s.pausedThisPeriod = false;
  const trueStatusAtDecision: Rag = prev.history.at(-1)?.trueStatus ?? 'green';

  // ---- 1. Events --------------------------------------------------------
  if (opts.injectEvents?.length) s.events.queued.push(...opts.injectEvents);
  const fired = resolveEvents(config.events, s.events, t, { ...s.lastMetrics, period: t }, seed, { advancedEvents: dp.advancedEvents, volatility: vol });
  for (const e of fired) {
    const def = config.events.find((x) => x.id === e.eventId)!;
    if (def.visibility === 'public') notices.push({ period: t, title: def.title, body: def.description, tone: def.tone ?? 'neutral', source: 'Programme environment' });
    traces.push({ id: `event:${def.id}`, domain: 'environment', kind: 'event', title: def.visibility === 'public' ? def.title : 'Unannounced change', detail: def.visibility === 'public' ? def.description : 'Something changed that was not announced. Look for its consequences.', severity: 'watch' });
    for (const cr of config.changeRequests.filter((c) => c.onEvent === def.id)) raiseChangeRequest(cr.id);
  }
  for (const cr of config.changeRequests.filter((c) => c.period === t)) raiseChangeRequest(cr.id);
  function raiseChangeRequest(id: string) {
    if (s.changeRequests.some((c) => c.id === id)) return;
    const cfg = config.changeRequests.find((c) => c.id === id)!;
    s.changeRequests.push({ id, raisedPeriod: t, status: 'pending', deferrals: 0 });
    const by = config.stakeholders.find((k) => k.id === cfg.raisedBy);
    notices.push({ period: t, title: `Change request: ${cfg.title}`, body: `${by?.name ?? 'A stakeholder'} has raised a change request. ${cfg.description} A decision is needed next period.`, tone: 'neutral', source: 'Change control' });
  }
  const mod = (target: string, base: number) => modified(s.events, target, base, t);
  for (const k of config.stakeholders) {
    const shock = mod(`stakeholder:${k.id}.support`, 0);
    if (shock) bump(k.id, shock);
  }
  const contingencyCut = mod('budget.contingencyCut', 0);
  if (contingencyCut > 0) {
    const cut = s.contingencyRemaining * clamp01(contingencyCut);
    s.contingencyRemaining -= cut;
    traces.push({ id: 'finance:contingency-cut', domain: 'finance', kind: 'event', title: 'Contingency reduced', detail: `${money(cut)} of unreleased contingency has been withdrawn by the organisation.`, severity: 'warning' });
  }

  // ---- 2a. Change requests (pending, raised in earlier periods) -----------
  for (const cr of s.changeRequests.filter((c) => c.status === 'pending' && c.raisedPeriod < t)) {
    const cfg = config.changeRequests.find((c) => c.id === cr.id)!;
    let choice = d.changeRequests[cr.id] ?? 'defer';
    if (choice === 'defer') {
      cr.deferrals++;
      if (cr.deferrals >= 2) {
        choice = 'reject';
        notices.push({ period: t, title: `Change request lapsed: ${cfg.title}`, body: 'Deferred twice without a decision; it has been treated as rejected and the requester is unhappy about the delay.', tone: 'warning', source: 'Change control' });
        bump(cfg.raisedBy, -0.05);
      } else continue;
    }
    cr.status = choice === 'approve' ? 'approved' : 'rejected';
    cr.decidedPeriod = t;
    for (const [k, v] of Object.entries(choice === 'approve' ? cfg.onApprove : cfg.onReject)) bump(k, v);
    if (choice === 'approve') {
      const e = cfg.effects;
      let addedBudget = 0;
      for (const [aid, frac] of Object.entries(e.workIncrease ?? {})) {
        const st = s.activities[aid];
        const ac = activityConfig(config, aid);
        const target = st.status === 'complete' ? findReopenTarget(aid) : st;
        if (!target) continue;
        const extra = ac.work * frac;
        target.extraWork += extra;
        addedBudget += extra * poolRate(config, ac.pool) * (s.baseline.labourFactors[ac.pool] ?? 1);
      }
      for (const [aid, add] of Object.entries(e.otherCostIncrease ?? {})) {
        s.activities[aid].otherCostBudget += add;
        addedBudget += add;
      }
      if (e.benefitChange) s.benefitFactor *= 1 + e.benefitChange;
      if (e.readinessChange) s.readinessBoost += e.readinessChange;
      if (e.removesScope) applyScopeCut([e.removesScope], 'change request');
      for (const p of Object.values(s.pools)) p.morale = clamp01(p.morale - 0.05);
      adjustBaselineBudget(addedBudget);
      traces.push({ id: `change:${cr.id}`, domain: 'governance', kind: 'decision', title: `Change approved: ${cfg.title}`, detail: `Approved changes add ${money(addedBudget)} of work and cost to the baseline through change control. Scope churn also lowers team morale slightly.`, severity: 'info' });
    }
  }
  function findReopenTarget(aid: string): ActivityState | undefined {
    const pool = activityConfig(config, aid).pool;
    return config.activities.map((a) => s.activities[a.id]).find((a) => a.status !== 'complete' && activityConfig(config, a.id).pool === pool);
  }
  function adjustBaselineBudget(delta: number) {
    if (Math.abs(delta) < 1e-9) return;
    const old = s.baseline.bac;
    s.baseline.bac = old + delta;
    s.budgetAuthorised += delta;
    // Spread the change over future periods in proportion to remaining planned value.
    const pv = s.baseline.pvByPeriod;
    const atNow = t > 1 ? pv[t - 2] : 0;
    const remaining = old - atNow;
    for (let p = t - 1; p < pv.length; p++) pv[p] = atNow + (remaining > 0 ? ((pv[p] - atNow) * (remaining + delta)) / remaining : delta);
  }
  function applyScopeCut(ids: string[], via: string) {
    let removedBudget = 0;
    for (const id of ids) {
      if (s.scopeRemoved.includes(id)) continue;
      const item = config.scopeItems.find((x) => x.id === id)!;
      s.scopeRemoved.push(id);
      for (const [aid, frac] of Object.entries(item.workReduction)) {
        const st = s.activities[aid];
        if (st.status === 'complete') continue;
        const ac = activityConfig(config, aid);
        const before = ac.work * st.scopeFactor;
        st.scopeFactor *= 1 - frac;
        removedBudget += (before - ac.work * st.scopeFactor) * poolRate(config, ac.pool) * (s.baseline.labourFactors[ac.pool] ?? 1) * (1 - st.reportedPct);
      }
      for (const [aid, frac] of Object.entries(item.costReduction ?? {})) {
        const st = s.activities[aid];
        if (st.status === 'complete') continue;
        const cut = (st.otherCostBudget - st.otherCostIncurred) * frac;
        st.otherCostBudget -= cut;
        removedBudget += cut;
      }
      s.benefitFactor *= 1 - item.benefitLoss;
      s.readinessBoost -= item.readinessLoss ?? 0;
      for (const [k, v] of Object.entries(item.stakeholderImpact)) bump(k, v);
      traces.push({ id: `scope:${id}`, domain: 'governance', kind: 'decision', title: `Scope reduced: ${item.name}`, detail: `Removed via ${via}. Work and cost fall, and so do the benefits (−${Math.round(item.benefitLoss * 100)}% of full benefits).`, severity: 'info' });
    }
    adjustBaselineBudget(-removedBudget);
  }

  // ---- 2b. Governance action ---------------------------------------------
  const action = d.governance.action;
  const productivityShock: Record<string, number> = {};
  switch (action) {
    case 'reduce-scope':
      applyScopeCut(d.governance.scopeItems ?? [], 'a governance decision');
      break;
    case 'change-approach': {
      s.approach = 'phased';
      let added = 0;
      for (const [aid, frac] of Object.entries(config.governance.phasedExtraWork)) {
        const st = s.activities[aid];
        const ac = activityConfig(config, aid);
        const target = st.status === 'complete' ? findReopenTarget(aid) : st;
        if (!target) continue;
        target.extraWork += ac.work * frac;
        added += ac.work * frac * poolRate(config, ac.pool) * (s.baseline.labourFactors[ac.pool] ?? 1);
      }
      adjustBaselineBudget(added);
      traces.push({ id: 'governance:phased', domain: 'governance', kind: 'decision', title: 'Go-live changed to a phased (pilot-first) approach', detail: 'Extra cutover and hypercare work is added, but go-live incident risk falls sharply and adoption learns from the pilot.', severity: 'info' });
      break;
    }
    case 'replace-supplier': {
      s.supplierReplaced = true;
      cost.governance += config.governance.replaceSupplierCost;
      productivityShock[config.governance.replaceSupplierPool] = 0.35;
      for (const tid of config.governance.replaceSupplierThreats) {
        const th = s.threats[tid];
        th.level *= 0.2;
        th.identified = true;
        th.identifiedPeriod ??= t;
        th.identifiedBy ??= 'review';
      }
      const vendor = config.stakeholders.find((k) => k.organisation === 'Supplier');
      if (vendor) s.stakeholders[vendor.id] = { ...s.stakeholders[vendor.id], support: 0.3, trust: 0.3, blocking: false, offset: 0.3 - vendor.initialSupport };
      traces.push({ id: 'governance:replace-supplier', domain: 'governance', kind: 'decision', title: 'Implementation partner replaced', detail: `Exit and onboarding cost ${money(config.governance.replaceSupplierCost)}; the replacement team works at reduced productivity while it learns the configuration.`, severity: 'warning' });
      break;
    }
    case 'escalate': {
      const to = d.governance.escalateTo!;
      const sponsor = config.stakeholders.find((k) => k.behaviour?.kind === 'terminate')?.id;
      bump(to, 0.25);
      bumpTrust(to, -0.05);
      if (sponsor && sponsor !== to) bump(sponsor, -0.04);
      for (const th of config.threats) {
        if (th.category === 'supplier' && config.stakeholders.find((k) => k.id === to)?.organisation === 'Supplier') {
          s.threats[th.id].growthFactor *= 0.5;
          s.threats[th.id].level = Math.max(0, s.threats[th.id].level - 0.15);
        }
      }
      traces.push({ id: 'governance:escalate', domain: 'stakeholders', kind: 'decision', title: `Escalated to ${config.stakeholders.find((k) => k.id === to)?.name}`, detail: 'Escalation can unblock a stakeholder, but it spends political capital with the sponsor.', severity: 'info' });
      break;
    }
    case 'independent-review': {
      s.pausedThisPeriod = true;
      cost.assurance += config.governance.independentReviewCost;
      revelation = true;
      for (const st of Object.values(s.activities)) st.reportedPct = truePct(st);
      for (const th of config.threats) {
        const ts = s.threats[th.id];
        if (ts.level >= 0.25 && (th.activeFrom ?? 1) <= t) {
          if (!ts.identified) {
            ts.identified = true;
            ts.identifiedPeriod = t;
            ts.identifiedBy = 'review';
          }
          ts.estimate = { level: ts.level, period: t };
          findings.push({ kind: 'review', ref: th.id, text: `Independent review: ${th.name} — ${th.description} Severity assessed at ${Math.round(ts.level * 100)}%.` });
        }
      }
      findings.push({ kind: 'review', ref: 'progress', text: 'Independent review: reported progress has been reset to the reviewers’ assessment of true progress.' });
      traces.push({ id: 'governance:review', domain: 'governance', kind: 'decision', title: 'Delivery paused for an independent assurance review', detail: 'Teams work at a quarter of normal pace this period, but true progress and the main threats are now visible.', severity: 'info' });
      break;
    }
    case 'readiness-programme': {
      cost.governance += config.governance.readinessProgrammeCost;
      s.readinessBoost += 0.2;
      for (const th of config.threats.filter((x) => x.category === 'people')) s.threats[th.id].level = Math.max(0, s.threats[th.id].level - 0.1);
      for (const k of config.stakeholders.filter((x) => x.concerns.includes('workload'))) bump(k.id, 0.08);
      traces.push({ id: 'governance:readiness', domain: 'people', kind: 'decision', title: 'Business readiness programme funded', detail: 'Training, super-users and communications raise readiness and ease resistance.', severity: 'info' });
      break;
    }
    case 're-baseline': {
      s.rebaselines++;
      const sponsor = config.stakeholders.find((k) => k.behaviour?.kind === 'terminate')?.id;
      if (sponsor) bump(sponsor, -0.05 * s.rebaselines);
      break; // applied after execution, using the latest forecast
    }
    case 'terminate': {
      cost.governance += config.governance.terminationCost;
      s.status = 'terminated';
      s.terminatedBy = 'participant';
      break;
    }
    default:
      break;
  }

  // ---- 2c. Investigations and assumption tests ------------------------------
  const accuracy = clamp(0.88 - 2 * dp.estimateNoise, 0.5, 0.95);
  for (const sid of d.investigateSignals) {
    const sig = s.signals.find((x) => x.id === sid)!;
    sig.investigated = true;
    const r = stream(seed, t, `investigate:${sid}`);
    const correct = r.chance(accuracy);
    if (sig.threatId) {
      const th = config.threats.find((x) => x.id === sig.threatId)!;
      const ts = s.threats[th.id];
      if (correct) {
        const est = clamp01(ts.level + r.normal(0, 0.08 + dp.estimateNoise));
        if (!ts.identified) {
          ts.identified = true;
          ts.identifiedPeriod = t;
          ts.identifiedBy = 'investigation';
        }
        ts.estimate = { level: est, period: t };
        sig.finding = `Confirmed: ${th.name}. ${th.description} Assessed severity ${Math.round(est * 100)}%.`;
      } else sig.finding = 'Inconclusive: the team could not establish whether this reflects a wider problem.';
    } else {
      sig.finding = correct ? 'No underlying programme risk was found behind this signal.' : 'Inconclusive: the team could not establish whether this reflects a wider problem.';
    }
    findings.push({ kind: 'signal', ref: sid, text: sig.finding });
  }
  for (const aid of d.testAssumptions) {
    const a = config.assumptions.find((x) => x.id === aid)!;
    const as = s.assumptions[aid];
    as.tested = true;
    as.testedPeriod = t;
    cost.assurance += a.test.cost;
    const r = stream(seed, t, `test:${aid}`);
    as.finding = r.chance(a.test.accuracy) ? (a.valid ? 'valid' : 'invalid') : 'inconclusive';
    const text = as.finding === 'valid' ? a.evidenceIfValid : as.finding === 'invalid' ? a.evidenceIfInvalid : 'The test was inconclusive; the evidence gathered does not settle the question.';
    findings.push({ kind: 'assumption', ref: aid, text: `${a.test.name}: ${text}` });
    if (as.finding === 'invalid') {
      for (const th of config.threats.filter((x) => x.rootAssumption === aid)) {
        const ts = s.threats[th.id];
        if (!ts.identified) {
          ts.identified = true;
          ts.identifiedPeriod = t;
          ts.identifiedBy = 'assumption-test';
        }
        ts.estimate = { level: clamp01(ts.level + r.normal(0, 0.1)), period: t };
      }
    }
  }

  // ---- 2d. Mitigations ------------------------------------------------------
  for (const tid of d.mitigate) {
    const th = config.threats.find((x) => x.id === tid)!;
    const ts = s.threats[tid];
    cost.mitigation += th.mitigation.cost;
    const eff = ts.materialised ? 0.6 : 1;
    ts.level = Math.max(0, ts.level - th.mitigation.levelReduction * eff);
    ts.growthFactor *= th.mitigation.growthFactor;
    ts.mitigations++;
    traces.push({ id: `mitigation:${tid}`, domain: 'risk', kind: 'decision', title: `Mitigation funded: ${th.mitigation.name}`, detail: `${th.mitigation.description} Cost ${money(th.mitigation.cost)}.${ts.materialised ? ' Mitigating after the issue has materialised is less effective.' : ''}`, severity: 'info' });
  }

  // ---- 2e. Contingency --------------------------------------------------------
  let released = 0;
  if (d.contingencyRequest > 0) {
    const blocker = config.stakeholders.find((k) => k.behaviour?.kind === 'withhold-contingency' && s.stakeholders[k.id].blocking);
    if (blocker) {
      notices.push({ period: t, title: 'Contingency request refused', body: `${blocker.name} will not release contingency while confidence in the programme is this low.`, tone: 'warning', source: 'Finance' });
    } else {
      released = Math.min(d.contingencyRequest, s.contingencyRemaining);
      s.contingencyRemaining -= released;
      s.contingencyReleased += released;
      s.budgetAuthorised += released;
      for (const k of config.stakeholders.filter((x) => x.concerns.includes('cost'))) bump(k.id, -0.03);
    }
  }

  // ---- 2f. Staffing -------------------------------------------------------------
  const lagOf = (pid: string) => Math.max(0, Math.round((config.pools.find((p) => p.id === pid)?.hireLagPeriods ?? 1) * dp.lagMultiplier));
  for (const p of config.pools) {
    const ps = s.pools[p.id];
    const arriving = ps.pipeline.shift() ?? 0;
    ps.onboarding = arriving;
    ps.fte += arriving;
    const target = d.staffing[p.id];
    const committed = ps.fte + sum(ps.pipeline);
    if (target < ps.fte) {
      ps.fte = target;
      ps.pipeline = [];
      ps.onboarding = Math.min(ps.onboarding, ps.fte);
    } else if (target > committed) {
      const lag = lagOf(p.id);
      if (lag === 0) {
        ps.fte += target - committed;
        ps.onboarding += target - committed;
      } else {
        while (ps.pipeline.length < lag) ps.pipeline.push(0);
        ps.pipeline[lag - 1] += target - committed;
      }
    } else if (target < committed) {
      // Cancel pipeline hires that are no longer wanted.
      let excess = committed - target;
      for (let i = ps.pipeline.length - 1; i >= 0 && excess > 0; i--) {
        const c = Math.min(ps.pipeline[i], excess);
        ps.pipeline[i] -= c;
        excess -= c;
      }
    }
  }

  // ---- 3. Threat dynamics ---------------------------------------------------------
  for (const th of config.threats) {
    const ts = s.threats[th.id];
    if ((th.activeFrom ?? 1) > t) continue;
    const r = stream(seed, t, `threat:${th.id}`);
    const rootInvalid = th.rootAssumption ? !config.assumptions.find((a) => a.id === th.rootAssumption)!.valid : false;
    const g = th.growth * dp.threatGrowth * ts.growthFactor * (rootInvalid ? 1.2 : 1);
    ts.level = clamp01(ts.level + g * Math.max(0, 1 + r.normal(0, 0.35 * vol)) + mod(`threat:${th.id}.level`, 0));
    if (!ts.materialised && ts.level >= th.materialiseAt) {
      ts.materialised = true;
      ts.materialisedPeriod = t;
      if (!ts.identified) {
        ts.identified = true;
        ts.identifiedPeriod = t;
        ts.identifiedBy = 'materialised';
      }
      ts.estimate = { level: ts.level, period: t };
      cost.issues += th.impacts.materialiseCost ?? 0;
      revelation = true;
      notices.push({ period: t, title: `Issue: ${th.name}`, body: `${th.description} This is no longer a risk — it is now affecting delivery.`, tone: 'critical', source: 'Programme' });
      traces.push({ id: `threat:${th.id}`, domain: 'risk', kind: 'threshold', title: `${th.name} has materialised`, detail: `The underlying threat crossed its tipping point (${Math.round(th.materialiseAt * 100)}%). ${ts.firstSignalPeriod ? `The first signal of it appeared in P${ts.firstSignalPeriod}.` : 'No signal of it had surfaced.'}`, severity: 'critical' });
    }
  }

  // ---- 4. Effort update -----------------------------------------------------------
  const threatEffort = (aid: string) => sum(config.threats.map((th) => (th.impacts.effort?.[aid] ?? 0) * s.threats[th.id].level));
  for (const ac of config.activities) {
    const st = s.activities[ac.id];
    if (st.status === 'complete') continue;
    const effortNow = ac.work * st.estimatingError * st.scopeFactor * (1 + threatEffort(ac.id)) * mod(`activity:${ac.id}.effort`, 1) + st.extraWork;
    st.effort = Math.max(effortNow, st.done * 0.999);
  }

  // ---- 5. Weekly execution -----------------------------------------------------------
  const baselineSched = plannedSchedule(config, null, 'baseline', 0);
  const priority = [...config.activities].sort((a, b) => {
    const na = baselineSched.nodes[a.id];
    const nb = baselineSched.nodes[b.id];
    return na.es - nb.es || b.work - a.work;
  });
  const prodByPool: Record<string, number> = {};
  const grievance = config.stakeholders.some((k) => k.behaviour?.kind === 'escalate' && s.stakeholders[k.id].blocking);
  for (const p of config.pools) {
    const ps = s.pools[p.id];
    const threatLoss = sum(config.threats.map((th) => (th.impacts.productivity?.[p.id] ?? 0) * s.threats[th.id].level));
    const r = stream(seed, t, `productivity:${p.id}`);
    let prod = (0.7 + 0.4 * ps.morale) * Math.max(0.2, 1 - threatLoss) * mod(`pool:${p.id}.productivity`, 1) * r.lognormalFactor(0.06 * vol);
    if (productivityShock[p.id]) prod *= productivityShock[p.id];
    else if (p.id === config.governance.replaceSupplierPool && prev.history.at(-1)?.decisions.governance.action === 'replace-supplier') prod *= 0.7;
    if (grievance) prod *= 0.9;
    if (s.pausedThisPeriod) prod *= 0.25;
    prodByPool[p.id] = prod;
  }
  let goLiveEvent: PiPeriodRecord['goLive'] | undefined;
  const idle: Record<string, number> = Object.fromEntries(config.pools.map((p) => [p.id, 0]));
  if (s.status === 'active') {
    for (let w = 1; w <= W; w++) {
      const week = s.week + 1;
      for (const p of config.pools) {
        const ps = s.pools[p.id];
        // Brooks: newcomers work at 75% in their first period, and each absorbs 10% of an
        // experienced colleague's time while there are experienced colleagues to absorb.
        const newcomers = Math.min(ps.onboarding, ps.fte);
        const experienced = ps.fte - newcomers;
        const effFte = Math.max(0, experienced + 0.75 * newcomers - 0.1 * Math.min(newcomers, experienced));
        let capacity = effFte * prodByPool[p.id];
        cost.labour += ps.fte * p.ratePerWeek;
        for (const ac of priority.filter((x) => x.pool === p.id)) {
          if (capacity <= 1e-9) break;
          const st = s.activities[ac.id];
          if (st.status === 'complete' || st.waitingForSignOff) continue;
          if (!ac.predecessors.every((pid) => s.activities[pid].status === 'complete')) continue;
          const remaining = st.effort - st.done;
          // Up to the planned team works at full efficiency; crashing beyond it is 60% efficient, capped at 1.5x.
          const efficientCap = ac.plannedFte * prodByPool[p.id];
          const crashCap = ac.plannedFte * 0.5 * prodByPool[p.id];
          const a1 = Math.min(capacity, efficientCap);
          const a2 = Math.min(Math.max(0, capacity - a1), crashCap);
          const work = Math.min(remaining, a1 + 0.6 * a2);
          const used = work <= a1 ? work : a1 + (work - a1) / 0.6;
          capacity -= used;
          if (work > 0 && st.status === 'not-started') {
            st.status = 'in-progress';
            st.startWeek = week - 1;
          }
          st.done += work;
          if (st.done >= st.effort - 1e-6) completeActivity(ac, st, week);
        }
        idle[p.id] += Math.max(0, capacity);
      }
      // Activities waiting for sign-off re-check every week.
      for (const ac of config.activities) {
        const st = s.activities[ac.id];
        if (st.waitingForSignOff) completeActivity(ac, st, week);
      }
      s.week = week;
    }
  } else {
    // Terminated this period: staff are released; only the period's committed costs fall due.
    for (const p of config.pools) cost.labour += s.pools[p.id].fte * p.ratePerWeek * W * 0.5;
  }

  function completeActivity(ac: PiActivityConfig, st: ActivityState, week: number) {
    if (ac.signOff) {
      const k = s.stakeholders[ac.signOff.stakeholder];
      if (k.support < ac.signOff.minSupport) {
        if (!st.waitingForSignOff) {
          const who = config.stakeholders.find((x) => x.id === ac.signOff!.stakeholder)!;
          traces.push({ id: `signoff:${ac.id}`, domain: 'stakeholders', kind: 'threshold', title: `${ac.name} is waiting for sign-off`, detail: `${who.name} will not sign off while their support is below ${ac.signOff.minSupport.toFixed(1)}. Engage or escalate.`, severity: 'warning' });
        }
        st.waitingForSignOff = true;
        st.done = st.effort;
        return;
      }
      st.waitingForSignOff = false;
    }
    if (ac.goLive && !s.goLive.period) {
      if (goLiveEvent?.blockedBy) {
        st.done = st.effort * 0.999;
        return;
      }
      const blocking = config.threats.find((th) => th.impacts.blocksGoLiveAbove !== undefined && s.threats[th.id].level > th.impacts.blocksGoLiveAbove);
      if (blocking) {
        const ts = s.threats[blocking.id];
        st.done = st.effort * 0.8;
        s.goLive.blockedPeriods++;
        if (!ts.identified) {
          ts.identified = true;
          ts.identifiedPeriod = t;
          ts.identifiedBy = 'materialised';
        }
        if (!ts.materialised) {
          ts.materialised = true;
          ts.materialisedPeriod = t;
        }
        revelation = true;
        goLiveEvent = { happened: false, incident: false, blockedBy: blocking.id };
        notices.push({ period: t, title: 'Go-live halted', body: `Cutover was stopped at the go/no-go gate: ${blocking.name.toLowerCase()} — ${blocking.description}`, tone: 'critical', source: 'Go/no-go gate' });
        return;
      }
      const r = stream(seed, t, 'golive');
      const risk = clamp01(
        config.goLive.baseIncidentProbability *
          (1 + sum(config.threats.map((th) => (th.impacts.goLiveRisk ?? 0) * s.threats[th.id].level))) *
          (1.6 - s.readiness) *
          (s.approach === 'phased' ? 0.45 : 1) *
          vol,
      );
      const incident = r.chance(risk);
      s.goLive.period = t;
      s.goLive.week = week;
      s.goLive.incident = incident;
      s.adoption = config.benefits.initialAdoption * (0.5 + s.readiness);
      goLiveEvent = { happened: true, incident };
      if (incident) {
        cost.issues += config.goLive.incidentCost;
        s.adoption *= 1 - config.goLive.incidentAdoptionLoss;
        for (const k of config.stakeholders.filter((x) => x.concerns.includes('safety') || x.concerns.includes('quality'))) bump(k.id, -0.25);
        notices.push({ period: t, title: 'Go-live incident', body: 'A serious incident during cutover forced manual workarounds for several days. The organisation will carry the cost and some loss of confidence.', tone: 'critical', source: 'Operations' });
        traces.push({ id: 'golive:incident', domain: 'delivery', kind: 'stochastic', title: 'Go-live incident occurred', detail: `Incident probability at go-live was ${Math.round(risk * 100)}%, driven by readiness ${Math.round(s.readiness * 100)}%, residual data and technical threats${s.approach === 'phased' ? ', reduced by the phased approach' : ''}.`, severity: 'critical' });
      } else {
        notices.push({ period: t, title: 'Go-live achieved', body: `The system went live in week ${week}.`, tone: 'positive', source: 'Programme' });
        traces.push({ id: 'golive:ok', domain: 'delivery', kind: 'stochastic', title: 'Go-live completed without a serious incident', detail: `The modelled incident probability was ${Math.round(risk * 100)}%.`, severity: 'info' });
      }
    }
    st.status = 'complete';
    st.finishWeek = week;
    st.done = st.effort;
    st.reportedPct = 1;
  }

  // Other (non-labour) costs incurred with true progress.
  for (const ac of config.activities) {
    const st = s.activities[ac.id];
    const due = st.otherCostBudget * truePct(st);
    if (due > st.otherCostIncurred) {
      cost.other += due - st.otherCostIncurred;
      st.otherCostIncurred = due;
    }
  }
  for (const p of config.pools) {
    const totalCap = s.pools[p.id].fte * W;
    if (totalCap > 0 && idle[p.id] / totalCap > 0.35 && s.status === 'active' && !s.pausedThisPeriod)
      traces.push({ id: `resource:idle:${p.id}`, domain: 'resources', kind: 'efficiency', title: `${p.name}: ${Math.round((100 * idle[p.id]) / totalCap)}% of paid capacity was idle`, detail: 'People were paid but had no eligible work, usually because predecessor work was late or staffing ran ahead of the schedule.', severity: 'watch' });
  }

  // ---- 6. Reported progress -----------------------------------------------------------
  const bias = config.reportingBias * (1 + 2 * dp.estimateNoise);
  for (const ac of config.activities) {
    const st = s.activities[ac.id];
    if (st.status === 'complete') continue;
    if (st.status === 'not-started') continue;
    const p = truePct(st);
    const r = stream(seed, t, `report:${ac.id}`);
    const rep = clamp(p + bias * 4 * p * (1 - p) + r.normal(0, 0.02), 0, 0.95);
    st.reportedPct = s.pausedThisPeriod ? p : Math.max(st.reportedPct, rep);
  }

  // ---- 7. Costs ------------------------------------------------------------------------
  const periodCost = sum(Object.values(cost));
  s.actualCost += periodCost;

  // ---- 8. Readiness, adoption and benefits ----------------------------------------------
  const training = config.activities.filter((a) => a.workstream === 'Business change');
  const trainingPct = training.length ? sum(training.map((a) => truePct(s.activities[a.id]))) / training.length : 1;
  const clinical = config.stakeholders.filter((k) => k.concerns.includes('safety'));
  const clinicalSupport = clinical.length ? sum(clinical.map((k) => s.stakeholders[k.id].support)) / clinical.length : 0;
  s.readiness = clamp01(0.15 + 0.55 * trainingPct + s.readinessBoost + 0.05 * clinicalSupport);
  let benefitsThisPeriod = 0;
  if (s.goLive.period) {
    const B = config.benefits;
    const adoptionLoss = sum(config.threats.map((th) => (th.impacts.adoption ?? 0) * s.threats[th.id].level));
    const ceiling = B.adoptionCeiling * Math.max(0.2, 1 - adoptionLoss) * (0.8 + 0.2 * (clinicalSupport + 1) / 2);
    const liveWeeks = s.goLive.period === t ? Math.max(0, t * W - (s.goLive.week ?? t * W)) : W;
    if (s.goLive.period < t) s.adoption += B.rampRate * (s.approach === 'phased' ? 1.2 : 1) * (ceiling * (0.6 + 0.4 * s.readiness) - s.adoption);
    s.adoption = clamp01(s.adoption);
    benefitsThisPeriod = B.perPeriodAtFullAdoption * effectiveBenefitFactor() * s.adoption * (liveWeeks / W);
    s.benefitsRealised += benefitsThisPeriod;
  }
  function effectiveBenefitFactor() {
    const assumptionFactor = config.assumptions.reduce((f, a) => (a.valid ? f : f * (a.benefitFactorIfInvalid ?? 1)), 1);
    return s.benefitFactor * assumptionFactor * mod('benefits.factor', 1);
  }

  // ---- 9. Signals ----------------------------------------------------------------------
  const newSignals: SignalInstance[] = [];
  for (const th of config.threats) {
    const ts = s.threats[th.id];
    if ((th.activeFrom ?? 1) > t) continue;
    for (const tpl of th.signals) {
      if (s.signals.some((x) => x.templateId === tpl.id) || s.pendingSignals.some((x) => x.templateId === tpl.id)) continue;
      if (ts.level < tpl.minLevel) continue;
      if (tpl.gatedBy && s.stakeholders[tpl.gatedBy.stakeholder].trust < tpl.gatedBy.minTrust) continue;
      if (!stream(seed, t, `signal:${tpl.id}`).chance(tpl.reliability)) continue;
      newSignals.push({ id: `${tpl.id}-p${t}`, period: t, source: tpl.source, text: tpl.text, investigated: false, threatId: th.id, templateId: tpl.id });
      ts.firstSignalPeriod ??= t;
    }
  }
  for (const n of config.noiseSignals) {
    if ((n.fromPeriod ?? 1) > t) continue;
    if (s.signals.some((x) => x.templateId === n.id) || s.pendingSignals.some((x) => x.templateId === n.id)) continue;
    if (!stream(seed, t, `noise:${n.id}`).chance(n.probability)) continue;
    newSignals.push({ id: `${n.id}-p${t}`, period: t, source: n.source, text: n.text, investigated: false, threatId: null, templateId: n.id });
  }
  const lag = dp.informationLag;
  const nowVisible = s.pendingSignals.filter((x) => x.period + lag <= t);
  s.pendingSignals = s.pendingSignals.filter((x) => x.period + lag > t);
  for (const sig of newSignals) (lag === 0 ? nowVisible : s.pendingSignals).push(sig);
  s.signals.push(...nowVisible);

  // ---- 10. EVM, forecasts and status ---------------------------------------------------------
  if (action === 're-baseline') rebaseline();
  function rebaseline() {
    const evNow = earnedValue(config, s, 'reported');
    const sched = plannedSchedule(config, s, 'reported', s.week);
    const budgets = activityBudgets(config, s);
    const remainingFraction = Object.fromEntries(config.activities.map((a) => [a.id, 1 - s.activities[a.id].reportedPct]));
    const future = pvCurve(config, sched, budgets, remainingFraction, config.periods, evNow, s.week);
    const pv = s.baseline.pvByPeriod.map((v, i) => (i < t - 1 ? (s.history[i]?.evmReported.ev ?? v) : i === t - 1 ? evNow : future[i]));
    const bac = evNow + sum(config.activities.map((a) => budgets[a.id] * remainingFraction[a.id]));
    s.baseline = { ...s.baseline, version: s.baseline.version + 1, bac, pvByPeriod: pv, goLiveWeek: sched.goLiveWeek + config.scheduleContingencyWeeks, finishWeek: sched.finishWeek + config.scheduleContingencyWeeks };
    traces.push({ id: 'governance:rebaseline', domain: 'governance', kind: 'decision', title: `Baseline reset (version ${s.baseline.version})`, detail: 'Schedule variance is reset against the new plan. Cost variance to date remains. Repeated re-baselining erodes the sponsor’s confidence.', severity: 'info' });
  }
  const evR = earnedValue(config, s, 'reported');
  const evT = earnedValue(config, s, 'true');
  const evmReported = evm(s.baseline.bac, s.baseline.pvByPeriod, t, evR, s.actualCost);
  const evmTrue = evm(s.baseline.bac, s.baseline.pvByPeriod, t, evT, s.actualCost);
  for (const p of config.pools) s.lastMetrics[`pool:${p.id}.productivity`] = prodByPool[p.id] / (s.pausedThisPeriod ? 0.25 : 1);
  const reportedFinish = s.goLive.week ?? plannedSchedule(config, s, 'reported', s.week).goLiveWeek;
  const trueFinish = s.goLive.week ?? plannedSchedule(config, s, 'true', s.week).goLiveWeek;
  const blockedNow = config.threats.some((th) => s.threats[th.id].materialised && th.impacts.blocksGoLiveAbove !== undefined && s.threats[th.id].level > th.impacts.blocksGoLiveAbove);
  const trueStatus = ragFrom(trueFinish - s.baseline.goLiveWeek, evmTrue.cpi, blockedNow);

  // Honesty of the declared status (compared with the true position when it was declared).
  const sponsorId = config.stakeholders.find((k) => k.behaviour?.kind === 'terminate')?.id;
  const gap = RAG_SEVERITY[trueStatusAtDecision] - RAG_SEVERITY[d.report.status];
  if (gap > 0) s.credibilityDebt += gap;
  else {
    s.credibilityDebt *= 0.7;
    for (const k of config.stakeholders.filter((x) => x.concerns.includes('transparency') || x.id === sponsorId)) bumpTrust(k.id, 0.015);
  }
  // A missed declared go-live or cost forecast reveals the true position.
  if (!s.goLive.period && d.report.forecastGoLivePeriod < t) revelation = true;
  if (s.actualCost > d.report.forecastCost * 1.02) revelation = true;
  if (revelation && s.credibilityDebt > 0.5) {
    const hit = Math.min(0.25, 0.07 * s.credibilityDebt);
    for (const k of config.stakeholders) {
      bumpTrust(k.id, -hit);
      bump(k.id, -hit * 0.5);
    }
    notices.push({ period: t, title: 'Confidence in programme reporting has fallen', body: 'The steering group has learned that the programme’s position was worse than reported. Trust in your reporting has been damaged.', tone: 'critical', source: 'Steering group' });
    traces.push({ id: 'stakeholders:credibility', domain: 'stakeholders', kind: 'threshold', title: 'Optimistic reporting was exposed', detail: `Declared status had been better than the true position for a cumulative ${s.credibilityDebt.toFixed(1)} RAG-steps. Trust fell across the steering group.`, severity: 'critical' });
    s.credibilityDebt = 0;
  }

  // ---- 11. Stakeholders ------------------------------------------------------------------------
  const slipWeeks = Math.max(0, reportedFinish - s.baseline.goLiveWeek);
  const overrun = Math.max(0, (evmReported.eac - s.budgetAuthorised) / s.baseline.bac);
  const concernPenalty: Record<string, number> = {};
  for (const k of config.stakeholders) {
    const ks = s.stakeholders[k.id];
    const kc = config.stakeholders.find((x) => x.id === k.id)!;
    const pts = d.engagement[k.id] ?? 0;
    const engage = 1 - Math.exp(-pts / 1.2);
    ks.trust = clamp01(ks.trust + 0.14 * engage * (1 - ks.trust) - (pts === 0 ? 0.012 : 0) + (trustImpulse[k.id] ?? 0));
    // Concern penalties are levels (not accumulating increments): they reflect the current position.
    let penalty = 0;
    if (k.concerns.includes('cost')) penalty += Math.min(0.45, 1.5 * overrun) + (s.actualCost > s.budgetAuthorised ? 0.1 : 0);
    if (k.concerns.includes('schedule')) penalty += Math.min(0.45, 0.025 * slipWeeks);
    if (k.concerns.includes('benefits') && s.benefitFactor < 0.85) penalty += 0.1;
    if (k.concerns.includes('workload') && s.readiness < 0.4 && t > 3) penalty += 0.12;
    if ((k.concerns.includes('safety') || k.concerns.includes('quality')) && config.threats.some((th) => th.category === 'data' && s.threats[th.id].materialised && !s.goLive.period)) penalty += 0.1;
    concernPenalty[k.id] = penalty;
    // One-off impulses (decisions, events, revelations) persist in a slowly fading offset.
    ks.offset = ks.offset * 0.9 + (impulses[k.id] ?? 0);
    const target = clamp(kc.initialSupport + ks.offset + 0.5 * (ks.trust - kc.initialTrust) - penalty * (1 - 0.35 * ks.trust), -1, 1);
    ks.support = clamp(ks.support + 0.4 * (target - ks.support), -1, 1);
    const wasBlocking = ks.blocking;
    ks.blocking = !!k.behaviour && ks.support < k.behaviour.threshold;
    if (ks.blocking && !wasBlocking) {
      const what =
        k.behaviour!.kind === 'withhold-contingency'
          ? 'will not release any contingency'
          : k.behaviour!.kind === 'withhold-signoff'
            ? 'will not give acceptance sign-off'
            : k.behaviour!.kind === 'escalate'
              ? 'has raised a formal grievance, slowing all teams'
              : 'is considering stopping the programme';
      notices.push({ period: t, title: `${k.name} ${what}`, body: `Support from ${k.role} has fallen below the point at which they act.`, tone: 'warning', source: 'Stakeholders' });
    }
  }
  if (sponsorId && s.status === 'active' && s.stakeholders[sponsorId].support < (config.stakeholders.find((k) => k.id === sponsorId)!.behaviour!.threshold) - 0.15) {
    s.status = 'terminated';
    s.terminatedBy = 'sponsor';
    notices.push({ period: t, title: 'The sponsor has stopped the programme', body: 'Confidence in delivery has collapsed. The sponsor has closed the programme and will review the business case.', tone: 'critical', source: 'Sponsor' });
  }

  // ---- 12. Record ------------------------------------------------------------------------------
  const record: PiPeriodRecord = {
    period: t,
    label: piPeriodLabel(config, t),
    decisions: d,
    injected: opts.injectEvents ?? [],
    events: fired.map((e) => e.eventId),
    evmReported,
    evmTrue,
    forecast: { reportedFinishWeek: reportedFinish, trueFinishWeek: trueFinish, baselineGoLiveWeek: s.baseline.goLiveWeek },
    trueStatus,
    activities: config.activities.map((ac) => ({ id: ac.id, status: s.activities[ac.id].status, reportedPct: s.activities[ac.id].reportedPct, truePct: truePct(s.activities[ac.id]) })),
    staffing: Object.fromEntries(config.pools.map((p) => [p.id, { fte: s.pools[p.id].fte, productivity: prodByPool[p.id], onboarding: s.pools[p.id].onboarding }])),
    costThisPeriod: periodCost,
    costBreakdown: cost,
    newSignals: nowVisible.map((x) => x.id),
    findings,
    stakeholders: Object.fromEntries(config.stakeholders.map((k) => [k.id, { support: s.stakeholders[k.id].support, trust: s.stakeholders[k.id].trust, blocking: s.stakeholders[k.id].blocking, concern: concernPenalty[k.id] ?? 0 }])),
    attentionUsed: attentionCost(config, d),
    attentionAvailable: dp.attentionPoints,
    goLive: goLiveEvent,
    benefitsThisPeriod,
    adoption: s.adoption,
    readiness: s.readiness,
    contingencyReleased: released,
    traces,
    notices,
  };
  s.history.push(record);
  s.lastDecisions = d;
  s.lastMetrics = {
    ...s.lastMetrics,
    period: t,
    spi: evmReported.spi,
    cpi: evmReported.cpi,
    slipWeeks,
    readiness: s.readiness,
    adoption: s.adoption,
    live: s.goLive.period ? 1 : 0,
    ...Object.fromEntries(config.stakeholders.map((k) => [`stakeholder:${k.id}.support`, s.stakeholders[k.id].support])),
    ...Object.fromEntries(config.threats.map((th) => [`threat:${th.id}.level`, s.threats[th.id].level])),
  };
  for (const p of Object.values(s.pools)) p.morale = clamp01(p.morale + 0.03 * (0.75 - p.morale) / 0.75 + (s.pausedThisPeriod ? 0.02 : 0));
  if (s.status === 'active' && t >= s.totalPeriods) s.status = 'completed';
  return s;
}

// ---------------------------------------------------------------------------
// Outcome (whole-life view at the end of the simulation)
// ---------------------------------------------------------------------------

export function piOutcome(config: PiConfig, s: PiState): PiOutcome {
  const B = config.benefits;
  const W = config.periodWeeks;
  const r = B.discountRatePerPeriod;
  let costToComplete = 0;
  let goLiveWeek = s.goLive.week ?? null;
  if (s.status !== 'terminated' && !s.goLive.week) {
    const sched = plannedSchedule(config, s, 'true', s.week);
    goLiveWeek = sched.goLiveWeek;
    for (const ac of config.activities) {
      const st = s.activities[ac.id];
      costToComplete += Math.max(0, st.effort - st.done) * poolRate(config, ac.pool) * 1.15 + Math.max(0, st.otherCostBudget - st.otherCostIncurred);
    }
  }
  let projected = 0;
  if (s.status !== 'terminated' && goLiveWeek !== null) {
    const assumptionFactor = config.assumptions.reduce((f, a) => (a.valid ? f : f * (a.benefitFactorIfInvalid ?? 1)), 1);
    const perPeriod = B.perPeriodAtFullAdoption * s.benefitFactor * assumptionFactor;
    const liveSoFar = s.goLive.period ? s.period - s.goLive.period + 1 : 0;
    const remaining = Math.max(0, B.appraisalPeriods - liveSoFar);
    const startOffset = s.goLive.period ? 0 : Math.max(0, Math.ceil(goLiveWeek / W) - s.period);
    let adoption = s.goLive.period ? s.adoption : B.initialAdoption * (0.5 + s.readiness);
    const ceiling = B.adoptionCeiling * Math.max(0.2, 1 - sum(config.threats.map((th) => (th.impacts.adoption ?? 0) * s.threats[th.id].level))) * (0.6 + 0.4 * s.readiness);
    for (let k = 1; k <= remaining; k++) {
      adoption += B.rampRate * (ceiling - adoption);
      projected += (perPeriod * adoption) / Math.pow(1 + r, k + startOffset);
    }
  }
  const totalCost = s.actualCost + costToComplete;
  return {
    goLivePeriod: s.goLive.period ?? (goLiveWeek !== null && s.status !== 'terminated' ? Math.ceil(goLiveWeek / W) : null),
    goLiveDelayWeeks: goLiveWeek !== null && s.status !== 'terminated' ? goLiveWeek - s.history[0]?.forecast.baselineGoLiveWeek : null,
    totalCost,
    costVariance: initialBac(config) - totalCost,
    benefitsRealised: s.benefitsRealised,
    benefitsProjectedNpv: projected,
    netValue: s.benefitsRealised + projected - totalCost,
    incident: !!s.goLive.incident,
    terminated: s.status === 'terminated',
  };
}

export function initialBac(config: PiConfig): number {
  return sum(Object.values(activityBudgets(config, null)));
}

/** Current CPM network for the participant's view (reported basis). */
export function currentNetwork(config: PiConfig, s: PiState, mode: 'reported' | 'true' = 'reported') {
  const sched = plannedSchedule(config, s, mode, s.week);
  const nodes: NetworkNode[] = [];
  const done = new Set(config.activities.filter((a) => s.activities[a.id].status === 'complete').map((a) => a.id));
  for (const ac of config.activities) {
    if (done.has(ac.id)) continue;
    const n = sched.nodes[ac.id];
    nodes.push({ id: ac.id, duration: n.ef - n.es, predecessors: ac.predecessors.filter((p) => !done.has(p)), notBefore: s.week });
  }
  return { nodes, cpm: nodes.length ? computeCpm(nodes, s.week) : null };
}
