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
  '0006_board_examinations.sql',
  '0007_marking_rubrics.sql',
  '0008_contribution_portfolio.sql',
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

/**
 * A copied database hostname can contain NBSP characters introduced by a
 * wrapping code editor. WHATWG URL percent-encodes them, which causes DNS
 * resolution to fail. Repair only that exact artifact in a verified Neon
 * hostname; do not modify credentials, database names or connection options.
 */
export function normaliseNeonConnectionString(value: string): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return value;
  }
  if (url.protocol !== 'postgres:' && url.protocol !== 'postgresql:') return value;
  if (!/%C2%A0/i.test(url.hostname)) return value;
  const hostname = url.hostname.replace(/%C2%A0/gi, '');
  if (!/^ep-[a-z0-9-]+(?:\.[a-z0-9-]+)+\.aws\.neon\.tech$/i.test(hostname)) return value;
  url.hostname = hostname;
  return url.toString();
}
