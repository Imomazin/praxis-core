/**
 * Shared market for capstone teams.
 *
 * Each executive team keeps its own enterprise (its own ledger, workforce,
 * supply chain, initiatives and board) but sells into one market with the
 * other teams and the scripted competitors. A round clears in three pure
 * phases, so the result does not depend on the order teams are processed:
 *
 *  1. offer:  each team's quarter is simulated alone to read its offer to the
 *             market (prices, perceived quality, awareness, reach, service,
 *             sustainability, credit terms). The offer is fixed before demand,
 *             so it does not depend on the other teams.
 *  2. demand: each team's quarter is simulated with every rival offer in the
 *             demand model, giving its demand and, through its own stock and
 *             capacity, its sales.
 *  3. final:  each team's quarter is simulated again with rival offers and
 *             rival sales, so market shares and the scripted competitors'
 *             view of the market are the same in every team's world. A team's
 *             own sales do not change between phases 2 and 3.
 *
 * Market-level randomness (economy, demand noise, competitor moves, scenario
 * events) uses the shared market seed; every other draw uses the team's own
 * seed, so teams do not share initiative truths, breakdowns or audit noise.
 * In market mode every sum over firms runs in firm-id order, so the worlds
 * agree to the last bit, not merely to rounding.
 *
 * A round's offers and sales are stored with the round, so any single team's
 * run can be replayed exactly (see `replayMarketTeam`).
 */
import type { MarketContext, MarketOffer } from '../core/model';
import type { CapstoneConfig, CapstoneState } from './types';
import { stepCapstone, initCapstoneState, defaultCapstoneDecisions } from './model';

export interface MarketTeamInput {
  firm: string;
  /** Team name shown to other teams. Never a person's name. */
  name: string;
  state: CapstoneState;
  decisions: unknown;
  injected?: string[];
}

/** Fixed for a market's life. */
export interface MarketSetup {
  teams: number;
  potentialScale: Record<string, number>;
  shareFactor: { teams: number; overall: number; bySegment: Record<string, number> };
}

export interface MarketRound {
  period: number;
  setup: MarketSetup;
  avgPrice: number;
  offers: MarketOffer[];
  sales: Record<string, { units: number; bySegment: Record<string, number> }>;
}

const byFirm = <T extends { firm: string }>(xs: T[]) => [...xs].sort((a, b) => (a.firm < b.firm ? -1 : a.firm > b.firm ? 1 : 0));
const ones = (config: CapstoneConfig) => Object.fromEntries(config.enterprise.segments.map((g) => [g.id, 1]));

/** The market context a team saw in a cleared round. */
export function roundContext(round: MarketRound, seed: number, firm: string, name?: string): MarketContext {
  return {
    seed,
    firm,
    ...(name ? { name } : {}),
    potentialScale: round.setup.potentialScale,
    shareFactor: round.setup.shareFactor,
    rivals: round.offers.filter((o) => o.firm !== firm),
    avgPrice: round.avgPrice,
    rivalSales: Object.fromEntries(Object.entries(round.sales).filter(([f]) => f !== firm)),
  };
}

/**
 * Clear one quarter for every active team in the market. All teams must be
 * at the same period. Returns each team's new state and the round record.
 * A team that has finished (for example, become insolvent) leaves the market.
 */
export function clearCapstoneMarket(config: CapstoneConfig, seed: number, setup: MarketSetup, input: MarketTeamInput[]): { states: Record<string, CapstoneState>; round: MarketRound } {
  const teams = byFirm(input);
  if (!teams.length) throw new Error('A market round needs at least one team.');
  if (new Set(teams.map((t) => t.firm)).size !== teams.length) throw new Error('Firm ids in a market must be unique.');
  const period = teams[0].state.period + 1;
  for (const t of teams) {
    if (t.state.status !== 'active') throw new Error(`${t.name} has finished and cannot take part in this round.`);
    if (t.state.period + 1 !== period) throw new Error(`${t.name} is at a different quarter from the rest of the market.`);
  }
  const base = { seed, potentialScale: setup.potentialScale, shareFactor: setup.shareFactor };
  const step = (t: MarketTeamInput, market: MarketContext) => stepCapstone(config, t.state, t.decisions, { injectEvents: t.injected ?? [], market });

  // 1. Offers
  const offers = teams.map((t) => step(t, { ...base, firm: t.firm, name: t.name, rivals: [] }).core.history.at(-1)!.market!.offer);
  const avgPrice = offers.reduce((a, o) => a + o.avgPrice, 0) / offers.length;
  // 2. Demand and sales
  const sales: MarketRound['sales'] = {};
  for (const t of teams) {
    const r = step(t, { ...base, firm: t.firm, name: t.name, rivals: offers.filter((o) => o.firm !== t.firm), avgPrice });
    sales[t.firm] = r.core.history.at(-1)!.market!.sales;
  }
  const round: MarketRound = { period, setup, avgPrice, offers, sales };
  // 3. Final
  const states: Record<string, CapstoneState> = {};
  for (const t of teams) states[t.firm] = step(t, roundContext(round, seed, t.firm, t.name));
  return { states, round };
}

