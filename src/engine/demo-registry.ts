/**
 * Browser-safe registry for in-browser demonstrations: PRAXIS CORE and PI
 * only. It must never import the capstone engine or its scenarios: with the
 * engine and the run seed in the browser, a participant could recompute the
 * capstone's hidden state. The full registry (`./registry`) is server-only.
 */
import type { ScenarioMeta } from './scenario';
import type { Difficulty } from './kernel/types';
import { CORE_SCENARIOS } from './core/scenarios';
import { PI_SCENARIOS } from './pi/scenarios';
import type { CoreConfig, CoreDecisions, CoreState } from './core/types';
import type { PiConfig, PiDecisions, PiState } from './pi/types';
import { initCoreState, stepCore, defaultDecisions } from './core/model';
import { initPiState, stepPi, defaultPiDecisions } from './pi/model';
import { coreParticipantView, piParticipantView, corePublicConfig, piPublicConfig } from './views';

export type DemoLab = 'core' | 'pi';
export type DemoConfig = CoreConfig | PiConfig;
export type DemoState = CoreState | PiState;

export interface DemoCatalogueEntry {
  lab: DemoLab;
  meta: ScenarioMeta;
  config: DemoConfig;
}

export const DEMO_CATALOGUE: DemoCatalogueEntry[] = [
  ...CORE_SCENARIOS.map((s) => ({ lab: 'core' as const, meta: s.meta, config: s.config })),
  ...PI_SCENARIOS.map((s) => ({ lab: 'pi' as const, meta: s.meta, config: s.config })),
];

export function findDemoScenario(id: string): DemoCatalogueEntry | undefined {
  return DEMO_CATALOGUE.find((e) => e.meta.id === id);
}

type InitOpts = { scenarioId: string; scenarioVersion: number; seed: number; difficulty: Difficulty };

export function demoInit(e: DemoCatalogueEntry, opts: InitOpts): DemoState {
  return e.lab === 'core' ? initCoreState(e.config as CoreConfig, opts) : initPiState(e.config as PiConfig, opts);
}
export function demoStep(e: DemoCatalogueEntry, s: DemoState, d: unknown): DemoState {
  return e.lab === 'core' ? stepCore(e.config as CoreConfig, s as CoreState, d as CoreDecisions) : stepPi(e.config as PiConfig, s as PiState, d);
}
export function demoDefaults(e: DemoCatalogueEntry, s: DemoState): CoreDecisions | PiDecisions {
  return e.lab === 'core' ? defaultDecisions(e.config as CoreConfig, s as CoreState) : defaultPiDecisions(e.config as PiConfig, s as PiState);
}
export function demoView(e: DemoCatalogueEntry, s: DemoState) {
  return e.lab === 'core' ? coreParticipantView(e.config as CoreConfig, s as CoreState) : piParticipantView(e.config as PiConfig, s as PiState);
}
export function demoPublicConfig(e: DemoCatalogueEntry) {
  return e.lab === 'core' ? corePublicConfig(e.config as CoreConfig) : piPublicConfig(e.config as PiConfig);
}
