#!/usr/bin/env node
// Apply SQL migrations in db/migrations in lexical order.
//
// - Records applied files (with a SHA-256 checksum) in praxis_migrations.
// - Each file runs in its own transaction.
// - Migrations are written to be idempotent, so a database that already has
//   0001 applied by the earlier ad-hoc process is brought under tracking
//   safely: 0001 is re-run (no-op) and recorded.
// - Refuses to run when a recorded migration's checksum has changed.
//
// Usage: DATABASE_URL=... node scripts/migrate.mjs [--dry-run]
import { readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const here = path.dirname(fileURLToPath(import.meta.url));
const dir = path.resolve(here, '..', 'db', 'migrations');
const dryRun = process.argv.includes('--dry-run');
const url = process.env.DATABASE_URL;
if (!url) {
  console.error('DATABASE_URL is not set. See .env.example.');
  process.exit(1);
}

const files = readdirSync(dir).filter((f) => /^\d{4}_.+\.sql$/.test(f)).sort();
const client = new pg.Client({ connectionString: url });
await client.connect();
try {
  await client.query(`create table if not exists praxis_migrations (
    name text primary key,
    checksum text not null,
    applied_at timestamptz not null default now()
  )`);
  const { rows } = await client.query('select name, checksum from praxis_migrations');
  const applied = new Map(rows.map((r) => [r.name, r.checksum]));
  for (const file of files) {
    const sql = readFileSync(path.join(dir, file), 'utf8');
    const checksum = createHash('sha256').update(sql).digest('hex');
    if (applied.has(file)) {
      if (applied.get(file) !== checksum) {
        throw new Error(`Migration ${file} has changed since it was applied. Write a new migration instead.`);
      }
      console.log(`= ${file} (already applied)`);
      continue;
    }
    if (dryRun) {
      console.log(`~ ${file} (would apply)`);
      continue;
    }
    await client.query('begin');
    try {
      await client.query(sql);
      await client.query('insert into praxis_migrations (name, checksum) values ($1, $2)', [file, checksum]);
      await client.query('commit');
      console.log(`+ ${file}`);
    } catch (err) {
      await client.query('rollback');
      throw new Error(`Migration ${file} failed: ${err.message}`);
    }
  }
} finally {
  await client.end();
}
