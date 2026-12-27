/**
 * Shared capstone markets: rounds, locking and clearing.
 *
 * A market-mode assignment has one market. Each team's run is one firm in it.
 * A team's committed quarter waits in sim_market_submissions until every
 * active team has committed (or a facilitator closes the round). The round
 * then clears in one transaction:
 *
 *   lock the market row, then every run in the market in id order (one lock
 *   order everywhere, so concurrent submissions cannot deadlock)
 *   -> clear the round with the engine (order-independent by construction)
 *   -> write each run's decisions, snapshot and state, and the round record.
 *
 * The round record holds every offer and sale, so each run replays exactly on
 * its own (verifyRun) and the debrief benchmark meets the same rivals.
 */
import 'server-only';
import { recordContribution } from './contributions';
import type pg from 'pg';
import { one, q, tx } from './db';
import { badRequest, conflict, notFound } from './errors';
import { hashValue } from './hash';
import { audit } from './audit';
import { hasOrgRole, type Actor } from './auth';
import { rightsOf, commitUnderRights } from './rights';
import { getScenarioVersion } from './scenarios';
import type { MarketContext, MarketOffer } from '@/engine/core/model';
import type { CapstoneConfig, CapstoneState } from '@/engine/capstone/types';
import { stepCapstone, defaultCapstoneDecisions } from '@/engine/capstone/model';
import { clearCapstoneMarket, marketSetup, roundContext, type MarketRound, type MarketSetup } from '@/engine/capstone/market';
import { deriveSeed } from '@/engine/kernel/rng';
import { registerEntry } from './schemas';
import { z } from 'zod';

export interface MarketRow {
  id: string;
  organisation_id: string;
  assignment_id: string;
  seed: string;
  period: number;
  status: 'forming' | 'running' | 'completed';
  setup: MarketSetup | null;
}

interface MarketRun {
  id: string;
  organisation_id: string;
  scenario_version_id: string;
  status: string;
  current_period: number;
  difficulty: CapstoneState['difficulty'];
  state: CapstoneState;
  draft: unknown;
  draft_register: unknown;
  team_id: string | null;
  market_label: string | null;
}

interface SubmissionRow {
  session_id: string;
  period: number;
  submitted_by: string | null;
  decisions: unknown;
  register: unknown[];
  idempotency_key: string;
  request_hash: string;
  closed_by_facilitator: boolean;
}

const MARKET_COLUMNS = 'id, organisation_id, assignment_id, seed, period, status, setup';
const RUN_COLS = 'id, organisation_id, scenario_version_id, team_id, status, current_period, difficulty, state, draft, draft_register, market_label';

/** Each team's own seed: private draws (initiatives, breakdowns, audits) differ between teams. */
export const teamSeed = (marketSeed: number, teamId: string) => deriveSeed(marketSeed, `team:${teamId}`) % 2_147_483_646 || 1;

export async function createMarket(c: pg.PoolClient, assignment: { id: string; organisation_id: string; seed: number }) {
  await c.query('insert into sim_markets (organisation_id, assignment_id, seed) values ($1,$2,$3)', [assignment.organisation_id, assignment.id, assignment.seed]);
}

export async function marketForAssignment(assignmentId: string, db?: pg.PoolClient) {
  return one<MarketRow>(`select ${MARKET_COLUMNS} from sim_markets where assignment_id = $1`, [assignmentId], db);
}

async function lockMarket(c: pg.PoolClient, marketId: string) {
  const m = await one<MarketRow>(`select ${MARKET_COLUMNS} from sim_markets where id = $1 for update`, [marketId], c);
  if (!m) throw notFound('Market not found.');
  const runs = await q<MarketRun>(`select ${RUN_COLS} from sim_sessions where market_id = $1 order by id for update`, [m.id], c);
  return { m, runs };
}

/** Validate a team's decisions before they wait for the round: one team's bad input must not block the market. */
function dryRun(config: CapstoneConfig, s: CapstoneState, decisions: unknown) {
  try {
    stepCapstone(config, s, decisions);
  } catch (e) {
    throw badRequest(e instanceof Error ? e.message : 'The decisions could not be applied.');
  }
}

export interface MarketSubmitInput {
  period: number;
  decisions: unknown;
  register: { category: string; action: unknown; rationale?: string }[];
  idempotencyKey: string;
}

