/**
 * Capstone previews (during play) and counterfactual branches (after the run).
 *
 * The capstone's teaching point is that the truth about initiatives and some
 * events is hidden and must be uncovered. A preview that simulated the run's
 * actual world would let a participant read that truth off the preview, e.g.
 * by comparing "continue" with "cancel". So the preview simulates the world
 * as the participant's own information describes it (the information set):
 *
 * - no unannounced events: every scenario event that has not yet fired is
 *   removed, and instructor events queued for the run are dropped;
 * - every running initiative's true cost, duration, progress and reporting
 *   bias are discarded and redrawn in each world from a published
 *   reference-class prior (PREVIEW_PRIOR), conditioned on what the
 *   participant knows: the business case, spend to date, quarters active and
 *   pace, and the latest independent audit if one was commissioned;
 * - initiatives proposed in the draft are drawn from the same published prior
 *   rather than the scenario's hidden uncertainty parameters;
 * - strategic fit uses the published label (strong fit, fits, neutral,
 *   conflicts), not the hidden numeric weight.
 *
 * Residual, documented in docs/security/hidden-state.md: CORE's latent
 * market and competitor state, modifiers from events that have already fired,
 * and the size of benefits already announced as arriving next quarter are
 * simulated as they are; these are the same for every preview and are
 * revealed by the next quarter's results anyway.
 *
 * Tested property: the preview is unchanged when the run's hidden truths and
 * unfired events are changed (tests/engine/capstone-analysis.test.ts).
 */
import { deriveSeed, stream } from '../kernel/rng';
import type { MarketContext } from '../core/model';
import { cloneState, summarise, sum } from '../kernel/math';
import type { CapstoneConfig, CapstoneDecisions, CapstoneState, Posture, ProjectAction } from './types';
import { sanitiseCapstoneDecisions, stepCapstone } from './model';

/** Published reference-class prior for initiative delivery (see docs/scenarios/capstone-kestrel.md). */
export const PREVIEW_PRIOR = {
  /** Median overrun: costs and durations of comparable programmes tend to exceed their business cases. */
  costBias: 0.06,
  durationBias: 0.08,
  /** Log-normal spread. */
  costSpread: 0.2,
  durationSpread: 0.3,
  /** Reporting optimism range (percentage points of progress). */
  reportingBias: [0.05, 0.2] as const,
};

const FIT_VALUE: Record<string, number> = { 'strong fit': 0.6, fits: 0.3, neutral: 0, conflicts: -0.5 };
const fitLabel = (v: number) => (v >= 0.5 ? 'strong fit' : v >= 0.15 ? 'fits' : v > -0.15 ? 'neutral' : 'conflicts');
const ACCEL_SPEED = 1.4;

/** The scenario as a participant could know it: no unfired events, public-level parameters only. */
export function informationConfig(config: CapstoneConfig, s: CapstoneState): CapstoneConfig {
  const fired = new Set(Object.keys(s.core.events.fired));
  return {
    ...config,
    enterprise: { ...config.enterprise, events: config.enterprise.events.filter((e) => fired.has(e.id)) },
    initiatives: config.initiatives.map((i) => ({
      ...i,
      costUncertainty: PREVIEW_PRIOR.costSpread,
      durationUncertainty: PREVIEW_PRIOR.durationSpread,
      strategicFit: Object.fromEntries(Object.entries(i.strategicFit).map(([k, v]) => [k, FIT_VALUE[fitLabel(v)]])) as Record<Posture, number>,
    })),
  };
}

