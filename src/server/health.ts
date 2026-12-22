import 'server-only';
import { databaseConfigured, q, ServiceUnavailable } from './db';
import { ENGINE_VERSION } from '@/engine/kernel/types';
import { evaluateReadiness, sessionReady, type DatabaseStatus, type Readiness } from './readiness';

export type { DatabaseStatus } from './readiness';

/** Liveness and institutional readiness are separate. Never returns credentials. */
export async function health(): Promise<Readiness & { ok: boolean; engineVersion: string }> {
  let database: DatabaseStatus = 'not-configured';
  let applied: string[] | null = null;
  if (databaseConfigured()) {
    try {
      const rows = await q<{ name: string }>('select name from praxis_migrations order by name');
      database = 'connected';
      applied = rows.map((row) => row.name);
    } catch (e) {
      // PostgreSQL undefined_table: we reached the server, but schema setup
      // has not started. A connection failure is a different problem.
      if (typeof e === 'object' && e !== null && 'code' in e && e.code === '42P01') {
        database = 'connected';
        applied = [];
      } else {
        database = 'unreachable';
      }
    }
  }
  const readiness = evaluateReadiness(database, applied, sessionReady(process.env.SESSION_SECRET, process.env.NODE_ENV === 'production'));
  return { ok: database !== 'unreachable', engineVersion: ENGINE_VERSION, ...readiness };
}

/** Call before writes, especially registration: avoid creating a user and then failing session creation. */
export async function assertInstitutionalReady(): Promise<void> {
  const result = await health();
  if (!result.ready) {
    throw new ServiceUnavailable('Accounts and saved runs are temporarily unavailable. Try a formative demonstration or check the deployment status.');
  }
}
