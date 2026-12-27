import { describe, expect, it } from 'vitest';
import { CAPSTONE_SCENARIOS } from '@/engine/capstone/scenarios';
import {
  initCapstoneState,
  stepCapstone,
  defaultCapstoneDecisions,
  sanitiseCapstoneDecisions,
  availableInitiatives,
  attentionBudget,
} from '@/engine/capstone/model';
import { capstoneParticipantView } from '@/engine/capstone/views';
import type { CapstoneDecisions, CapstoneState } from '@/engine/capstone/types';
import type { Difficulty } from '@/engine/kernel/types';
import { stream } from '@/engine/kernel/rng';

const sc = CAPSTONE_SCENARIOS[0];
const config = sc.config;
const TOL = 1e-4;

function start(seed = 7, difficulty: Difficulty = 'intermediate') {
  return initCapstoneState(config, { scenarioId: sc.meta.id, scenarioVersion: sc.meta.version, seed, difficulty });
}

function decide(s: CapstoneState, f?: (d: CapstoneDecisions) => void): CapstoneDecisions {
  const d = defaultCapstoneDecisions(config, s);
  if (s.period === 0) d.board.posture = 'cost';
  f?.(d);
  return d;
}

function run(seed: number, plan: (s: CapstoneState, d: CapstoneDecisions) => void, difficulty: Difficulty = 'intermediate') {
  let s = start(seed, difficulty);
  while (s.status === 'active') s = stepCapstone(config, s, decide(s, (d) => plan(s, d)));
  return s;
}

function expectBalanced(s: CapstoneState) {
  for (const h of s.core.history)
    for (const [k, v] of Object.entries(h.statements.checks)) expect(Math.abs(v), `${h.label} ${k}`).toBeLessThan(TOL * Math.max(1, Math.abs(h.statements.balance.totalAssets) * 1e-6));
}

