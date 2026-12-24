/**
 * PRAXIS Operations, v1.0.0. Independent formative model.
 * Time step: one week. One component becomes one attempted finished unit.
 * Monetary quantities are GBP operating outlays, not accrual profit.
 * Every random mechanism uses its own named stream; replay is deterministic.
 */
import { stream, deriveSeed } from '../kernel/rng';
import { clamp, sum, summarise } from '../kernel/math';

export const OPERATIONS_VERSION = 'operations-1.0.0';
export interface OperationsScenario {
  id: string; name: string; context: string; description: string; objective: string;
  weeks: number; demand: number; volatility: number; peakWeek: number; peak: number;
  capacity: number; initialRaw: number; initialStock: number; initialCondition: number;
  primaryLead: number; secondaryLead: number; primaryDelay: number; secondaryDelay: number;
  disruptionStart: number; disruptionEnd: number; disruptionProbability: number;
  primaryPrice: number; secondaryPrice: number; expressPrice: number;
  productionPrice: number; holdingPrice: number; backlogPrice: number; lostPrice: number;
  fixedCost: number; carbonPrimary: number; carbonSecondary: number; carbonExpress: number;
  serviceTarget: number; costTarget: number; carbonTarget: number;
}

export const OPERATIONS_SCENARIOS: readonly OperationsScenario[] = [
  {
    id: 'riverbend', name: 'Riverbend Components', context: 'Industrial manufacturing · United Kingdom',
    description: 'A single assembly line supplies a volatile industrial market. The low-cost foreign supplier is exposed to a multiday freight disruption; a nearer source costs more but arrives earlier.',
    objective: 'Protect customer service during disruption without building excessive stock or emissions.',
    weeks: 12, demand: 440, volatility: .16, peakWeek: 7, peak: 1.35, capacity: 520,
    initialRaw: 920, initialStock: 300, initialCondition: .92,
    primaryLead: 3, secondaryLead: 1, primaryDelay: .12, secondaryDelay: .04,
    disruptionStart: 5, disruptionEnd: 8, disruptionProbability: .65,
    primaryPrice: 8, secondaryPrice: 12, expressPrice: 21, productionPrice: 3.4,
    holdingPrice: .33, backlogPrice: 2.1, lostPrice: 16, fixedCost: 1100,
    carbonPrimary: 2.1, carbonSecondary: .8, carbonExpress: 5.6, serviceTarget: .94, costTarget: 100000, carbonTarget: 16000,
  },
  {
    id: 'savana', name: 'Savana Cold Chain', context: 'Food processing and distribution · Ghana',
    description: 'A regional chilled-food producer has constrained packing equipment and unpredictable demand. Trucking reliability deteriorates during the seasonal peak.',
    objective: 'Maintain immediate availability while managing overtime, quality losses and short-lead sourcing.',
    weeks: 10, demand: 650, volatility: .24, peakWeek: 6, peak: 1.5, capacity: 680,
    initialRaw: 1250, initialStock: 480, initialCondition: .83,
    primaryLead: 2, secondaryLead: 1, primaryDelay: .18, secondaryDelay: .08,
    disruptionStart: 4, disruptionEnd: 7, disruptionProbability: .55,
    primaryPrice: 4, secondaryPrice: 6.6, expressPrice: 13, productionPrice: 2.3,
    holdingPrice: .55, backlogPrice: 3.2, lostPrice: 13, fixedCost: 1450,
    carbonPrimary: 1.8, carbonSecondary: .7, carbonExpress: 4.8, serviceTarget: .92, costTarget: 89000, carbonTarget: 14000,
  },
  {
    id: 'nordwind', name: 'Nordwind Drives', context: 'Renewable energy equipment · Denmark',
    description: 'A wind-equipment assembler faces a long-lead imported input, scheduled capacity pressure and a temporary supplier reliability crisis.',
    objective: 'Design a sourcing and capacity policy that balances service, total outlays and supply-chain carbon.',
    weeks: 14, demand: 235, volatility: .13, peakWeek: 9, peak: 1.4, capacity: 285,
    initialRaw: 620, initialStock: 150, initialCondition: .87,
    primaryLead: 4, secondaryLead: 2, primaryDelay: .10, secondaryDelay: .03,
    disruptionStart: 6, disruptionEnd: 10, disruptionProbability: .75,
    primaryPrice: 28, secondaryPrice: 39, expressPrice: 68, productionPrice: 10,
    holdingPrice: .85, backlogPrice: 8, lostPrice: 45, fixedCost: 2450,
    carbonPrimary: 4.5, carbonSecondary: 1.4, carbonExpress: 9.2, serviceTarget: .95, costTarget: 205000, carbonTarget: 18000,
  },
];

