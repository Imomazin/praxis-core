import { describe, expect, it } from 'vitest';
import { CAPSTONE_SCENARIOS } from '@/engine/capstone/scenarios';
import { initCapstoneState, defaultCapstoneDecisions } from '@/engine/capstone/model';
import { clearCapstoneMarket, replayMarketTeam, marketSetup, type MarketRound } from '@/engine/capstone/market';
import type { CapstoneDecisions, CapstoneState } from '@/engine/capstone/types';
import { deriveSeed } from '@/engine/kernel/rng';

const sc = CAPSTONE_SCENARIOS[0];
const config = sc.config;
const MARKET_SEED = 4040;
const FIRMS = [
  { firm: 'team-a', name: 'Team A', priceFactor: 0.88, propose: ['erp'] },
  { firm: 'team-b', name: 'Team B', priceFactor: 1.0, propose: ['academy'] },
  { firm: 'team-c', name: 'Team C', priceFactor: 1.12, propose: ['erp'] },
];
type Firm = (typeof FIRMS)[number];

const init = (f: Firm) => initCapstoneState(config, { scenarioId: sc.meta.id, scenarioVersion: 1, seed: deriveSeed(MARKET_SEED, f.firm), difficulty: 'intermediate' });
function decide(f: Firm, s: CapstoneState): CapstoneDecisions {
  const d = defaultCapstoneDecisions(config, s);
  if (s.period === 0) {
    d.board.posture = 'cost';
    d.board.propose = f.propose;
    for (const p of Object.values(d.core.commercial.products)) p.price = Math.round(p.price * f.priceFactor);
  }
  return d;
}

function play(firms: Firm[], order: (xs: Firm[]) => Firm[] = (x) => x) {
  const scale = marketSetup(config, MARKET_SEED, firms.length);
  let states = Object.fromEntries(firms.map((f) => [f.firm, init(f)])) as Record<string, CapstoneState>;
  const initial = { ...states };
  const rounds: MarketRound[] = [];
  const decisions: Record<string, unknown[]> = Object.fromEntries(firms.map((f) => [f.firm, []]));
  const joined: Record<string, number[]> = Object.fromEntries(firms.map((f) => [f.firm, []]));
  while (Object.values(states).some((s) => s.status === 'active')) {
    const active = order(firms).filter((f) => states[f.firm].status === 'active');
    const input = active.map((f) => {
      const d = decide(f, states[f.firm]);
      decisions[f.firm].push(d);
      joined[f.firm].push(rounds.length);
      return { firm: f.firm, name: f.name, state: states[f.firm], decisions: d };
    });
    const r = clearCapstoneMarket(config, MARKET_SEED, scale, input);
    states = { ...states, ...r.states };
    rounds.push(r.round);
  }
  return { initial, states, rounds, decisions, joined };
}