/** A team commits its quarter. Clears the round if it was the last active team to commit. */
export async function submitToMarket(actor: Actor, run: { id: string; market_id: string }, input: MarketSubmitInput, meta: { ip?: string } = {}) {
  const requestHash = hashValue({ period: input.period, decisions: input.decisions, register: input.register });
  return tx(async (c) => {
    const { m, runs } = await lockMarket(c, run.market_id);
    const self = runs.find((r) => r.id === run.id)!;
    const prior =
      (await one<{ period: number; request_hash: string }>('select period, request_hash from sim_decisions where session_id = $1 and idempotency_key = $2', [run.id, input.idempotencyKey], c)) ??
      (await one<{ period: number; request_hash: string }>('select period, request_hash from sim_market_submissions where session_id = $1 and idempotency_key = $2', [run.id, input.idempotencyKey], c));
    if (prior) {
      if (prior.request_hash !== requestHash) throw conflict('This idempotency key was already used for a different submission.');
      return { replayed: true, period: prior.period, cleared: false };
    }
    if (self.status !== 'active') throw conflict('This run has finished; no further quarters can be submitted.');
    if (input.period !== self.current_period + 1 || input.period !== m.period + 1) {
      throw conflict(`The market is deciding quarter ${m.period + 1}; your submission was for quarter ${input.period}. Reload to continue.`, { currentPeriod: self.current_period });
    }
    if (await one('select 1 from sim_market_submissions where session_id = $1 and period = $2', [run.id, input.period], c)) {
      throw conflict('Your team has already committed this quarter. It clears when every team has committed.');
    }
    const version = await getScenarioVersion(self.scenario_version_id, c);
    const config = version.config as CapstoneConfig;
    const decisions = commitUnderRights(await rightsOf(actor, { lab: 'capstone', team_id: self.team_id }, c), self.draft ?? defaultCapstoneDecisions(config, self.state), input.decisions);
    dryRun(config, self.state, decisions);
    const register = input.register.map((r) => ({ ...r, period: input.period }));
    await c.query(
      `insert into sim_market_submissions (organisation_id, market_id, session_id, period, submitted_by, decisions, register, idempotency_key, request_hash)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [self.organisation_id, m.id, run.id, input.period, actor.userId, JSON.stringify(decisions ?? null), JSON.stringify(register), input.idempotencyKey, requestHash],
    );
    await c.query('update sim_sessions set draft = null, draft_register = null, row_version = row_version + 1, updated_at = now() where id = $1', [run.id]);
    await recordContribution(c, { id: run.id, organisation_id: self.organisation_id, team_id: self.team_id }, actor.userId, input.period, 'commit', []);
    await audit({ organisationId: self.organisation_id, actorUserId: actor.userId, action: 'market.commit', entityType: 'sim_session', entityId: run.id, detail: { period: input.period }, ip: meta.ip }, c);
    const cleared = await clearIfReady(c, m, runs, actor.userId, false);
    return { replayed: false, period: input.period, cleared };
  });
}

/** Facilitator closes the round: teams that have not committed are submitted with their saved draft. */
export async function closeRound(actor: Actor, assignmentId: string, expectedPeriod?: number) {
  return tx(async (c) => {
    const a = await one<{ id: string; organisation_id: string }>('select id, organisation_id from assignments where id = $1', [assignmentId], c);
    if (!a || !hasOrgRole(actor, a.organisation_id, ['facilitator', 'admin'])) throw notFound('Assignment not found.');
    const mrow = await marketForAssignment(assignmentId, c);
    if (!mrow) throw badRequest('This assignment is not a shared market.');
    const { m, runs } = await lockMarket(c, mrow.id);
    const active = runs.filter((r) => r.status === 'active');
    if (!active.length) throw conflict('No team in this market is still playing.');
    const period = m.period + 1;
    if (expectedPeriod !== undefined && expectedPeriod !== period) throw conflict(`This market is now deciding quarter ${period}. Reload before closing the round.`);
    const version = await getScenarioVersion(active[0].scenario_version_id, c);
    const config = version.config as CapstoneConfig;
    const existing = await q<{ session_id: string }>('select session_id from sim_market_submissions where market_id = $1 and period = $2', [m.id, period], c);
    const filled: string[] = [];
    for (const r of active) {
      if (existing.some((x) => x.session_id === r.id)) continue;
      let decisions: unknown = r.draft ?? defaultCapstoneDecisions(config, r.state);
      const saved = z.array(registerEntry).max(40).safeParse(r.draft_register ?? []);
      let register = r.draft && saved.success ? saved.data.map((entry) => ({ ...entry, period })) : [];
      try {
        stepCapstone(config, r.state, decisions);
      } catch {
        decisions = defaultCapstoneDecisions(config, r.state);
        register = [];
      }
      const key = `facilitator-close-${period}`;
      await c.query(
        `insert into sim_market_submissions (organisation_id, market_id, session_id, period, submitted_by, decisions, register, idempotency_key, request_hash, closed_by_facilitator)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,true)`,
        [r.organisation_id, m.id, r.id, period, actor.userId, JSON.stringify(decisions), JSON.stringify(register), key, hashValue({ period, decisions, register })],
      );
      filled.push(r.market_label ?? r.id);
    }
    await audit({ organisationId: a.organisation_id, actorUserId: actor.userId, action: 'market.close_round', entityType: 'assignment', entityId: assignmentId, detail: { period, filled } }, c);
    const cleared = await clearIfReady(c, m, runs, actor.userId, true);
    const updated = await marketForAssignment(assignmentId, c);
    return { period, cleared, completed: updated?.status === 'completed', filledFromDraft: filled };
  });
}

async function clearIfReady(c: pg.PoolClient, m: MarketRow, runs: MarketRun[], actorUserId: string, force: boolean): Promise<boolean> {
  const active = runs.filter((r) => r.status === 'active');
  const period = m.period + 1;
  const subs = await q<SubmissionRow>(
    'select session_id, period, submitted_by, decisions, register, idempotency_key, request_hash, closed_by_facilitator from sim_market_submissions where market_id = $1 and period = $2',
    [m.id, period],
    c,
  );
  if (!active.length || active.some((r) => !subs.some((s) => s.session_id === r.id))) {
    if (force) throw conflict('Every team still playing needs a submission before the round can clear.');
    return false;
  }
  const version = await getScenarioVersion(active[0].scenario_version_id, c);
  const config = version.config as CapstoneConfig;
  const seed = Number(m.seed);
  // The market's size is fixed by the teams present when the first round clears.
  const setup = m.setup ?? marketSetup(config, seed, active.length, active[0].difficulty);
  const inputs = [];
  for (const r of active) {
    const inj = await q<{ event_id: string }>('select event_id from sim_injections where session_id = $1 and queued_for = $2 order by created_at', [r.id, period], c);
    inputs.push({ firm: r.id, name: r.market_label ?? 'Executive team', state: r.state, decisions: subs.find((s) => s.session_id === r.id)!.decisions, injected: inj.map((i) => i.event_id) });
  }
  const { states, round } = clearCapstoneMarket(config, seed, setup, inputs);
  for (const r of active) {
    const next = states[r.id];
    const sub = subs.find((s) => s.session_id === r.id)!;
    const record = next.history.at(-1)!;
    const stateHash = hashValue(next);
    await c.query(
      `insert into sim_decisions (organisation_id, session_id, period, submitted_by, decisions, register, idempotency_key, request_hash)
       values ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [r.organisation_id, r.id, period, sub.submitted_by, JSON.stringify(record.decisions), JSON.stringify(sub.register), sub.idempotency_key, sub.request_hash],
    );
    await c.query('insert into sim_snapshots (session_id, period, state_hash, record) values ($1,$2,$3,$4)', [r.id, period, stateHash, JSON.stringify(record)]);
    await c.query(
      `update sim_sessions set state = $2, state_hash = $3, current_period = $4, status = $5, draft = null, draft_register = null,
              row_version = row_version + 1, updated_at = now(), completed_at = case when $5 <> 'active' then now() else completed_at end
        where id = $1`,
      [r.id, JSON.stringify(next), stateHash, next.period, next.status],
    );
  }
  await c.query('insert into sim_market_rounds (market_id, period, round) values ($1,$2,$3)', [m.id, period, JSON.stringify(round)]);
  const stillActive = active.some((r) => states[r.id].status === 'active');
  await c.query("update sim_markets set period = $2, setup = $3, status = $4, updated_at = now() where id = $1", [m.id, period, JSON.stringify(setup), stillActive ? 'running' : 'completed']);
  await audit({ organisationId: m.organisation_id, actorUserId, action: 'market.clear', entityType: 'sim_market', entityId: m.id, detail: { period, teams: active.length } }, c);
  return true;
}