export type Source = 'primary' | 'secondary' | 'express';
export interface OperationsDecision {
  order: number; secondaryShare: number; express: number; production: number;
  overtime: number; maintenance: number; inspection: number;
}
export interface Shipment { source: Source; units: number; arrival: number; ordered: number }
export interface Costs { procurement: number; conversion: number; overtime: number; maintenance: number; inspection: number; holding: number; backlog: number; lost: number; fixed: number }
export interface OperationsWeek {
  week: number; decision: OperationsDecision; demand: number; received: number; delayed: number;
  attempted: number; good: number; scrap: number; effectiveCapacity: number;
  oldFilled: number; immediate: number; shipped: number; cancelled: number;
  raw: number; stock: number; backlog: number; transit: number; condition: number;
  costs: Costs; totalCost: number; carbon: number; trace: string[];
}
export interface OperationsState {
  scenarioId: string; seed: number; week: number; raw: number; stock: number; backlog: number;
  condition: number; pipeline: Shipment[]; history: OperationsWeek[];
}
const boundedInt = (v: number, max: number) => Number.isFinite(v) ? Math.round(clamp(v, 0, max)) : 0;
const bounded = (v: number, max: number) => Number.isFinite(v) ? clamp(v, 0, max) : 0;

export function initialOperations(s: OperationsScenario, seed: number): OperationsState {
  if (!Number.isSafeInteger(seed)) throw new Error('Seed must be a safe integer');
  return { scenarioId: s.id, seed, week: 0, raw: s.initialRaw, stock: s.initialStock, backlog: 0,
    condition: s.initialCondition, pipeline: [], history: [] };
}
export function defaultOperations(s: OperationsScenario): OperationsDecision {
  return { order: s.demand, secondaryShare: .25, express: 0, production: s.demand, overtime: .1, maintenance: .35, inspection: .5 };
}
export function sanitiseOperations(s: OperationsScenario, d: OperationsDecision): OperationsDecision {
  return { order: boundedInt(d.order, s.demand * 3), secondaryShare: bounded(d.secondaryShare, 1),
    express: boundedInt(d.express, s.demand), production: boundedInt(d.production, s.capacity * 2),
    overtime: bounded(d.overtime, .5), maintenance: bounded(d.maintenance, 1), inspection: bounded(d.inspection, 1) };
}

