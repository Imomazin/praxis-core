/**
 * Golden replay hashes. A change to any of these means existing saved runs
 * would no longer replay to their stored state hashes. If a change is
 * intended, it needs a new engine version and a note in the change log,
 * not just new numbers here.
 */
import { expect, it } from 'vitest';
import crypto from 'node:crypto';
import { CAPSTONE_SCENARIOS } from '@/engine/capstone/scenarios';
import { initCapstoneState, stepCapstone, defaultCapstoneDecisions } from '@/engine/capstone/model';
import { initCoreState, stepCore, defaultDecisions } from '@/engine/core/model';
import { CORE_SCENARIOS } from '@/engine/core/scenarios';

const h = (v: unknown) => crypto.createHash('sha256').update(JSON.stringify(v)).digest('hex').slice(0, 16);

/** Halden as published in version 1: the version 2 config without the debt schedule. */
function haldenV1() {
  const c = structuredClone(CORE_SCENARIOS.find((x) => x.meta.id === 'core-halden')!.config);
  delete c.finance.debtSchedule;
  return c;
}

it('Halden v2 is exactly v1 plus the debt schedule, so runs stored against v1 replay unchanged', () => {
  const full = crypto.createHash('sha256').update(JSON.stringify(haldenV1())).digest('hex');
  expect(full).toBe('2ee3519d6a4b98366fdc5be1221a65dac98f8daf6642d8772fcba33313f15cfb');
});

it('single-firm CORE and capstone runs replay to their golden hashes', () => {
  const out: Record<string, string> = {};
  for (const e of CORE_SCENARIOS) {
    // Halden v2 adds a debt schedule; its v1 behaviour (and every run stored against v1) is the config without it.
    const config = e.meta.id === 'core-halden' ? haldenV1() : e.config;
    let s = initCoreState(config, { scenarioId: e.meta.id, scenarioVersion: 1, seed: 99, difficulty: 'advanced' });
    while (s.status === 'active') s = stepCore(config, s, defaultDecisions(config, s), { injectEvents: s.period === 3 ? config.events.filter((x) => x.kind === 'instructor').map((x) => x.id).slice(0, 1) : [] });
    out[e.meta.id] = h(s);
  }
  const c = CAPSTONE_SCENARIOS[0].config;
  let s = initCapstoneState(c, { scenarioId: 'x', scenarioVersion: 1, seed: 5, difficulty: 'intermediate' });
  while (s.status === 'active') {
    const d = defaultCapstoneDecisions(c, s);
    if (s.period === 0) {
      d.board.posture = 'cost';
      d.board.propose = ['erp', 'academy'];
    }
    s = stepCapstone(c, s, d);
  }
  out.capstone = h(s);
  expect(out).toEqual({
    'core-kestrel': '173b8dbdf0fbdeea',
    'core-halden': '6ba3ebe4d88dca10',
    'core-ledgerline': 'b5a5b7fe18a09dd6',
    'core-adebayo': 'cc96f6e5ce7701fe',
    capstone: '366ee2c9de3fde05',
  });
});
