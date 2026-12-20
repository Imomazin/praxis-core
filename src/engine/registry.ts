/**
 * Laboratory registry: one engine-agnostic interface over the lab engines,
 * used by the API, the instructor command centre and the demonstration mode.
 */
import type { ScenarioMeta } from './scenario';
import type { Difficulty } from './kernel/types';
import { ENGINE_VERSION } from './kernel/types';
import type { EventDefinition } from './kernel/events';
import { CORE_SCENARIOS } from './core/scenarios';
import { PI_SCENARIOS } from './pi/scenarios';
import type { CoreConfig, CoreDecisions, CoreState } from './core/types';
import type { PiConfig, PiDecisions, PiState } from './pi/types';
import { initCoreState, stepCore, defaultDecisions, sanitiseDecisions } from './core/model';
import { initPiState, stepPi, defaultPiDecisions, sanitisePiDecisions } from './pi/model';
import { coreParticipantView, piParticipantView, corePublicConfig, piPublicConfig } from './views';

export type LabKey = 'core' | 'pi';
export type AnyConfig = CoreConfig | PiConfig;
export type AnyState = CoreState | PiState;
export type AnyDecisions = CoreDecisions | PiDecisions;

export interface CatalogueEntry {
  lab: LabKey;
  meta: ScenarioMeta;
  config: AnyConfig;
}

export const CATALOGUE: CatalogueEntry[] = [
  ...CORE_SCENARIOS.map((s) => ({ lab: 'core' as const, meta: s.meta, config: s.config })),
  ...PI_SCENARIOS.map((s) => ({ lab: 'pi' as const, meta: s.meta, config: s.config })),
];

export function findScenario(id: string): CatalogueEntry | undefined {
  return CATALOGUE.find((e) => e.meta.id === id);
}

export const LAB_ENGINE_VERSION: Record<LabKey, string> = {
  core: `core-${ENGINE_VERSION}`,
  pi: `pi-${ENGINE_VERSION}`,
};

export function initState(lab: LabKey, config: AnyConfig, opts: { scenarioId: string; scenarioVersion: number; seed: number; difficulty: Difficulty }): AnyState {
  return lab === 'core' ? initCoreState(config as CoreConfig, opts) : initPiState(config as PiConfig, opts);
}

export function stepState(lab: LabKey, config: AnyConfig, state: AnyState, decisions: unknown, injectEvents: string[] = []): AnyState {
  return lab === 'core'
    ? stepCore(config as CoreConfig, state as CoreState, decisions as CoreDecisions, { injectEvents })
    : stepPi(config as PiConfig, state as PiState, decisions, { injectEvents });
}

export function sanitise(lab: LabKey, config: AnyConfig, state: AnyState, decisions: unknown): AnyDecisions {
  return lab === 'core'
    ? sanitiseDecisions(config as CoreConfig, state as CoreState, decisions as CoreDecisions)
    : sanitisePiDecisions(config as PiConfig, state as PiState, decisions);
}

export function defaultsFor(lab: LabKey, config: AnyConfig, state: AnyState): AnyDecisions {
  return lab === 'core' ? defaultDecisions(config as CoreConfig, state as CoreState) : defaultPiDecisions(config as PiConfig, state as PiState);
}

export function participantView(lab: LabKey, config: AnyConfig, state: AnyState) {
  return lab === 'core' ? coreParticipantView(config as CoreConfig, state as CoreState) : piParticipantView(config as PiConfig, state as PiState);
}

export function publicConfig(lab: LabKey, config: AnyConfig) {
  return lab === 'core' ? corePublicConfig(config as CoreConfig) : piPublicConfig(config as PiConfig);
}

/** Events an instructor may inject into a running session. */
export function instructorEvents(config: AnyConfig): Pick<EventDefinition, 'id' | 'title' | 'description' | 'tone'>[] {
  return config.events.filter((e) => e.kind === 'instructor').map((e) => ({ id: e.id, title: e.title, description: e.description, tone: e.tone }));
}

export function isFinished(state: AnyState): boolean {
  return state.status !== 'active';
}