export function stepOperations(s: OperationsScenario, previous: OperationsState, input: OperationsDecision): OperationsState {
  if (previous.scenarioId !== s.id || previous.week >= s.weeks) throw new Error('Invalid or completed operations trajectory');
  const d = sanitiseOperations(s, input);
  const week = previous.week + 1;
  const seed = previous.seed;
  const trace: string[] = [];
  let received = 0, delayed = 0;
  const pipeline: Shipment[] = [];
  for (const p of previous.pipeline) {
    if (p.arrival > week) { pipeline.push({ ...p }); continue; }
    const probability = p.source === 'primary'
      ? (week >= s.disruptionStart && week <= s.disruptionEnd ? s.disruptionProbability : s.primaryDelay)
      : p.source === 'secondary' ? s.secondaryDelay : .015;
    if (stream(seed, week, 'ops-arrival-' + p.source + '-' + p.ordered).chance(probability)) {
      delayed += p.units; pipeline.push({ ...p, arrival: week + 1 });
    } else received += p.units;
  }
  if (delayed) trace.push(`${delayed} units held in transit; their arrival moved one week.`);
  const secondary = Math.round(d.order * d.secondaryShare);
  const primary = d.order - secondary;
  for (const [source, units, lead] of [['primary', primary, s.primaryLead], ['secondary', secondary, s.secondaryLead], ['express', d.express, 1]] as const) {
    if (units) pipeline.push({ source, units, arrival: week + lead, ordered: week });
  }
  const availableRaw = previous.raw + received;
  const breakdown = stream(seed, week, 'ops-breakdown').chance(clamp((1 - previous.condition) * .32 + d.overtime * .12, 0, 1));
  // Maintenance consumes current capacity but restores equipment in later weeks.
  const effectiveCapacity = Math.max(0, Math.floor(s.capacity * (1 + d.overtime) * (.55 + .45 * previous.condition)
    * (1 - .14 * d.maintenance) * (breakdown ? .67 : 1)));
  if (breakdown) trace.push('An equipment failure reduced available production capacity.');
  const attempted = Math.min(d.production, availableRaw, effectiveCapacity);
  const defectRate = clamp(.012 + .11 * (1 - previous.condition) + .075 * d.overtime
    - .018 * d.inspection + stream(seed, week, 'ops-defects').normal(0, .009), .003, .28);
  const scrap = Math.min(attempted, Math.round(attempted * defectRate));
  const good = attempted - scrap;
  const raw = availableRaw - attempted;
  const utilisation = effectiveCapacity ? attempted / effectiveCapacity : 0;
  const condition = clamp(previous.condition + .10 * d.maintenance - .035 * utilisation - .09 * d.overtime - (breakdown ? .06 : 0), .4, 1);
  if (attempted < d.production) trace.push(availableRaw <= effectiveCapacity ? 'Input shortage limited production.' : 'Capacity limited production.');
  if (scrap) trace.push(`${scrap} attempted units failed quality inspection and were scrapped.`);
  const seasonal = week === s.peakWeek ? s.peak : Math.abs(week - s.peakWeek) === 1 ? 1 + (s.peak - 1) / 2 : 1;
  const demand = Math.max(0, Math.round(s.demand * seasonal * stream(seed, week, 'ops-demand').lognormalFactor(s.volatility)));
  let available = previous.stock + good;
  const oldFilled = Math.min(previous.backlog, available);
  available -= oldFilled;
  const immediate = Math.min(demand, available);
  const stock = available - immediate;
  const unfilled = previous.backlog - oldFilled + demand - immediate;
  // Each week an uncertain share of outstanding units is cancelled. Filled old
  // orders do not count as immediate service for the week of fulfilment.
  const cancelled = Math.min(unfilled, Math.round(unfilled * clamp(stream(seed, week, 'ops-cancel').normal(.16, .035), .02, .4)));
  const backlog = unfilled - cancelled;
  if (backlog) trace.push(`${backlog} units remain backordered (old orders are served first).`);
  if (cancelled) trace.push(`${cancelled} units were cancelled rather than carried forward.`);
  const costs: Costs = {
    procurement: primary * s.primaryPrice + secondary * s.secondaryPrice + d.express * s.expressPrice,
    conversion: attempted * s.productionPrice, overtime: d.overtime * s.capacity * s.productionPrice * 1.5,
    maintenance: d.maintenance * s.capacity * 1.8, inspection: attempted * d.inspection * .65,
    holding: (raw + stock * 1.5) * s.holdingPrice, backlog: backlog * s.backlogPrice,
    lost: cancelled * s.lostPrice, fixed: s.fixedCost,
  };
  // Freight emissions booked at order dispatch; conversion emissions at attempt.
  const carbon = primary * s.carbonPrimary + secondary * s.carbonSecondary + d.express * s.carbonExpress + attempted * (.6 + .45 * d.overtime);
  const record: OperationsWeek = { week, decision: d, demand, received, delayed, attempted, good, scrap,
    effectiveCapacity, oldFilled, immediate, shipped: oldFilled + immediate, cancelled, raw, stock, backlog,
    transit: sum(pipeline.map(p => p.units)), condition, costs, totalCost: sum(Object.values(costs)), carbon, trace };
  return { ...previous, week, raw, stock, backlog, condition, pipeline, history: [...previous.history, record] };
}

