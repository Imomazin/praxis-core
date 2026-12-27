import type { ScenarioMeta } from '../../scenario';
import type { CapstoneConfig } from '../types';
import { kestrelCapstoneConfig, kestrelCapstoneMeta } from './kestrel-group';

export interface CapstoneScenario {
  meta: ScenarioMeta;
  config: CapstoneConfig;
}

export const CAPSTONE_SCENARIOS: CapstoneScenario[] = [{ meta: kestrelCapstoneMeta, config: kestrelCapstoneConfig }];
