/**
 * Deployment readiness: build success and liveness do not mean that the
 * institutional application can accept accounts or runs.
 *
 * Keep this manifest in step with additive migrations (tested below).
 */
export const REQUIRED_MIGRATIONS = [
  '0001_core.sql',
  '0002_praxis_platform.sql',
  '0003_capstone_lab.sql',
  '0004_capstone_market.sql',
  '0005_assessment_moderation.sql',
] as const;

export type DatabaseStatus = 'connected' | 'not-configured' | 'unreachable';
export type SchemaStatus = 'current' | 'outdated' | 'unknown';
export type Readiness = {
  database: DatabaseStatus;
  migrations: number | null;
  schema: SchemaStatus;
  requiredMigrations: number;
  sessionConfigured: boolean;
  ready: boolean;
};

export function evaluateReadiness(
  database: DatabaseStatus,
  applied: readonly string[] | null,
  sessionConfigured: boolean,
): Readiness {
  const schema: SchemaStatus = database !== 'connected' || applied === null
    ? 'unknown'
    : REQUIRED_MIGRATIONS.every((name) => applied.includes(name)) ? 'current' : 'outdated';
  return {
    database,
    migrations: applied === null ? null : applied.length,
    schema,
    requiredMigrations: REQUIRED_MIGRATIONS.length,
    sessionConfigured,
    ready: database === 'connected' && schema === 'current' && sessionConfigured,
  };
}

export function sessionReady(secret: string | undefined, production: boolean): boolean {
  return !production || Boolean(secret && secret.length >= 32);
}