// ---------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------

async function rounds(marketId: string, db?: pg.PoolClient) {
  return (await q<{ period: number; round: MarketRound }>('select period, round from sim_market_rounds where market_id = $1 order by period', [marketId], db)).map((r) => r.round);
}

/** The context each quarter of a team's run was cleared in (verification, debrief, branches). */
export async function marketContexts(marketId: string, firm: string, label: string | null) {
  const m = await one<MarketRow>(`select ${MARKET_COLUMNS} from sim_markets where id = $1`, [marketId]);
  if (!m) throw notFound('Market not found.');
  const rs = await rounds(marketId);
  const seed = Number(m.seed);
  return (period: number): MarketContext | undefined => {
    const r = rs.find((x) => x.period === period);
    return r && r.offers.some((o) => o.firm === firm) ? roundContext(r, seed, firm, label ?? undefined) : undefined;
  };
}

/**
 * Market context for a preview (without the seed, which the preview derives
 * per world). Rivals cannot be known in advance: after a round has cleared
 * they are assumed to repeat their last cleared offer; before the first round
 * they are assumed to match this team's own opening offer.
 */
export async function previewMarket(marketId: string, firm: string, label: string | null, config: CapstoneConfig, s: CapstoneState): Promise<{ context: Omit<MarketContext, 'seed'>; basis: string }> {
  const m = await one<MarketRow>(`select ${MARKET_COLUMNS} from sim_markets where id = $1`, [marketId]);
  if (!m) throw notFound('Market not found.');
  const last = (await rounds(marketId)).at(-1);
  if (last) {
    return {
      context: { firm, name: label ?? undefined, potentialScale: last.setup.potentialScale, shareFactor: last.setup.shareFactor, rivals: last.offers.filter((o) => o.firm !== firm), avgPrice: last.avgPrice },
      basis: 'Other teams are assumed to repeat their last offer to the market; they may not.',
    };
  }
  const teams = (await one<{ n: number }>("select count(*)::int as n from sim_sessions where market_id = $1 and status = 'active'", [marketId]))?.n ?? 1;
  const setup = marketSetup(config, Number(m.seed), Math.max(1, teams), s.difficulty);
  const own = stepCapstone(config, s, defaultCapstoneDecisions(config, s), { market: { seed: Number(m.seed), firm, rivals: [], potentialScale: setup.potentialScale } }).core.history.at(-1)!.market!.offer;
  const rivals: MarketOffer[] = Array.from({ length: Math.max(0, teams - 1) }, (_, i) => ({ ...own, firm: `rival-${i}`, name: `Rival ${i + 1}`, products: own.products.map((p) => ({ ...p, id: `rival-${i}:${p.id}` })) }));
  return {
    context: { firm, name: label ?? undefined, potentialScale: setup.potentialScale, shareFactor: setup.shareFactor, rivals },
    basis: 'Before the first round clears, other teams are assumed to match your opening offer.',
  };
}

