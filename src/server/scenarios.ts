import { FULL_CATALOGUE } from '@/server/catalogue';
/**
 * Scenario versions. Library scenarios are defined in code (src/engine/<lab>/scenarios)
 * and registered in scenario_versions with a content hash the first time
 * they are used. A session always runs against the stored configuration of
 * the version it was created with, so later edits never change a past run.
 */
import 'server-only';
import type pg from 'pg';
import { LAB_ENGINE_VERSION, type AnyConfig, type LabKey } from '@/engine/registry';
import type { ScenarioMeta } from '@/engine/scenario';
import { one } from './db';
import { hashValue } from './hash';
import { notFound } from './errors';

export interface ScenarioVersionRow {
  id: string;
  lab: LabKey;
  scenario_key: string;
  version: number;
  title: string;
  config: AnyConfig;
  meta: ScenarioMeta;
  config_hash: string;
  engine_version: string;
}

export async function ensureLibraryVersion(scenarioKey: string, db?: pg.PoolClient): Promise<ScenarioVersionRow> {
  const entry = FULL_CATALOGUE.find((e) => e.meta.id === scenarioKey);
  if (!entry) throw notFound('That scenario does not exist.');
  const configHash = hashValue(entry.config);
  const existing = await one<ScenarioVersionRow>(
    `select id, lab, scenario_key, version, title, config, meta, config_hash, engine_version from scenario_versions
      where organisation_id is null and lab = $1 and scenario_key = $2 and version = $3`,
    [entry.lab, entry.meta.id, entry.meta.version],
    db,
  );
  if (existing) {
    if (existing.config_hash !== configHash) {
      // The code changed without a version bump. Keep serving the stored
      // configuration (sessions must stay reproducible) and log loudly.
      console.warn(`[praxis] scenario ${scenarioKey} v${entry.meta.version} differs from the stored version; bump meta.version to publish the change.`);
    }
    return existing;
  }
  const row = await one<ScenarioVersionRow>(
    `insert into scenario_versions (organisation_id, lab, scenario_key, version, title, status, config, meta, config_hash, engine_version)
     values (null, $1, $2, $3, $4, 'published', $5, $6, $7, $8)
     on conflict do nothing
     returning id, lab, scenario_key, version, title, config, meta, config_hash, engine_version`,
    [entry.lab, entry.meta.id, entry.meta.version, entry.meta.title, JSON.stringify(entry.config), JSON.stringify(entry.meta), configHash, LAB_ENGINE_VERSION[entry.lab]],
    db,
  );
  if (row) return row;
  // Lost a race with a concurrent insert.
  return (await one<ScenarioVersionRow>(
    `select id, lab, scenario_key, version, title, config, meta, config_hash, engine_version from scenario_versions
      where organisation_id is null and lab = $1 and scenario_key = $2 and version = $3`,
    [entry.lab, entry.meta.id, entry.meta.version],
    db,
  ))!;
}

export async function getScenarioVersion(id: string, db?: pg.PoolClient): Promise<ScenarioVersionRow> {
  const row = await one<ScenarioVersionRow>(
    `select id, lab, scenario_key, version, title, config, meta, config_hash, engine_version from scenario_versions where id = $1`,
    [id],
    db,
  );
  if (!row) throw notFound('Scenario version not found.');
  return row;
}
