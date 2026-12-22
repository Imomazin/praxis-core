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
        // Log only controlled diagnostic categories and codes, never the
        // connection string, database hostname, username, or raw error.
        const error = e as { code?: unknown; message?: unknown };
        const code = typeof error?.code === 'string' && /^[A-Z0-9_]{1,40}$/.test(error.code)
          ? error.code : 'UNCLASSIFIED';
        const message = typeof error?.message === 'string' ? error.message : '';
        const category = /timeout|timed out/i.test(message) ? 'timeout'
          : /password|authentication|sasl|scram/i.test(message) ? 'authentication'
          : /certificate|tls|ssl/i.test(message) ? 'tls'
          : /getaddrinfo|name resolution|enotfound/i.test(message) ? 'dns'
          : /channel binding/i.test(message) ? 'channel-binding'
          : /connection|socket/i.test(message) ? 'connection'
          : 'query-or-config';
        console.warn('[praxis:readiness] database check failed', { code, category });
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
