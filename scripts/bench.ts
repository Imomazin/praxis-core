/**
 * Engine performance benchmark. Run with: npm run bench
 * Reports wall-clock timings for the operations the UI performs interactively.
 */
import { CORE_SCENARIOS } from '../src/engine/core/scenarios';
import { initCoreState, stepCore, defaultDecisions } from '../src/engine/core/model';
import { previewDecisions, attributePeriod, luckAnalysis, runCounterfactual } from '../src/engine/core/analysis';

function time<T>(fn: () => T): [T, number] {
  const t0 = performance.now();
  const v = fn();
  return [v, performance.now() - t0];
}

const rows: string[][] = [['scenario', 'step (ms)', 'full run (ms)', 'preview n=120 (ms)', 'attribution (ms)', 'counterfactual (ms)', 'luck n=60 (ms)']];
for (const sc of CORE_SCENARIOS) {
  const init = initCoreState(sc.config, { scenarioId: sc.meta.id, scenarioVersion: 1, seed: 1, difficulty: sc.meta.defaultDifficulty });
  const [, step] = time(() => stepCore(sc.config, init, defaultDecisions(sc.config, init)));
  const [done, full] = time(() => {
    let s = init;
    while (s.status === 'active') s = stepCore(sc.config, s, defaultDecisions(sc.config, s));
    return s;
  });
  const [, prev] = time(() => previewDecisions(sc.config, init, defaultDecisions(sc.config, init), 120));
  const s1 = stepCore(sc.config, init, defaultDecisions(sc.config, init));
  const d = defaultDecisions(sc.config, s1);
  d.commercial.creditTermsDays += 15;
  d.operations.maintenance *= 1.5;
  const s2 = stepCore(sc.config, s1, d);
  const [, att] = time(() => attributePeriod(sc.config, s1, s2.history.at(-1)!));
  const [, cf] = time(() => runCounterfactual(sc.config, init, done, 1, done.history[0].decisions));
  const [, luck] = time(() => luckAnalysis(sc.config, init, done, 60));
  rows.push([sc.meta.id, step, full, prev, att, cf, luck].map((v) => (typeof v === 'number' ? v.toFixed(1) : v)));
}
for (const r of rows) console.log(r.map((c) => c.padEnd(20)).join(''));
