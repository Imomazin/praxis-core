import { describe, expect, it } from 'vitest';
import { computeCpm, scheduleRisk, topoOrder } from '@/engine/pi/cpm';
import { evm, initPiState, stepPi, defaultPiDecisions, sanitisePiDecisions, piOutcome, truePct, initialBac, availableActions } from '@/engine/pi/model';
import { replayPi, runPiCounterfactual, piScheduleRisk, competentPolicy, runToEnd } from '@/engine/pi/analysis';
import { assessPi } from '@/engine/pi/assessment';
import { PI_SCENARIOS } from '@/engine/pi/scenarios';
import { DIFFICULTY_PROFILES } from '@/engine/kernel/types';
import type { PiDecisions, PiState } from '@/engine/pi/types';

const sc = PI_SCENARIOS[0];
const cfg = sc.config;
const start = (seed = 5, difficulty: PiState['difficulty'] = 'intermediate') => initPiState(cfg, { scenarioId: sc.meta.id, scenarioVersion: sc.meta.version, seed, difficulty });

function goodPolicy(s: PiState): PiDecisions {
  const d = defaultPiDecisions(cfg, s);
  if (s.period === 0) d.testAssumptions = ['no-ig', 'lab-specs', 'training-time'];
  if (s.period === 1) d.testAssumptions = ['data-clean'];
  d.investigateSignals = s.signals.filter((x) => !x.investigated).slice(0, 2).map((x) => x.id);
  d.mitigate = Object.values(s.threats).filter((t) => t.identified && t.mitigations === 0).map((t) => t.id);
  const last = s.history.at(-1);
  if (last) d.report.status = last.trueStatus; // an honest (omniscient) reporter, for testing
  return d;
}

describe('critical path method', () => {
  // Textbook network: A(3) -> B(4) -> D(2); A -> C(6) -> D; critical A-C-D = 11.
  const net = [
    { id: 'A', duration: 3, predecessors: [] },
    { id: 'B', duration: 4, predecessors: ['A'] },
    { id: 'C', duration: 6, predecessors: ['A'] },
    { id: 'D', duration: 2, predecessors: ['B', 'C'] },
  ];

  it('computes early/late dates, floats and the critical path', () => {
    const r = computeCpm(net);
    expect(r.finish).toBe(11);
    expect(r.nodes.B.es).toBe(3);
    expect(r.nodes.B.lf).toBe(9);
    expect(r.nodes.B.totalFloat).toBe(2);
    expect(r.nodes.B.freeFloat).toBe(2);
    expect(r.nodes.C.totalFloat).toBe(0);
    expect(r.criticalPath).toEqual(['A', 'C', 'D']);
    expect(r.nodes.B.critical).toBe(false);
  });

  it('respects not-before constraints and rejects cycles and unknown predecessors', () => {
    const r = computeCpm([{ id: 'X', duration: 2, predecessors: [], notBefore: 5 }]);
    expect(r.nodes.X.es).toBe(5);
    expect(() => topoOrder([{ id: 'A', duration: 1, predecessors: ['B'] }, { id: 'B', duration: 1, predecessors: ['A'] }])).toThrow(/cycle/);
    expect(() => topoOrder([{ id: 'A', duration: 1, predecessors: ['Z'] }])).toThrow(/unknown/);
  });

  it('runs a reproducible Monte Carlo schedule risk analysis', () => {
    const nodes = net.map((n) => ({ ...n, optimistic: n.duration * 0.8, likely: n.duration, pessimistic: n.duration * 1.6 }));
    const a = scheduleRisk(nodes, { seed: 1, replicates: 300, target: 11 });
    const b = scheduleRisk(nodes, { seed: 1, replicates: 300, target: 11 });
    expect(a.p50).toBe(b.p50);
    expect(a.p50).toBeLessThanOrEqual(a.p80);
    expect(a.p80).toBeGreaterThan(11); // right-skewed ranges push P80 beyond the deterministic plan
    expect(a.criticality.A).toBe(1);
    expect(a.criticality.C).toBeGreaterThan(a.criticality.B);
    expect(a.probabilityOfTarget!).toBeLessThan(0.6);
    for (const v of Object.values(a.criticality)) expect(v).toBeGreaterThanOrEqual(0);
  });
});

describe('earned value management', () => {
  it('computes the standard indices and earned schedule', () => {
    const pv = [100, 200, 300, 400];
    const e = evm(400, pv, 2, 150, 180);
    expect(e.pv).toBe(200);
    expect(e.cv).toBe(-30);
    expect(e.sv).toBe(-50);
    expect(e.cpi).toBeCloseTo(150 / 180);
    expect(e.spi).toBeCloseTo(0.75);
    expect(e.es).toBeCloseTo(1.5);
    expect(e.spiT).toBeCloseTo(0.75);
    expect(e.eac).toBeCloseTo(180 + 250 / (150 / 180));
    expect(e.etc).toBeCloseTo(e.eac - 180);
    expect(e.vac).toBeCloseTo(400 - e.eac);
    expect(e.tcpi).toBeCloseTo(250 / 220);
  });
});

