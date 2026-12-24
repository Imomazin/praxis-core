/**
 * Laboratory registry: one engine-agnostic interface over the lab engines,
 * used by the API, the instructor command centre and the demonstration mode.
 *
 * Every lab is an entry in `LAB_ENGINES`, a record keyed by `LabKey`. Adding a
 * lab key without an engine is a compile error, and an unknown key at run
 * time throws instead of silently falling through to another lab's engine.
 */
import 'server-only';
import type { ScenarioMeta } from './scenario';
import type { Difficulty } from './kernel/types';
import { ENGINE_VERSION } from './kernel/types';
import type { EventDefinition } from './kernel/events';
import { CORE_SCENARIOS } from './core/scenarios';
import { PI_SCENARIOS } from './pi/scenarios';
import type { CoreConfig, CoreDecisions, CoreState } from './core/types';
import type { PiConfig, PiDecisions, PiState } from './pi/types';
import type { CapstoneConfig, CapstoneDecisions, CapstoneState } from './capstone/types';
import { initCoreState, stepCore, defaultDecisions, sanitiseDecisions } from './core/model';
import { initPiState, stepPi, defaultPiDecisions, sanitisePiDecisions } from './pi/model';
import { initCapstoneState, stepCapstone, defaultCapstoneDecisions, sanitiseCapstoneDecisions, CAPSTONE_ENGINE_VERSION } from './capstone/model';
import { coreParticipantView, piParticipantView, corePublicConfig, piPublicConfig } from './views';
import { capstoneParticipantView, capstonePublicConfig } from './capstone/views';
import type { OperationsDecision } from './operations/model';
import {
  initOperationsLab,
  stepOperationsLab,
  sanitiseOperationsLab,
  defaultOperationsLab,
  operationsParticipantView,
  operationsPublicConfig,
  OPERATIONS_LAB_VERSION,
  type OperationsLabConfig,
  type OperationsLabState,
} from './operations/lab';
import { OPERATIONS_LAB_SCENARIOS } from './operations/scenarios';

import { LAB_KEYS, LAB_LABEL, LAB_NAME, LAB_TAGLINE, assertNever, isLabKey, type LabKey } from './labs';
export { LAB_KEYS, LAB_LABEL, LAB_NAME, LAB_TAGLINE, assertNever, isLabKey, type LabKey };
export type AnyConfig = CoreConfig | PiConfig | CapstoneConfig | OperationsLabConfig;
export type AnyState = CoreState | PiState | CapstoneState | OperationsLabState;
export type AnyDecisions = CoreDecisions | PiDecisions | CapstoneDecisions | OperationsDecision;

type InitOpts = { scenarioId: string; scenarioVersion: number; seed: number; difficulty: Difficulty };
type PublicEvent = Pick<EventDefinition, 'id' | 'title' | 'description' | 'tone'>;

interface LabEngine<C, S, D> {
  key: LabKey;
  /** Short product name, e.g. "PRAXIS CORE". */
  name: string;
  short: string;
  tagline: string;
  engineVersion: string;
  /**
   * Whether the lab may run in the browser demonstration. A lab whose hidden
   * state is assessed must not: browser demonstrations ship the configuration
   * to the client.
   */
  browserDemo: boolean;
  init(config: C, opts: InitOpts): S;
  step(config: C, state: S, decisions: unknown, injectEvents: string[]): S;
  sanitise(config: C, state: S, decisions: unknown): D;
  defaults(config: C, state: S): D;
  participantView(config: C, state: S): unknown;
  publicConfig(config: C): unknown;
  instructorEvents(config: C): PublicEvent[];
}

const fromEvents = (events: EventDefinition[]): PublicEvent[] =>
  events.filter((e) => e.kind === 'instructor').map((e) => ({ id: e.id, title: e.title, description: e.description, tone: e.tone }));

const CORE: LabEngine<CoreConfig, CoreState, CoreDecisions> = {
  key: 'core',
  name: 'PRAXIS CORE',
  short: 'CORE',
  tagline: 'enterprise management',
  engineVersion: `core-${ENGINE_VERSION}`,
  browserDemo: true,
  init: initCoreState,
  step: (c, s, d, inj) => stepCore(c, s, d as CoreDecisions, { injectEvents: inj }),
  sanitise: (c, s, d) => sanitiseDecisions(c, s, d as CoreDecisions),
  defaults: defaultDecisions,
  participantView: coreParticipantView,
  publicConfig: corePublicConfig,
  instructorEvents: (c) => fromEvents(c.events),
};

const PI: LabEngine<PiConfig, PiState, PiDecisions> = {
  key: 'pi',
  name: 'PRAXIS PI',
  short: 'PI',
  tagline: 'project intelligence',
  engineVersion: `pi-${ENGINE_VERSION}`,
  browserDemo: true,
  init: initPiState,
  step: (c, s, d, inj) => stepPi(c, s, d, { injectEvents: inj }),
  sanitise: sanitisePiDecisions,
  defaults: defaultPiDecisions,
  participantView: piParticipantView,
  publicConfig: piPublicConfig,
  instructorEvents: (c) => fromEvents(c.events),
};