/** Replace every running project's hidden truth with a draw conditioned on the participant's information. */
export function informationState(s: CapstoneState, seed: number): CapstoneState {
  const x = cloneState(s);
  x.seed = seed;
  x.core = { ...x.core, seed: deriveSeed(seed, 'core') };
  x.core.events = { ...x.core.events, queued: [] };
  for (const p of x.projects) {
    if (p.status !== 'active' && p.status !== 'paused') continue;
    const rs = stream(seed, s.period, `preview:project:${p.id}`);
    // Quarters of work done so far in standard-pace equivalents. The quarters a
    // project was active are public (its reported log); so is the pace chosen.
    const done = p.progressLog.reduce((acc, x) => acc + (s.history[x.period - 1]?.decisions.board.projects[p.id] === 'accelerate' ? ACCEL_SPEED : 1), 0);
    let trueQuarters: number;
    let trueCost: number;
    let progress: number;
    if (p.audit) {
      // An audit fixes progress and an estimate at completion at the audit date.
      const sinceAudit = p.progressLog.filter((x) => x.period > p.audit!.period).length;
      const remainingAtAudit = Math.max(1, p.audit.remainingQuarters);
      trueQuarters = Math.max(1, Math.round(remainingAtAudit / Math.max(0.05, 1 - p.audit.auditedProgress)));
      progress = Math.min(0.97, p.audit.auditedProgress + sinceAudit / trueQuarters);
      trueCost = Math.max(p.spent, p.audit.estimateAtCompletion * Math.exp(rs.normal(0, 0.05)));
    } else {
      trueQuarters = Math.max(1, Math.round(p.plannedQuarters * Math.exp(rs.normal(PREVIEW_PRIOR.durationBias, PREVIEW_PRIOR.durationSpread))));
      trueQuarters = Math.max(trueQuarters, Math.ceil(done + 1e-9));
      progress = Math.min(0.97, done / trueQuarters);
      trueCost = Math.max(p.spent * 1.02, p.plannedBudget * Math.exp(rs.normal(PREVIEW_PRIOR.costBias, PREVIEW_PRIOR.costSpread)));
    }
    p.trueQuarters = trueQuarters;
    p.trueCost = trueCost;
    p.trueProgress = progress;
    p.reportingBias = rs.uniform(PREVIEW_PRIOR.reportingBias[0], PREVIEW_PRIOR.reportingBias[1]);
    p.progressLog = [];
  }
  // Intelligence findings play no part in the step; drop them so nothing hidden is carried.
  x.intel = x.intel.map(({ finding: _f, ...rest }) => rest);
  return x;
}

export interface CapstonePreview {
  worlds: number;
  quarter: number;
  metrics: {
    revenue: ReturnType<typeof summarise>;
    netIncome: ReturnType<typeof summarise>;
    cash: ReturnType<typeof summarise>;
    programmeSpend: ReturnType<typeof summarise>;
    boardConfidence: ReturnType<typeof summarise>;
  };
  probabilityRevolver: number;
  probabilityEmergency: number;
  /** Board decisions on the draft's proposals (deterministic: they depend on current confidence). */
  proposals: { initiativeId: string; approved: boolean; reason: string }[];
  /** Chance each running initiative completes this quarter under the published prior. */
  completion: { projectId: string; name: string; probability: number }[];
  basis: string;
}

