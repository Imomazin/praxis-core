import { route, json } from '@/server/http';
import { databaseConfigured, one } from '@/server/db';
import { ENGINE_VERSION } from '@/engine/kernel/types';

export const dynamic = 'force-dynamic';

/** Liveness plus an honest database status. Reveals no configuration values. */
export const GET = route(async () => {
  let database: 'connected' | 'not-configured' | 'unreachable' = 'not-configured';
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
  return json({ ok: true, engineVersion: ENGINE_VERSION, database, migrations }, { status: database === 'unreachable' ? 503 : 200 });
});
