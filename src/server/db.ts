/**
 * PostgreSQL access (server only).
 *
 * One pooled client per server process. In development the pool is cached on
 * globalThis so hot reloads do not leak connections. DATABASE_URL is read
 * from the environment only; it is never committed (see .env.example).
 */
import 'server-only';
import pg from 'pg';
import { normaliseNeonConnectionString } from './readiness';

type Queryable = pg.Pool | pg.PoolClient;

const g = globalThis as unknown as { __praxisPool?: pg.Pool };

export function databaseConfigured(): boolean {
  return Boolean(process.env.DATABASE_URL);
}

export function pool(): pg.Pool {
  if (!g.__praxisPool) {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) throw new ServiceUnavailable('Database is not configured (DATABASE_URL is unset).');
    const normalised = normaliseNeonConnectionString(connectionString);
    if (normalised !== connectionString) console.warn('[praxis:database] removed invisible whitespace from Neon hostname');
    g.__praxisPool = new pg.Pool({ connectionString: normalised, max: Number(process.env.PG_POOL_MAX ?? 5), idleTimeoutMillis: 10_000, connectionTimeoutMillis: 5_000 });
  }
  return g.__praxisPool;
}

export class ServiceUnavailable extends Error {
  status = 503;
}

export async function q<T extends pg.QueryResultRow = Record<string, unknown>>(text: string, params: unknown[] = [], db: Queryable = pool()): Promise<T[]> {
  const res = await db.query<T>(text, params as unknown[]);
  return res.rows;
}

export async function one<T extends pg.QueryResultRow = Record<string, unknown>>(text: string, params: unknown[] = [], db: Queryable = pool()): Promise<T | null> {
  const rows = await q<T>(text, params, db);
  return rows[0] ?? null;
}

export async function tx<T>(fn: (c: pg.PoolClient) => Promise<T>): Promise<T> {
  const c = await pool().connect();
  try {
    await c.query('begin');
    const out = await fn(c);
    await c.query('commit');
    return out;
  } catch (e) {
    await c.query('rollback').catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}

/** Close the pool (tests and scripts). */
export async function closePool() {
  if (g.__praxisPool) {
    await g.__praxisPool.end();
    g.__praxisPool = undefined;
  }
}
