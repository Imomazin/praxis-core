'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { loadDemo } from '@/workspace/demoStore';
import { demoData } from '@/workspace/adapters';
import { findScenario, initState } from '@/engine/registry';
import { buildDebrief } from '@/engine/debrief';
import { runCounterfactual } from '@/engine/core/analysis';
import { runPiCounterfactual } from '@/engine/pi/analysis';
import type { CoreConfig, CoreDecisions, CoreState } from '@/engine/core/types';
import type { PiConfig, PiDecisions, PiState } from '@/engine/pi/types';
import type { RegisterEntry } from '@/engine/assessment';
import { DebriefView, type DebriefData } from '@/debrief/DebriefView';

export function DemoDebrief({ scenarioKey }: { scenarioKey: string }) {
  const [state, setState] = useState<'loading' | 'missing' | 'active' | 'ready'>('loading');
  const [data, setData] = useState<DebriefData | null>(null);
  const [initial, setInitial] = useState<unknown>(null);

  useEffect(() => {
    const demo = loadDemo(scenarioKey);
    const entry = findScenario(scenarioKey);
    if (!demo || !entry) return setState('missing');
    if (demo.state.status === 'active') return setState('active');
    // Let the loading state paint before the analyses run.
    const t = setTimeout(() => {
      const init = initState(entry.lab, entry.config, { scenarioId: entry.meta.id, scenarioVersion: entry.meta.version, seed: demo.seed, difficulty: demo.difficulty });
      const register = demo.register as unknown as RegisterEntry[];
      const result = buildDebrief(entry.lab, entry.config, entry.meta.rubric, init, demo.state, register, undefined, { luckReplicates: 24, evaluations: 8 });
      const base = demoData(demo);
      setInitial(init);
      setData({ run: base.run, access: 'demo', meta: entry.meta, config: entry.config, state: demo.state, register, counterfactuals: [], ...result } as DebriefData);
      setState('ready');
    }, 30);
    return () => clearTimeout(t);
  }, [scenarioKey]);

  if (state === 'loading') {
    return (
      <div className="wrap" style={{ paddingTop: 64, paddingBottom: 64 }}>
        <p className="row" aria-live="polite">
          <span className="spinner" aria-hidden="true" /> Building your debrief: replaying the run in alternative worlds…
        </p>
      </div>
    );
  }
  if (state !== 'ready' || !data) {
    return (
      <div className="wrap" style={{ paddingTop: 64, paddingBottom: 64 }}>
        <div className="panel stack">
          <h1 style={{ fontSize: 28 }}>{state === 'active' ? 'Finish the demonstration first' : 'No finished demonstration in this tab'}</h1>
          <p className="measure">{state === 'active' ? 'The debrief reveals what was hidden, so it opens once the last period has run.' : 'Demonstrations are kept only in the browser tab that ran them. Start one to see its debrief.'}</p>
          <p>
            <Link className="btn btn-primary" href={`/demo/${scenarioKey}`}>
              {state === 'active' ? 'Return to the demonstration' : 'Start a demonstration'}
            </Link>
          </p>
        </div>
      </div>
    );
  }
  const entry = findScenario(scenarioKey)!;
  const run = async (fromPeriod: number, decisions: unknown) => {
    await new Promise((r) => setTimeout(r, 0));
    return entry.lab === 'core'
      ? runCounterfactual(entry.config as CoreConfig, initial as CoreState, data.state as CoreState, fromPeriod, decisions as CoreDecisions)
      : runPiCounterfactual(entry.config as PiConfig, initial as PiState, data.state as PiState, fromPeriod, decisions as PiDecisions);
  };
  return <DebriefView data={data} runCounterfactual={run} backHref={`/demo/${scenarioKey}`} />;
}