/**
 * The market for `teams` executive teams, fixed when the market is created
 * and measured with the engine itself on the opening quarter:
 *
 * - potentialScale: one firm alone against the same firm beside `teams - 1`
 *   identical copies. Each team then opens with the demand one firm has in
 *   the calibrated scenario, and the scripted competitors and the
 *   no-purchase option keep theirs.
 * - shareFactor: the share each of `teams` identical teams then holds,
 *   relative to the single firm's share, so the board can restate share
 *   targets fairly ("34%" alone is about 20% with three teams).
 *
 * Symmetric teams therefore start on the calibrated footing; from there the
 * market rewards whoever competes better.
 */
export function marketSetup(config: CapstoneConfig, seed: number, teams: number, difficulty: CapstoneState['difficulty'] = 'intermediate'): MarketSetup {
  const one = ones(config);
  const flat = { teams: 1, overall: 1, bySegment: one };
  if (teams <= 1) return { teams: 1, potentialScale: one, shareFactor: flat };
  const s = initCapstoneState(config, { scenarioId: 'market-setup', scenarioVersion: 0, seed, difficulty });
  const d = defaultCapstoneDecisions(config, s);
  const ctx: MarketContext = { seed, firm: 'probe', rivals: [], potentialScale: one };
  const alone = stepCapstone(config, s, d, { market: ctx }).core.history.at(-1)!;
  const offer = alone.market!.offer;
  const clones: MarketOffer[] = Array.from({ length: teams - 1 }, (_, i) => ({ ...offer, firm: `probe-${i}`, products: offer.products.map((p) => ({ ...p, id: `probe-${i}:${p.id}` })) }));
  const crowded = stepCapstone(config, s, d, { market: { ...ctx, rivals: clones } }).core.history.at(-1)!;
  const potentialScale = Object.fromEntries(
    config.enterprise.segments.map((g) => {
      const a = alone.segments.find((x) => x.segmentId === g.id)!.playerDemand;
      const b = crowded.segments.find((x) => x.segmentId === g.id)!.playerDemand;
      return [g.id, a > 0 && b > 0 ? a / b : 1];
    }),
  );
  // An even round at that size, to read the share a fair split gives.
  const even = clearCapstoneMarket(config, seed, { teams, potentialScale, shareFactor: flat }, Array.from({ length: teams }, (_, i) => ({ firm: `even-${i}`, name: `even-${i}`, state: s, decisions: d })));
  const solo = clearCapstoneMarket(config, seed, { teams: 1, potentialScale: one, shareFactor: flat }, [{ firm: 'even-0', name: 'even-0', state: s, decisions: d }]);
  const a = even.states['even-0'].core.history[0];
  const b = solo.states['even-0'].core.history[0];
  const ratio = (x: number, y: number) => (y > 0 ? x / y : 1);
  return {
    teams,
    potentialScale,
    shareFactor: {
      teams,
      overall: ratio(a.kpis.marketShare, b.kpis.marketShare),
      bySegment: Object.fromEntries(config.enterprise.segments.map((g) => [g.id, ratio(a.segments.find((x) => x.segmentId === g.id)!.playerShare, b.segments.find((x) => x.segmentId === g.id)!.playerShare)])),
    },
  };
}

/** Replay one team's quarter from a stored round (verification and debrief). */
export function replayMarketTeam(config: CapstoneConfig, state: CapstoneState, decisions: unknown, injected: string[], round: MarketRound, seed: number, firm: string, name?: string): CapstoneState {
  return stepCapstone(config, state, decisions, { injectEvents: injected, market: roundContext(round, seed, firm, name) });
}