const CAPSTONE: LabEngine<CapstoneConfig, CapstoneState, CapstoneDecisions> = {
  key: 'capstone',
  name: 'PRAXIS CAPSTONE',
  short: 'CAPSTONE',
  tagline: 'integrated enterprise campaign',
  engineVersion: CAPSTONE_ENGINE_VERSION,
  browserDemo: false,
  init: initCapstoneState,
  step: (c, s, d, inj) => stepCapstone(c, s, d, { injectEvents: inj }),
  sanitise: sanitiseCapstoneDecisions,
  defaults: defaultCapstoneDecisions,
  participantView: capstoneParticipantView,
  publicConfig: capstonePublicConfig,
  instructorEvents: (c) => fromEvents(c.enterprise.events),
};

const OPERATIONS: LabEngine<OperationsLabConfig, OperationsLabState, OperationsDecision> = {
  key: 'operations',
  name: 'PRAXIS OPERATIONS',
  short: 'OPERATIONS',
  tagline: 'operations and supply chain',
  engineVersion: OPERATIONS_LAB_VERSION,
  // Saved runs use the server; the unsaved formative version is /labs/operations.
  browserDemo: false,
  init: initOperationsLab,
  step: (c, s, d, inj) => stepOperationsLab(c, s, d, inj),
  sanitise: (c, _s, d) => sanitiseOperationsLab(c, d),
  defaults: (c) => defaultOperationsLab(c),
  participantView: operationsParticipantView,
  publicConfig: operationsPublicConfig,
  instructorEvents: (c) => c.events.map((e) => ({ id: e.id, title: e.title, description: e.description, tone: e.tone })),
};

export const LAB_ENGINES: { [K in LabKey]: LabEngine<never, never, unknown> } = {
  core: CORE as unknown as LabEngine<never, never, unknown>,
  pi: PI as unknown as LabEngine<never, never, unknown>,
  capstone: CAPSTONE as unknown as LabEngine<never, never, unknown>,
  operations: OPERATIONS as unknown as LabEngine<never, never, unknown>,
};

/** Engine for a lab, or an error for an unknown key (never a silent fallback). */
export function engineFor(lab: LabKey): LabEngine<AnyConfig, AnyState, AnyDecisions> {
  const e = (LAB_ENGINES as Record<string, unknown>)[lab];
  if (!e) throw new Error(`Unknown lab: ${String(lab)}`);
  return e as LabEngine<AnyConfig, AnyState, AnyDecisions>;
}

export interface CatalogueEntry {
  lab: LabKey;
  meta: ScenarioMeta;
  config: AnyConfig;
}

/**
 * Browser-safe catalogue: scenarios whose configuration may reach a client
 * bundle (CORE and PI, which run as in-browser demonstrations). Scenarios
 * with assessed hidden state (the capstone) are added only on the server, in
 * `src/server/catalogue.ts`, so their configuration never enters client code.
 */
export const CATALOGUE: CatalogueEntry[] = [
  ...CORE_SCENARIOS.map((s) => ({ lab: 'core' as const, meta: s.meta, config: s.config })),
  ...PI_SCENARIOS.map((s) => ({ lab: 'pi' as const, meta: s.meta, config: s.config })),
  ...OPERATIONS_LAB_SCENARIOS.map((s) => ({ lab: 'operations' as const, meta: s.meta, config: s.config })),
];

export function findScenario(id: string): CatalogueEntry | undefined {
  return CATALOGUE.find((e) => e.meta.id === id);
}

/** Scenarios that may run as an unsaved in-browser demonstration. */
export function demoAllowed(entry: CatalogueEntry): boolean {
  return engineFor(entry.lab).browserDemo;
}

export const LAB_ENGINE_VERSION: Record<LabKey, string> = {
  core: CORE.engineVersion,
  pi: PI.engineVersion,
  capstone: CAPSTONE.engineVersion,
  operations: OPERATIONS.engineVersion,
};

export function initState(lab: LabKey, config: AnyConfig, opts: InitOpts): AnyState {
  return engineFor(lab).init(config, opts);
}

export function stepState(lab: LabKey, config: AnyConfig, state: AnyState, decisions: unknown, injectEvents: string[] = []): AnyState {
  return engineFor(lab).step(config, state, decisions, injectEvents);
}

export function sanitise(lab: LabKey, config: AnyConfig, state: AnyState, decisions: unknown): AnyDecisions {
  return engineFor(lab).sanitise(config, state, decisions);
}

export function defaultsFor(lab: LabKey, config: AnyConfig, state: AnyState): AnyDecisions {
  return engineFor(lab).defaults(config, state);
}

export function participantView(lab: LabKey, config: AnyConfig, state: AnyState) {
  return engineFor(lab).participantView(config, state);
}

export function publicConfig(lab: LabKey, config: AnyConfig) {
  return engineFor(lab).publicConfig(config);
}

/** Events an instructor may inject into a running session. */
export function instructorEvents(lab: LabKey, config: AnyConfig): PublicEvent[] {
  return engineFor(lab).instructorEvents(config);
}

export function isFinished(state: AnyState): boolean {
  return state.status !== 'active';
}
