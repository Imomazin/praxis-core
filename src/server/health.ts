import 'server-only';
import { databaseConfigured, one } from './db';
import { ENGINE_VERSION } from '@/engine/kernel/types';

export type DatabaseStatus = 'connected' | 'not-configured' | 'unreachable';

/** Honest database status. Reveals no configuration values. */
export async function health(): Promise<{ ok: boolean; engineVersion: string; database: DatabaseStatus; migrations: number | null }> {
  let database: DatabaseStatus = 'not-configured';
  let migrations: number | null = null;
  if (databaseConfigured()) {
    try {
      const r = await one<{ n: string }>('select count(*)::text as n from praxis_migrations');
      database = 'connected';
      migrations = Number(r?.n ?? 0);
    } catch {
      database = 'unreachable';
    }
  }
  return { ok: true, engineVersion: ENGINE_VERSION, database, migrations };
}