/** What a team (or facilitator) may see about the market: names, progress and who has committed. */
export async function marketStatus(marketId: string, viewerRunId: string | null) {
  const m = await one<MarketRow>(`select ${MARKET_COLUMNS} from sim_markets where id = $1`, [marketId]);
  if (!m) return null;
  const runs = await q<{ id: string; status: string; current_period: number; market_label: string | null }>('select id, status, current_period, market_label from sim_sessions where market_id = $1 order by market_label, id', [marketId]);
  const subs = await q<{ session_id: string }>('select session_id from sim_market_submissions where market_id = $1 and period = $2', [marketId, m.period + 1]);
  const active = runs.filter((r) => r.status === 'active');
  return {
    status: m.status,
    period: m.period,
    deciding: m.period + 1,
    teams: runs.map((r) => ({ label: r.market_label ?? 'Executive team', you: r.id === viewerRunId, finished: r.status !== 'active', committed: subs.some((s) => s.session_id === r.id) })),
    committed: active.filter((r) => subs.some((s) => s.session_id === r.id)).length,
    playing: active.length,
    waiting: viewerRunId ? subs.some((s) => s.session_id === viewerRunId) : false,
  };
}

/** Called by createRun for a market-mode assignment. */
export async function joinMarket(c: pg.PoolClient, assignmentId: string, teamId: string) {
  const m = await one<MarketRow>(`select ${MARKET_COLUMNS} from sim_markets where assignment_id = $1 for update`, [assignmentId], c);
  if (!m) throw conflict('The market for this assignment is missing. Ask your facilitator.');
  if (m.status !== 'forming') throw conflict('This market has already started; new teams cannot join it.');
  const team = await one<{ name: string }>('select name from teams where id = $1', [teamId], c);
  return { marketId: m.id, seed: teamSeed(Number(m.seed), teamId), label: team?.name ?? 'Executive team' };
}

