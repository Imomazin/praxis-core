import type { ScenarioMeta } from '../../scenario';
import type { PiConfig } from '../types';
import { northbridgeConfig, northbridgeMeta } from './northbridge';

export interface PiScenario {
  meta: ScenarioMeta;
  config: PiConfig;
}

export const PI_SCENARIOS: PiScenario[] = [{ meta: northbridgeMeta, config: northbridgeConfig }];

export function getPiScenario(id: string): PiScenario | undefined {
  return PI_SCENARIOS.find((s) => s.meta.id === id);
}
