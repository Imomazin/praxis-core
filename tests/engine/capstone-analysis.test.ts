import { describe, expect, it } from 'vitest';
import { CAPSTONE_SCENARIOS } from '@/engine/capstone/scenarios';
import { initCapstoneState, stepCapstone, defaultCapstoneDecisions } from '@/engine/capstone/model';
import { previewCapstone, capstoneCounterfactual, informationConfig } from '@/engine/capstone/analysis';
import type { CapstoneConfig, CapstoneDecisions, CapstoneState } from '@/engine/capstone/types';

const sc = CAPSTONE_SCENARIOS[0];
const config = sc.config;
const start = (seed = 7) => initCapstoneState(config, { scenarioId: sc.meta.id, scenarioVersion: sc.meta.version, seed, difficulty: 'intermediate' });
const decide = (s: CapstoneState, f?: (d: CapstoneDecisions) => void) => {
  const d = defaultCapstoneDecisions(config, s);
  if (s.period === 0) d.board.posture = 'cost';
  f?.(d);
  return d;
};
/** Three quarters in, with two initiatives running. */
function midRun(seed = 7) {
  let s = start(seed);
  s = stepCapstone(config, s, decide(s, (d) => (d.board.propose = ['erp', 'academy'])));
  s = stepCapstone(config, s, decide(s));
  s = stepCapstone(config, s, decide(s));
  return s;
}

describe('capstone preview: hidden-state safety', () => {
  it('does not change the run and is deterministic', () => {
    const s = midRun();
    const before = JSON.stringify(s);
    const a = previewCapstone(config, s, decide(s), 16);
    expect(previewCapstone(config, s, decide(s), 16)).toEqual(a);
    expect(JSON.stringify(s)).toBe(before);
    expect(a.quarter).toBe(4);
    const running = s.projects.filter((p) => p.status === 'active' || p.status === 'paused');
    expect(running.length).toBeGreaterThan(0);
    expect(a.completion.map((c) => c.projectId)).toEqual(running.map((p) => p.id));
  });

  it('is unchanged when the run’s hidden initiative truths are changed', () => {
    const s = midRun();
    const altered: CapstoneState = JSON.parse(JSON.stringify(s));
    for (const p of altered.projects) {
      p.trueCost *= 3;
      p.trueQuarters += 7;
      p.trueProgress = p.trueProgress / 2;
      p.reportingBias = 0.01;
    }
    for (const i of altered.intel) if (i.finding) i.finding = 'something else entirely';
    expect(previewCapstone(config, altered, decide(s), 16)).toEqual(previewCapstone(config, s, decide(s), 16));
  });

  it('is unchanged when unannounced scenario events and hidden scenario parameters are changed', () => {
    const s = midRun();
    const fired = new Set(Object.keys(s.core.events.fired));
    const altered: CapstoneConfig = JSON.parse(JSON.stringify(config));
    for (const e of altered.enterprise.events) if (!fired.has(e.id)) e.effects = e.effects.map((x) => ({ ...x, value: x.op === 'multiply' ? x.value * 0.2 : x.value * 5 }));
    for (const i of altered.initiatives) {
      i.costUncertainty *= 4;
      i.durationUncertainty *= 4;
    }
    expect(previewCapstone(altered, s, decide(s), 16)).toEqual(previewCapstone(config, s, decide(s), 16));
    expect(informationConfig(config, s).enterprise.events.every((e) => fired.has(e.id))).toBe(true);
  });

  it('ignores investigations and queued instructor events', () => {
    const s = midRun();
    const inboxed = s.intel.filter((i) => i.period === s.period + 1 && i.cost > 0).map((i) => i.id);
    const withInv = previewCapstone(config, s, decide(s, (d) => (d.intelligence.investigate = inboxed.slice(0, 2))), 8);
    expect(withInv).toEqual(previewCapstone(config, s, decide(s), 8));
    const queued: CapstoneState = JSON.parse(JSON.stringify(s));
    queued.core.events.queued = ['cyber-alert'];
    expect(previewCapstone(config, queued, decide(s), 8)).toEqual(previewCapstone(config, s, decide(s), 8));
  });

  it('responds to the participant’s own choices: cancelling an initiative lowers programme spend', () => {
    const s = midRun();
    const erp = s.projects.find((p) => p.initiativeId === 'erp')!;
    const keep = previewCapstone(config, s, decide(s), 16);
    const cancel = previewCapstone(config, s, decide(s, (d) => (d.board.projects[erp.id] = 'cancel')), 16);
    expect(cancel.metrics.programmeSpend.mean).toBeLessThan(keep.metrics.programmeSpend.mean);
  });
});

describe('capstone counterfactual branch', () => {
  const played = () => {
    const initial = start(11);
    let s = initial;
    while (s.status === 'active') {
      const t = s.period + 1;
      s = stepCapstone(config, s, decide(s, (d) => {
        if (t === 1) d.board.propose = ['erp', 'academy'];
        if (t === 6) for (const p of s.projects) if (p.initiativeId === 'academy' && p.status === 'active') d.board.projects[p.id] = 'accelerate';
      }));
    }
    return { initial, s };
  };

  it('repeating the original choices reproduces the original run exactly', () => {
    const { initial, s } = played();
    const same = capstoneCounterfactual(config, initial, s, 3, {});
    expect(same.branch).toEqual(same.original);
  });

  it('not approving an initiative removes its spend; later actions follow the initiative when it starts later', () => {
    const { initial, s } = played();
    const without = capstoneCounterfactual(config, initial, s, 1, { propose: ['academy'] });
    expect(without.branch.programmeSpend).toBeLessThan(without.original.programmeSpend);
    expect(without.branch.initiativesCompleted.some((n) => /ERP|enterprise/i.test(n))).toBe(false);
    // Approve both a quarter later: the quarter-6 acceleration of the academy still applies.
    const later = capstoneCounterfactual(config, initial, s, 1, { propose: [] });
    expect(later.quarters.length).toBe(s.history.length);
    expect(() => capstoneCounterfactual(config, initial, s, 0, {})).toThrow();
  });
});