describe('PRAXIS CAPSTONE (Kestrel)', () => {
  it('has coherent metadata and a complete module map', () => {
    expect(sc.meta.lab).toBe('capstone');
    expect(config.campaign.weeks).toHaveLength(12);
    const due = config.campaign.weeks.map((w) => w.periodDue).filter((x): x is number => x !== null);
    expect(due).toEqual(Array.from({ length: config.enterprise.periods }, (_, i) => i + 1));
    for (const i of config.initiatives) for (const r of i.requires ?? []) expect(config.initiatives.some((x) => x.id === r)).toBe(true);
  });

  it('replays exactly from seed and decisions', () => {
    const plan = (s: CapstoneState, d: CapstoneDecisions) => {
      if (s.period === 0) d.board.propose = ['hall', 'academy'];
      if (s.period === 1) d.board.propose = ['erp'];
      d.intelligence.investigate = s.intel.filter((i) => i.period === s.period + 1 && i.cost > 0).map((i) => i.id);
    };
    expect(JSON.stringify(run(3, plan))).toBe(JSON.stringify(run(3, plan)));
  });

  it.each([1, 2, 3, 4, 5, 6])('keeps the accounts balanced with a random initiative portfolio (seed %i)', (seed) => {
    const s = run(seed, (st, d) => {
      const r = stream(seed, st.period + 1, 'test-capstone');
      const avail = availableInitiatives(config, st).filter((x) => x.available).map((x) => x.initiative.id);
      d.board.propose = avail.filter(() => r.chance(0.3));
      for (const id of Object.keys(d.board.projects)) d.board.projects[id] = (['continue', 'accelerate', 'pause', 'resume', 'cancel'] as const)[Math.floor(r.uniform(0, 5))];
      if (r.chance(0.2)) d.board.posture = (['cost', 'differentiation', 'focus'] as const)[Math.floor(r.uniform(0, 3))];
    }, (['foundation', 'intermediate', 'advanced', 'executive'] as const)[seed % 4]);
    expectBalanced(s);
    expect(s.board.confidence).toBeGreaterThanOrEqual(0.05);
    expect(s.board.confidence).toBeLessThanOrEqual(0.95);
  });

  it('posts every pound of programme spend to the ledger exactly once', () => {
    const s = run(11, (st, d) => {
      if (st.period === 0) d.board.propose = ['hall', 'connect', 'academy'];
      if (st.period === 2) d.board.propose = ['erp'];
    });
    const projectSpend = s.projects.reduce((a, p) => a + p.spent, 0);
    const recorded = s.history.reduce((a, h) => a + h.programmeSpend.capex + h.programmeSpend.opex, 0);
    expect(projectSpend).toBeGreaterThan(0);
    expect(recorded).toBeCloseTo(projectSpend, 4);
    const ledgerCash = s.core.history.reduce((a, h) => {
      const prog = h.statements.cashFlow.direct.filter((x) => x.label === 'Strategic programmes').reduce((b, x) => b + x.amount, 0);
      return a - prog;
    }, 0);
    const opex = s.history.reduce((a, h) => a + h.programmeSpend.opex, 0);
    expect(ledgerCash).toBeCloseTo(opex, 4);
  });

  it('does not depreciate assets under construction and adds capacity only after completion', () => {
    const withHall = (st: CapstoneState, d: CapstoneDecisions) => {
      if (st.period === 0) d.board.propose = ['hall'];
    };
    const a = run(21, withHall);
    const b = run(21, () => {});
    const hall = a.projects.find((p) => p.initiativeId === 'hall')!;
    expect(hall.status).toBe('completed');
    const done = hall.completedPeriod!;
    // Depreciation is identical while the hall is under construction.
    for (let t = 1; t <= done; t++) expect(a.core.history[t - 1].statements.income.depreciation).toBeCloseTo(b.core.history[t - 1].statements.income.depreciation, 6);
    // Capacity arrives the quarter after completion, then depreciation rises.
    expect(a.core.history[done - 1].operations.capacityUnits).toBeCloseTo(b.core.history[done - 1].operations.capacityUnits, 6);
    if (done < a.totalPeriods) {
      expect(a.core.lines).toBe(b.core.lines + 2);
      expect(a.core.history[done].statements.income.depreciation).toBeGreaterThan(b.core.history[done].statements.income.depreciation);
    }
  });

  it('writes off assets under construction when a capital project is cancelled', () => {
    const s = run(5, (st, d) => {
      if (st.period === 0) d.board.propose = ['hall'];
      if (st.period === 1) for (const id of Object.keys(d.board.projects)) d.board.projects[id] = 'cancel';
    });
    const p = s.projects[0];
    expect(p.status).toBe('cancelled');
    expect(s.history[1].programmeSpend.impairment).toBeCloseTo(p.capexSpent, 4);
    expectBalanced(s);
  });

  it('refuses large initiatives when board confidence is low but allows delegated ones', () => {
    const s0 = start(9);
    s0.board.confidence = 0.3;
    const s1 = stepCapstone(config, s0, decide(s0, (d) => (d.board.propose = ['hall', 'dualsource'])));
    expect(s1.projects.map((p) => p.initiativeId)).toEqual(['dualsource']);
    expect(s1.history[0].proposals.find((x) => x.initiativeId === 'hall')!.approved).toBe(false);
  });

  it('sanitises decisions: no direct capacity orders, unknown initiatives dropped, attention budget respected', () => {
    const s = start(4, 'executive');
    const d = decide(s);
    d.core.operations.capacityOrders = 5;
    d.board.propose = ['hall', 'nonsense', 'automation'];
    d.intelligence.investigate = ['nope', ...s.intel.map((i) => i.id)];
    const clean = sanitiseCapstoneDecisions(config, s, d);
    expect(clean.core.operations.capacityOrders).toBe(0);
    expect(clean.board.propose).toEqual(['hall']); // automation requires the planning system
    const spent = clean.intelligence.investigate.reduce((a, id) => a + s.intel.find((i) => i.id === id)!.cost, 0);
    expect(spent).toBeLessThanOrEqual(attentionBudget(s));
    expect(sanitiseCapstoneDecisions(config, s, null).board.propose).toEqual([]);
  });

  it('erodes benefits when a time-critical programme completes late', () => {
    const s = run(2, (st, d) => {
      if (st.period === 5) d.board.propose = ['connect'];
    });
    const p = s.projects.find((x) => x.initiativeId === 'connect');
    if (p?.status === 'completed') expect(p.benefitScale).toBeLessThan(1);
  });

  it('reveals investigation findings only after investigation, and audits show the true position', () => {
    let s = start(13);
    s = stepCapstone(config, s, decide(s, (d) => (d.board.propose = ['hall'])));
    const report = s.intel.find((i) => i.period === 2 && i.related?.projectId)!;
    expect(report.revealed).toBeUndefined();
    s = stepCapstone(config, s, decide(s, (d) => (d.intelligence.investigate = [report.id])));
    const p = s.projects[0];
    expect(p.audit?.auditedProgress).toBeCloseTo(p.trueProgress, 9);
    expect(s.intel.find((i) => i.id === report.id)!.revealed?.text).toContain('Independent audit');
  });

  it('withholds hidden truths from the participant view', () => {
    let s = start(17);
    s = stepCapstone(config, s, decide(s, (d) => (d.board.propose = ['hall', 'erp'])));
    const json = JSON.stringify(capstoneParticipantView(config, s));
    for (const k of ['trueCost', 'trueQuarters', 'trueProgress', 'reportingBias', 'finding', '"actual"', 'progressLog', '"competitors":[{"id":"brightvale","name":"Brightvale","archetype"']) expect(json).not.toContain(k);
    const v = capstoneParticipantView(config, s);
    expect(v.projects[0]).toHaveProperty('reportedProgress');
    expect(v.projects[0]).not.toHaveProperty('trueProgress');
  });

  it('does not flood the inbox with the same standing risk signal', () => {
    const s = run(2, () => {});
    const bySignal = new Map<string, number[]>();
    for (const i of s.intel.filter((x) => x.kind === 'signal' && x.related?.eventId)) bySignal.set(i.related!.eventId!, [...(bySignal.get(i.related!.eventId!) ?? []), i.period]);
    for (const periods of bySignal.values()) for (let k = 1; k < periods.length; k++) expect(periods[k] - periods[k - 1]).toBeGreaterThanOrEqual(3);
  });

  describe('calibration properties (documented in docs/scenarios/capstone-kestrel.md)', () => {
    const seeds = [1, 2, 3, 4, 5, 6];
    const outcome = (plan: (s: CapstoneState, d: CapstoneDecisions) => void, posture: 'cost' | 'differentiation' | 'focus') =>
      seeds.map((seed) => {
        let s = start(seed);
        while (s.status === 'active') {
          const d = defaultCapstoneDecisions(config, s);
          if (s.period === 0) d.board.posture = posture;
          plan(s, d);
          s = stepCapstone(config, s, d);
        }
        return { status: s.status, ep: s.core.history.reduce((a, h) => a + h.kpis.economicProfit, 0), board: s.board.confidence };
      });
    const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
    const hold = outcome(() => {}, 'cost');

    it('over-commitment is punished: approving every initiative at once exhausts liquidity', () => {
      const all = outcome((s, d) => {
        if (s.period === 0) d.board.propose = ['hall', 'connect', 'erp', 'academy', 'dualsource', 'brand'];
      }, 'cost');
      expect(all.filter((o) => o.status === 'insolvent').length).toBeGreaterThanOrEqual(4);
    });

    it('a coherent capability plan earns more board confidence than holding course', () => {
      const plan = outcome((s, d) => {
        if (s.period === 0) d.board.propose = ['erp', 'academy'];
      }, 'cost');
      expect(avg(plan.map((o) => o.board))).toBeGreaterThan(avg(hold.map((o) => o.board)));
    });

    it('commercial decisions consistent with the posture beat holding course on economic profit', () => {
      const premium = outcome((s, d) => {
        if (s.period === 0) {
          d.core.commercial.products.pro.price *= 1.06;
          d.core.commercial.products.pro.marketing *= 1.3;
        }
      }, 'differentiation');
      expect(avg(premium.map((o) => o.ep))).toBeGreaterThan(avg(hold.map((o) => o.ep)));
    });
  });
});
