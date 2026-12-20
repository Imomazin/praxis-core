/**
 * Critical Path Method and schedule risk analysis.
 *
 * Pure functions over an activity-on-node network. Durations are in weeks.
 * The forward pass gives earliest start/finish, the backward pass latest
 * start/finish; total float = LS - ES, free float = min(ES of successors) - EF.
 * Activities with (near) zero total float are critical.
 */
import { stream } from '../kernel/rng';
import { summarise, type Distribution } from '../kernel/math';

export interface NetworkNode {
  id: string;
  duration: number;
  predecessors: string[];
  /** Earliest the node may start (e.g. "now" for in-progress work). */
  notBefore?: number;
}

export interface CpmNode {
  id: string;
  duration: number;
  es: number;
  ef: number;
  ls: number;
  lf: number;
  totalFloat: number;
  freeFloat: number;
  critical: boolean;
}

export interface CpmResult {
  nodes: Record<string, CpmNode>;
  order: string[];
  finish: number;
  criticalPath: string[];
}

const EPS = 1e-6;

/** Topological order (Kahn). Throws on cycles or unknown predecessors. */
export function topoOrder(nodes: readonly NetworkNode[]): string[] {
  const ids = new Set(nodes.map((n) => n.id));
  const indeg = new Map<string, number>();
  const succ = new Map<string, string[]>();
  for (const n of nodes) {
    indeg.set(n.id, 0);
    succ.set(n.id, []);
  }
  for (const n of nodes) {
    for (const p of n.predecessors) {
      if (!ids.has(p)) throw new Error(`Activity ${n.id} depends on unknown activity ${p}`);
      indeg.set(n.id, (indeg.get(n.id) ?? 0) + 1);
      succ.get(p)!.push(n.id);
    }
  }
  const queue = nodes.filter((n) => indeg.get(n.id) === 0).map((n) => n.id);
  const order: string[] = [];
  while (queue.length) {
    const id = queue.shift()!;
    order.push(id);
    for (const s of succ.get(id)!) {
      indeg.set(s, indeg.get(s)! - 1);
      if (indeg.get(s) === 0) queue.push(s);
    }
  }
  if (order.length !== nodes.length) throw new Error('The activity network contains a dependency cycle.');
  return order;
}

export function computeCpm(nodes: readonly NetworkNode[], start = 0): CpmResult {
  const order = topoOrder(nodes);
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const succ = new Map<string, string[]>(nodes.map((n) => [n.id, []]));
  for (const n of nodes) for (const p of n.predecessors) succ.get(p)!.push(n.id);
  const out: Record<string, CpmNode> = {};
  for (const id of order) {
    const n = byId.get(id)!;
    const es = Math.max(start, n.notBefore ?? start, ...n.predecessors.map((p) => out[p].ef));
    out[id] = { id, duration: n.duration, es, ef: es + n.duration, ls: 0, lf: 0, totalFloat: 0, freeFloat: 0, critical: false };
  }
  const finish = Math.max(start, ...order.map((id) => out[id].ef));
  for (const id of [...order].reverse()) {
    const ss = succ.get(id)!;
    const lf = ss.length ? Math.min(...ss.map((s) => out[s].ls)) : finish;
    out[id].lf = lf;
    out[id].ls = lf - out[id].duration;
    out[id].totalFloat = out[id].ls - out[id].es;
    out[id].freeFloat = (ss.length ? Math.min(...ss.map((s) => out[s].es)) : finish) - out[id].ef;
    out[id].critical = out[id].totalFloat < EPS + 1e-9 && out[id].duration > EPS;
  }
  // Trace one critical path from start to finish.
  const criticalPath: string[] = [];
  let cur = order.filter((id) => out[id].critical && byId.get(id)!.predecessors.every((p) => !out[p].critical || out[p].ef < out[id].es - EPS));
  let node = cur.sort((a, b) => out[a].es - out[b].es)[0];
  const seen = new Set<string>();
  while (node && !seen.has(node)) {
    seen.add(node);
    criticalPath.push(node);
    const next = succ
      .get(node)!
      .filter((s) => out[s].critical && Math.abs(out[s].es - out[node].ef) < 1e-6)
      .sort((a, b) => out[b].duration - out[a].duration)[0];
    node = next;
  }
  return { nodes: out, order, finish, criticalPath };
}

export interface ScheduleRiskInput extends NetworkNode {
  /** Triangular duration range (weeks). */
  optimistic: number;
  likely: number;
  pessimistic: number;
}

export interface ScheduleRiskResult {
  replicates: number;
  finish: Distribution;
  p50: number;
  p80: number;
  deterministicFinish: number;
  /** Probability of finishing on or before each week in the sampled range. */
  cdf: { week: number; probability: number }[];
  /** Share of replicates in which the activity lay on the critical path. */
  criticality: Record<string, number>;
  /** Probability of meeting a target finish week (if supplied). */
  probabilityOfTarget?: number;
}

/**
 * Monte Carlo schedule risk analysis: sample each duration from its
 * triangular distribution, re-run CPM, and summarise the finish distribution
 * and each activity's criticality index.
 */
export function scheduleRisk(
  nodes: readonly ScheduleRiskInput[],
  opts: { seed: number; replicates?: number; start?: number; target?: number },
): ScheduleRiskResult {
  const n = opts.replicates ?? 500;
  const start = opts.start ?? 0;
  const rng = stream(opts.seed, 0, 'schedule-risk');
  const finishes: number[] = [];
  const crit: Record<string, number> = Object.fromEntries(nodes.map((x) => [x.id, 0]));
  for (let i = 0; i < n; i++) {
    const sample = nodes.map((x) => ({
      ...x,
      duration: x.pessimistic - x.optimistic < 1e-9 ? x.likely : rng.triangular(x.optimistic, x.likely, x.pessimistic),
    }));
    const r = computeCpm(sample, start);
    finishes.push(r.finish);
    for (const id of Object.keys(r.nodes)) if (r.nodes[id].critical) crit[id]++;
  }
  const sorted = [...finishes].sort((a, b) => a - b);
  const dist = summarise(finishes);
  const lo = Math.floor(sorted[0]);
  const hi = Math.ceil(sorted[sorted.length - 1]);
  const cdf: ScheduleRiskResult['cdf'] = [];
  for (let w = lo; w <= hi; w++) cdf.push({ week: w, probability: sorted.filter((f) => f <= w + 1e-9).length / n });
  return {
    replicates: n,
    finish: dist,
    p50: dist.p50,
    p80: dist.p80,
    deterministicFinish: computeCpm(nodes.map((x) => ({ ...x, duration: x.likely })), start).finish,
    cdf,
    criticality: Object.fromEntries(Object.entries(crit).map(([k, v]) => [k, v / n])),
    probabilityOfTarget: opts.target === undefined ? undefined : sorted.filter((f) => f <= opts.target! + 1e-9).length / n,
  };
}