/** One-quarter preview of a draft across `n` information-set worlds. Never changes the run. */
export function previewCapstone(config: CapstoneConfig, s: CapstoneState, draft: unknown, n = 60, market?: Omit<MarketContext, 'seed'>): CapstonePreview {
  if (s.status !== 'active') throw new Error('The campaign has ended.');
  const info = informationConfig(config, s);
  const d: CapstoneDecisions = sanitiseCapstoneDecisions(config, s, draft);
  // Investigations reveal findings; a preview must not, so they are left out.
  const dd: CapstoneDecisions = { ...d, intelligence: { investigate: [] } };
  const cols = { revenue: [] as number[], netIncome: [] as number[], cash: [] as number[], programmeSpend: [] as number[], boardConfidence: [] as number[] };
  let rev = 0;
  let emer = 0;
  const done: Record<string, number> = {};
  let proposals: CapstonePreview['proposals'] = [];
  for (let i = 0; i < n; i++) {
    const w = informationState(s, deriveSeed(s.seed, `capstone-preview-${s.period}-${i}`));
    // In a shared market, rivals are assumed to repeat their last cleared offer (they cannot be known in advance).
    const r = stepCapstone(info, w, dd, market ? { market: { ...market, seed: deriveSeed(w.seed, 'market') } } : {});
    const k = r.core.history.at(-1)!;
    const h = r.history.at(-1)!;
    cols.revenue.push(k.kpis.revenue);
    cols.netIncome.push(k.kpis.netIncome);
    cols.cash.push(k.kpis.cash);
    cols.programmeSpend.push(h.programmeSpend.capex + h.programmeSpend.opex);
    cols.boardConfidence.push(r.board.confidence);
    if (k.statements.balance.revolver > 0) rev++;
    if (k.statements.balance.emergencyLoan > 0) emer++;
    for (const id of h.completed) done[id] = (done[id] ?? 0) + 1;
    if (i === 0) proposals = h.proposals;
  }
  return {
    worlds: n,
    quarter: s.period + 1,
    metrics: {
      revenue: summarise(cols.revenue),
      netIncome: summarise(cols.netIncome),
      cash: summarise(cols.cash),
      programmeSpend: summarise(cols.programmeSpend),
      boardConfidence: summarise(cols.boardConfidence),
    },
    probabilityRevolver: rev / n,
    probabilityEmergency: emer / n,
    proposals,
    completion: s.projects.filter((p) => p.status === 'active' || p.status === 'paused').map((p) => ({ projectId: p.id, name: p.name, probability: (done[p.id] ?? 0) / n })),
    basis:
      'Simulated from your information only: unannounced events are left out, and each running initiative’s cost, duration and progress are redrawn from the published reference-class prior, using your reports, spend and any audits. Investigations are not included. A distribution from the model, not a forecast.',
  };
}

// ---------------------------------------------------------------------------
// Counterfactual branches (after the run ends: the truth is revealed by then)
// ---------------------------------------------------------------------------

export interface CapstoneBranchInput {
  posture?: Posture | null;
  propose?: string[];
  /** Actions keyed by initiative id (stable across branches; project ids are not). */
  initiatives?: Record<string, ProjectAction>;
}

export interface CapstoneBranchSummary {
  cumulativeNetIncome: number;
  cumulativeEconomicProfit: number;
  closingCash: number;
  boardConfidence: number;
  programmeSpend: number;
  initiativesCompleted: string[];
  status: string;
}

export interface CapstoneCounterfactual {
  kind: 'open-loop';
  fromPeriod: number;
  original: CapstoneBranchSummary;
  branch: CapstoneBranchSummary;
  quarters: { period: number; original: { netIncome: number; cash: number; confidence: number }; branch: { netIncome: number; cash: number; confidence: number } }[];
  notes: string[];
}

function summaryOf(s: CapstoneState): CapstoneBranchSummary {
  return {
    cumulativeNetIncome: sum(s.core.history.map((h) => h.kpis.netIncome)),
    cumulativeEconomicProfit: sum(s.core.history.map((h) => h.kpis.economicProfit)),
    closingCash: s.core.history.at(-1)?.kpis.cash ?? 0,
    boardConfidence: s.board.confidence,
    programmeSpend: sum(s.projects.map((p) => p.spent)),
    initiativesCompleted: s.projects.filter((p) => p.status === 'completed').map((p) => p.name),
    status: s.status,
  };
}

/** Re-key project actions from the original run's project ids to the branch's, by initiative. */
function rekey(actions: Record<string, ProjectAction>, from: CapstoneState, to: CapstoneState): Record<string, ProjectAction> {
  const out: Record<string, ProjectAction> = {};
  for (const [pid, a] of Object.entries(actions)) {
    const init = from.projects.find((p) => p.id === pid)?.initiativeId;
    const target = init && to.projects.find((p) => p.initiativeId === init && (p.status === 'active' || p.status === 'paused'));
    if (target) out[target.id] = a;
  }
  return out;
}

