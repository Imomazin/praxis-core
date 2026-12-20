import type { ScenarioMeta } from '../../scenario';
import type { CoreConfig } from '../types';
import { kestrelConfig, kestrelMeta } from './kestrel';
import { haldenConfig, haldenMeta } from './halden';
import { ledgerlineConfig, ledgerlineMeta } from './ledgerline';
import { adebayoConfig, adebayoMeta } from './adebayo';

export interface CoreScenario {
  meta: ScenarioMeta;
  config: CoreConfig;
}

export const CORE_SCENARIOS: CoreScenario[] = [
  { meta: kestrelMeta, config: kestrelConfig },
  { meta: haldenMeta, config: haldenConfig },
  { meta: ledgerlineMeta, config: ledgerlineConfig },
  { meta: adebayoMeta, config: adebayoConfig },
];
