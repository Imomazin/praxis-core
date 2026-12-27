/**
 * Full scenario catalogue, server only. Adds scenarios whose configuration
 * contains assessed hidden information (the capstone) to the browser-safe
 * catalogue. Importing this from a client component fails the build.
 */
import 'server-only';
import { CATALOGUE as BROWSER_CATALOGUE, type CatalogueEntry } from '@/engine/registry';
import { CAPSTONE_SCENARIOS } from '@/engine/capstone/scenarios';

export const FULL_CATALOGUE: CatalogueEntry[] = [
  ...BROWSER_CATALOGUE,
  ...CAPSTONE_SCENARIOS.map((s) => ({ lab: 'capstone' as const, meta: s.meta, config: s.config })),
];

export function findAnyScenario(id: string): CatalogueEntry | undefined {
  return FULL_CATALOGUE.find((e) => e.meta.id === id);
}