/**
 * Change the board's choices in one quarter and replay the rest of the
 * campaign in the same world (same seed, same instructor events), holding the
 * original operating decisions. Later sponsor actions follow the initiative,
 * so "cancel ERP in Q6" still applies if ERP was approved a quarter later in
 * the branch. Investigations follow their item where it still exists.
 */
export function capstoneCounterfactual(
  config: CapstoneConfig,
  initial: CapstoneState,
  completed: CapstoneState,
  fromPeriod: number,
  input: CapstoneBranchInput,
  /** Shared market: the round each quarter was cleared in. Rivals are held as they actually played. */
  marketFor?: (period: number) => MarketContext | undefined,
): CapstoneCounterfactual {
  const opt = (p: number, injected: string[]) => {
    const market = marketFor?.(p);
    return { injectEvents: injected, ...(market ? { market } : {}) };
  };
  const n = completed.history.length;
  if (!Number.isInteger(fromPeriod) || fromPeriod < 1 || fromPeriod > n) throw new Error(`Choose a quarter between 1 and ${n}.`);
  // Replay the original to rebuild the state at each quarter (needed to re-key ids).
  const originals: CapstoneState[] = [cloneState(initial)];
  for (const h of completed.history) originals.push(stepCapstone(config, originals.at(-1)!, h.decisions, opt(h.period, h.injected)));
  let s = originals[fromPeriod - 1];
  const notes: string[] = [];
  for (let p = fromPeriod; p <= n && s.status === 'active'; p++) {
    const h = completed.history[p - 1];
    const before = originals[p - 1];
    const orig = h.decisions;
    let board: CapstoneDecisions['board'];
    if (p === fromPeriod) {
      const byInit: Record<string, ProjectAction> = {};
      for (const [init, a] of Object.entries(input.initiatives ?? {})) {
        const target = s.projects.find((x) => x.initiativeId === init && (x.status === 'active' || x.status === 'paused'));
        if (target) byInit[target.id] = a;
        else notes.push(`No running initiative ${init} in quarter ${p}; the action was ignored.`);
      }
      board = {
        posture: input.posture === undefined ? orig.board.posture : input.posture,
        propose: input.propose ?? orig.board.propose,
        projects: { ...rekey(orig.board.projects, before, s), ...byInit },
      };
    } else {
      board = { ...orig.board, projects: rekey(orig.board.projects, before, s) };
    }
    const intelIds = new Set(s.intel.map((i) => i.id));
    const d: CapstoneDecisions = { core: orig.core, board, intelligence: { investigate: orig.intelligence.investigate.filter((id) => intelIds.has(id)) } };
    s = stepCapstone(config, s, d, opt(p, h.injected));
  }
  const original = completed;
  const quarters = s.core.history.slice(fromPeriod - 1).map((h, i) => {
    const o = original.core.history[fromPeriod - 1 + i];
    return {
      period: h.period,
      original: { netIncome: o.kpis.netIncome, cash: o.kpis.cash, confidence: original.board.history[fromPeriod - 1 + i]?.confidence ?? 0 },
      branch: { netIncome: h.kpis.netIncome, cash: h.kpis.cash, confidence: s.board.history[fromPeriod - 1 + i]?.confidence ?? 0 },
    };
  });
  if (marketFor) notes.push('Shared market: the other teams are held to what they actually did, so they do not react to the change.');
  notes.push('Open-loop: your original operating decisions and later board choices are replayed unchanged, so the branch does not show how you would have adapted. It describes this model, not real-world causality.');
  return { kind: 'open-loop', fromPeriod, original: summaryOf(original), branch: summaryOf(s), quarters, notes: [...new Set(notes)] };
}