describe('shared capstone market', () => {
  const game = play(FIRMS);

  it('sizes the market so symmetric teams open on the single-firm footing', () => {
    const scale = marketSetup(config, MARKET_SEED, 3);
    for (const v of Object.values(scale.potentialScale)) expect(v).toBeGreaterThan(1);
    expect(scale.shareFactor.overall).toBeGreaterThan(0.4);
    expect(scale.shareFactor.overall).toBeLessThan(0.8);
    const s = init(FIRMS[1]);
    const d = defaultCapstoneDecisions(config, s);
    const teams = ['t1', 't2', 't3'].map((firm) => ({ firm, name: firm, state: s, decisions: d }));
    const shared = clearCapstoneMarket(config, MARKET_SEED, scale, teams).states.t1.core.history[0];
    const alone = clearCapstoneMarket(config, MARKET_SEED, marketSetup(config, MARKET_SEED, 1), [teams[0]]).states.t1.core.history[0];
    for (const seg of alone.segments) expect(shared.segments.find((x) => x.segmentId === seg.segmentId)!.playerDemand).toBeCloseTo(seg.playerDemand, 6);
  });

  it('runs the whole campaign with every team in one market', () => {
    expect(game.rounds.length).toBe(game.initial['team-a'].totalPeriods);
    for (const s of Object.values(game.states)) expect(s.status).not.toBe('active');
    // A team that fails leaves the market; the others play on.
    for (const r of game.rounds) expect(r.offers.length).toBeGreaterThanOrEqual(1);
  });

  it('keeps one market: the economy and the scripted competitors are identical in every team’s world', () => {
    // Compare teams that finished the campaign (a failed team's world stops when it fails).
    const done = Object.values(game.states).filter((s) => s.period === game.rounds.length);
    expect(done.length).toBeGreaterThanOrEqual(2);
    const [a, ...rest] = done;
    for (const b of rest) {
      expect(b.core.economy).toEqual(a.core.economy);
      expect(b.core.competitors).toEqual(a.core.competitors);
    }
  });

  it('agrees on shares: each world’s segment shares sum to 1, and every world reports the same share for each team', () => {
    for (let q = 0; q < game.rounds.length; q++) {
      const present = FIRMS.filter((f) => game.joined[f.firm].includes(q));
      const worlds = present.map((f) => game.states[f.firm].core.history[q]);
      for (const w of worlds) for (const seg of w.segments) expect(Object.values(seg.shares).reduce((x, y) => x + y, 0)).toBeCloseTo(1, 9);
      for (const [i, f] of present.entries()) {
        for (const [j, other] of worlds.entries()) {
          if (i === j) continue;
          for (const seg of other.segments) expect(seg.shares[f.firm]).toBeCloseTo(worlds[i].segments.find((x) => x.segmentId === seg.segmentId)!.playerShare, 9);
        }
      }
    }
  });

  it('is independent of the order teams are submitted in', () => {
    const reversed = play(FIRMS, (xs) => [...xs].reverse());
    expect(JSON.stringify(reversed.states)).toBe(JSON.stringify(game.states));
    expect(JSON.stringify(reversed.rounds)).toBe(JSON.stringify(game.rounds));
  });

  it('replays any one team exactly from its decisions and the stored rounds', () => {
    for (const f of FIRMS) {
      let s = game.initial[f.firm];
      game.joined[f.firm].forEach((q, i) => (s = replayMarketTeam(config, s, game.decisions[f.firm][i], [], game.rounds[q], MARKET_SEED, f.firm, f.name)));
      expect(JSON.stringify(s)).toBe(JSON.stringify(game.states[f.firm]));
    }
  });

  it('records the same offer in phase 1 as in the final quarter', () => {
    game.rounds.forEach((r, i) => {
      for (const o of r.offers) expect(game.states[o.firm].core.history[i].market!.offer).toEqual(o);
    });
    // Board share targets are restated for the number of teams.
    const reasons = game.states['team-b'].board.history.flatMap((h) => h.reasons).join(' ');
    expect(reasons).toMatch(/Market share at least 34% \(\d+% with 3 teams in the market\)/);
  });

  it('teams really compete: a rival’s deep price cut takes demand from the others', () => {
    const calm = play([FIRMS[1], { ...FIRMS[2], priceFactor: 1.0 }]);
    const war = play([FIRMS[1], { ...FIRMS[2], priceFactor: 0.75 }]);
    const units = (g: ReturnType<typeof play>) => g.states['team-b'].core.history[0].market!.sales.units;
    const demand = (g: ReturnType<typeof play>) => g.states['team-b'].core.history[0].segments.reduce((a, x) => a + x.playerDemand, 0);
    expect(demand(war)).toBeLessThan(demand(calm));
    expect(units(war)).toBeLessThanOrEqual(units(calm));
  });

  it('does not share hidden initiative truths between teams that approve the same initiative', () => {
    const a = game.states['team-a'].projects.find((p) => p.initiativeId === 'erp');
    const c = game.states['team-c'].projects.find((p) => p.initiativeId === 'erp');
    expect(a && c).toBeTruthy();
    expect(a!.trueCost).not.toBe(c!.trueCost);
  });

  it('shows rival teams to each team only as price and an estimated share', () => {
    const rec = game.states['team-a'].core.history[2].market!;
    expect(rec.rivals.map((r) => r.firm)).toEqual(['team-b', 'team-c']);
    for (const r of rec.rivals) expect(Object.keys(r).sort()).toEqual(['avgPrice', 'firm', 'name', 'shareEstimate']);
  });

  it('rejects teams at different quarters and duplicate firm ids', () => {
    const s0 = init(FIRMS[0]);
    const one = marketSetup(config, MARKET_SEED, 1);
    const s1 = clearCapstoneMarket(config, MARKET_SEED, one, [{ firm: 'x', name: 'X', state: s0, decisions: decide(FIRMS[0], s0) }]).states.x;
    expect(() => clearCapstoneMarket(config, MARKET_SEED, one, [{ firm: 'x', name: 'X', state: s0, decisions: {} }, { firm: 'y', name: 'Y', state: s1, decisions: {} }])).toThrow(/different quarter/);
    expect(() => clearCapstoneMarket(config, MARKET_SEED, one, [{ firm: 'x', name: 'X', state: s0, decisions: {} }, { firm: 'x', name: 'X2', state: s0, decisions: {} }])).toThrow(/unique/);
  });
});