export function operationsMetrics(state: OperationsState) {
  const h = state.history;
  const demand = sum(h.map(w => w.demand));
  const immediate = sum(h.map(w => w.immediate));
  const attempted = sum(h.map(w => w.attempted));
  return { demand, immediate, service: demand ? immediate / demand : 1, totalCost: sum(h.map(w => w.totalCost)),
    carbon: sum(h.map(w => w.carbon)), cancelled: sum(h.map(w => w.cancelled)), scrap: sum(h.map(w => w.scrap)),
    yield: attempted ? sum(h.map(w => w.good)) / attempted : 1, backlog: state.backlog, transit: sum(state.pipeline.map(p => p.units)) };
}

export function replayOperations(s: OperationsScenario, seed: number, decisions: readonly OperationsDecision[]): OperationsState {
  if (decisions.length > s.weeks) throw new Error('Too many decisions');
  return decisions.reduce((state, decision) => stepOperations(s, state, decision), initialOperations(s, seed));
}

/** Change one historical decision and replay later choices in the same world. */
export function branchOperations(s: OperationsScenario, state: OperationsState, week: number, decision: OperationsDecision) {
  if (!Number.isInteger(week) || week < 1 || week > state.week) throw new Error('Invalid branch week');
  const history = state.history.map((w, i) => i === week - 1 ? decision : w.decision);
  return replayOperations(s, state.seed, history);
}

/** Paired fixed-policy experiment: both policies encounter the same random worlds. */
export function comparePolicies(s: OperationsScenario, seed: number, first: OperationsDecision, second: OperationsDecision, samples = 64) {
  const n = Math.round(clamp(Number.isFinite(samples) ? samples : 64, 8, 128));
  const a: ReturnType<typeof operationsMetrics>[] = [], b: ReturnType<typeof operationsMetrics>[] = [];
  const serviceDelta: number[] = [], costDelta: number[] = [], carbonDelta: number[] = [];
  let aTarget = 0, bTarget = 0;
  for (let i = 0; i < n; i++) {
    const world = deriveSeed(seed, 'operations-policy-' + i);
    const x = operationsMetrics(replayOperations(s, world, Array.from({ length: s.weeks }, () => first)));
    const y = operationsMetrics(replayOperations(s, world, Array.from({ length: s.weeks }, () => second)));
    a.push(x); b.push(y); serviceDelta.push(y.service - x.service); costDelta.push(y.totalCost - x.totalCost); carbonDelta.push(y.carbon - x.carbon);
    if (x.service >= s.serviceTarget && x.totalCost <= s.costTarget && x.carbon <= s.carbonTarget) aTarget++;
    if (y.service >= s.serviceTarget && y.totalCost <= s.costTarget && y.carbon <= s.carbonTarget) bTarget++;
  }
  const aggregate = (values: typeof a) => ({ service: summarise(values.map(x => x.service)), cost: summarise(values.map(x => x.totalCost)), carbon: summarise(values.map(x => x.carbon)) });
  return { n, first: aggregate(a), second: aggregate(b), paired: { service: summarise(serviceDelta), cost: summarise(costDelta), carbon: summarise(carbonDelta) }, firstTargetRate: aTarget / n, secondTargetRate: bTarget / n };
}