describe('PRAXIS PI — Northbridge', () => {
  it('builds a coherent baseline', () => {
    const s = start();
    expect(s.baseline.bac).toBeCloseTo(initialBac(cfg));
    for (let i = 1; i < s.baseline.pvByPeriod.length; i++) expect(s.baseline.pvByPeriod[i]).toBeGreaterThanOrEqual(s.baseline.pvByPeriod[i - 1] - 1e-6);
    expect(s.baseline.pvByPeriod.at(-1)).toBeCloseTo(s.baseline.bac, 0);
    expect(s.baseline.goLiveWeek).toBe(31 + cfg.scheduleContingencyWeeks);
    expect(sc.meta.rubric.dimensions.reduce((a, d) => a + d.weight, 0)).toBeCloseTo(1, 6);
  });

  it('is deterministic and replays exactly', () => {
    const run = () => {
      let s = start(9);
      while (s.status === 'active') s = stepPi(cfg, s, goodPolicy(s));
      return s;
    };
    const a = run();
    const b = run();
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    const r = replayPi(cfg, start(9), a.history, a.history.length);
    expect(r.actualCost).toBe(a.actualCost);
    expect(JSON.stringify(r.threats)).toBe(JSON.stringify(a.threats));
  });

  it('does not mutate the previous state', () => {
    const s0 = start();
    const before = JSON.stringify(s0);
    stepPi(cfg, s0, defaultPiDecisions(cfg, s0));
    expect(JSON.stringify(s0)).toBe(before);
  });

  it('team-reported progress is optimistic mid-activity and an independent review resets it', () => {
    let s = start(4);
    let sawGap = false;
    for (let i = 0; i < 4; i++) {
      s = stepPi(cfg, s, defaultPiDecisions(cfg, s));
      for (const a of Object.values(s.activities)) {
        if (a.status === 'in-progress') {
          expect(a.reportedPct).toBeGreaterThanOrEqual(truePct(a) - 0.05);
          if (a.reportedPct - truePct(a) > 0.05) sawGap = true;
        }
      }
    }
    expect(sawGap).toBe(true);
    const d = defaultPiDecisions(cfg, s);
    d.governance = { action: 'independent-review' };
    const r = stepPi(cfg, s, d);
    for (const a of Object.values(r.activities)) if (a.status === 'in-progress') expect(a.reportedPct).toBeCloseTo(truePct(a), 6);
    expect(r.history.at(-1)!.findings.some((f) => f.kind === 'review')).toBe(true);
  });

  it('the hidden information-governance gap blocks go-live unless found and fixed', () => {
    let naive = start(2);
    naive = runToEnd(cfg, naive);
    expect(naive.goLive.period).toBeUndefined();
    expect(naive.goLive.blockedPeriods).toBeGreaterThan(0);
    let good = start(2);
    while (good.status === 'active') good = stepPi(cfg, good, goodPolicy(good));
    expect(good.goLive.blockedPeriods).toBe(0);
    expect(good.goLive.period).toBeDefined();
    expect(piOutcome(cfg, good).netValue).toBeGreaterThan(piOutcome(cfg, naive).netValue);
  });

  it('enforces the attention budget and ignores unknown or invalid choices', () => {
    const s0 = start(1, 'executive');
    let s = stepPi(cfg, s0, defaultPiDecisions(cfg, s0));
    s = stepPi(cfg, s, defaultPiDecisions(cfg, s));
    const d = sanitisePiDecisions(cfg, s, {
      investigateSignals: [...s.signals.map((x) => x.id), 'does-not-exist'],
      testAssumptions: cfg.assumptions.map((a) => a.id),
      engagement: { sponsor: 5, cfo: 5, nobody: 3 },
      mitigate: ['interfaces'],
      staffing: { vendor: 1e9, internal: Number.NaN },
      governance: { action: 'reduce-scope', scopeItems: ['nope'] },
      report: { status: 'purple', forecastGoLivePeriod: Infinity, forecastCost: -1 },
    });
    const used = d.investigateSignals.length + d.testAssumptions.reduce((a, id) => a + cfg.assumptions.find((x) => x.id === id)!.test.attention, 0) + Object.values(d.engagement).reduce((a, b) => a + b, 0);
    expect(used).toBeLessThanOrEqual(DIFFICULTY_PROFILES.executive.attentionPoints);
    expect(d.investigateSignals).not.toContain('does-not-exist');
    expect(d.mitigate).toEqual([]); // not yet identified
    expect(d.staffing.vendor).toBe(cfg.pools.find((p) => p.id === 'vendor')!.maxFte);
    expect(d.governance.action).toBe('continue');
    expect(['green', 'amber', 'red']).toContain(d.report.status);
    expect(d.report.forecastCost).toBeGreaterThanOrEqual(0);
    expect(() => stepPi(cfg, s, { nonsense: true })).not.toThrow();
  });

  it('hiring takes a period to arrive; reductions are immediate', () => {
    const s0 = start(3);
    const d = defaultPiDecisions(cfg, s0);
    d.staffing.internal = 14;
    const s1 = stepPi(cfg, s0, d);
    expect(s1.pools.internal.fte).toBe(s0.pools.internal.fte);
    const d2 = defaultPiDecisions(cfg, s1);
    d2.staffing.internal = 14;
    const s2 = stepPi(cfg, s1, d2);
    expect(s2.pools.internal.fte).toBe(14);
    const d3 = defaultPiDecisions(cfg, s2);
    d3.staffing.internal = 2;
    expect(stepPi(cfg, s2, d3).pools.internal.fte).toBe(2);
  });

  it('termination ends the programme and governance actions respect availability', () => {
    const s0 = start();
    const d = defaultPiDecisions(cfg, s0);
    expect(availableActions(cfg, s0).find((a) => a.action === 're-baseline')!.available).toBe(false);
    d.governance = { action: 'terminate' };
    const s1 = stepPi(cfg, s0, d);
    expect(s1.status).toBe('terminated');
    expect(s1.terminatedBy).toBe('participant');
    expect(() => stepPi(cfg, s1, d)).toThrow();
    expect(piOutcome(cfg, s1).terminated).toBe(true);
  });

  it('scope cuts reduce work, budget and benefits through change control', () => {
    const s0 = start();
    const s1 = stepPi(cfg, s0, defaultPiDecisions(cfg, s0));
    const d = defaultPiDecisions(cfg, s1);
    d.governance = { action: 'reduce-scope', scopeItems: ['radiology'] };
    const s2 = stepPi(cfg, s1, d);
    expect(s2.scopeRemoved).toContain('radiology');
    expect(s2.baseline.bac).toBeLessThan(s1.baseline.bac);
    expect(s2.benefitFactor).toBeLessThan(s1.benefitFactor);
    expect(s2.activities.E.scopeFactor).toBeLessThan(1);
  });

  it('optimistic reporting erodes trust when exposed; honest reporting preserves it', () => {
    const run = (honest: boolean) => {
      let s = start(6);
      while (s.status === 'active') {
        const d = defaultPiDecisions(cfg, s);
        d.report.status = honest ? (s.history.at(-1)?.trueStatus ?? 'green') : 'green';
        s = stepPi(cfg, s, d);
      }
      return s;
    };
    const liar = run(false);
    const honest = run(true);
    const avgTrust = (s: PiState) => Object.values(s.stakeholders).reduce((a, k) => a + k.trust, 0) / Object.keys(s.stakeholders).length;
    expect(avgTrust(honest)).toBeGreaterThan(avgTrust(liar));
    expect(liar.history.some((h) => h.traces.some((t) => t.id === 'stakeholders:credibility'))).toBe(true);
  });

  it('counterfactual with identical decisions reproduces the outcome', () => {
    const init = start(8);
    let s = init;
    while (s.status === 'active') s = stepPi(cfg, s, goodPolicy(s));
    const cf = runPiCounterfactual(cfg, init, s, 3, s.history[2].decisions);
    expect(cf.alternativeOutcome.netValue).toBeCloseTo(cf.originalOutcome.netValue, 6);
  });

  it('schedule risk analysis on the participant view is well formed', () => {
    const s = start();
    const r = piScheduleRisk(cfg, s, 200);
    expect(r.p50).toBeGreaterThan(20);
    expect(r.p80).toBeGreaterThanOrEqual(r.p50);
    expect(r.probabilityOfTarget).toBeGreaterThan(0);
  });

  it('assessment separates decision quality from outcome and rewards better process', () => {
    const init = start(3);
    const naive = runToEnd(cfg, structuredClone(init));
    let good = structuredClone(init);
    while (good.status === 'active') good = stepPi(cfg, good, goodPolicy(good));
    const a = assessPi(cfg, sc.meta.rubric, init, naive, [], { evaluations: 6 });
    const b = assessPi(cfg, sc.meta.rubric, init, good, [], { evaluations: 6 });
    expect(b.decisionQuality!).toBeGreaterThan(a.decisionQuality!);
    expect(b.dimensions.find((d) => d.id === 'intelligence')!.score!).toBeGreaterThan(a.dimensions.find((d) => d.id === 'intelligence')!.score!);
    expect(b.dimensions.find((d) => d.id === 'integrity')!.score).toBe(100);
    for (const x of [a, b]) {
      expect(['sound-and-successful', 'sound-but-unlucky', 'fortunate', 'needs-development', 'insufficient-evidence']).toContain(x.quadrant);
      for (const d of x.dimensions) if (d.score !== null) expect(d.score).toBeGreaterThanOrEqual(0);
    }
    expect(a.governance.some((g) => g.kind === 'inaction')).toBe(true);
  });

  it('the competent continuation policy outperforms plan-following on average', () => {
    let wins = 0;
    for (let seed = 1; seed <= 5; seed++) {
      const naive = runToEnd(cfg, start(seed));
      const comp = runToEnd(cfg, start(seed), competentPolicy(cfg));
      if (piOutcome(cfg, comp).netValue >= piOutcome(cfg, naive).netValue) wins++;
    }
    expect(wins).toBeGreaterThanOrEqual(3);
  });
});
