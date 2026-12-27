import { describe, expect, it } from 'vitest';
import { readdirSync } from 'node:fs';
import { evaluateReadiness, REQUIRED_MIGRATIONS, sessionReady, normaliseNeonConnectionString } from '../../src/server/readiness';

describe('institutional readiness', () => {
  it('tracks every migration required by this release', () => {
    expect([...REQUIRED_MIGRATIONS]).toEqual(readdirSync('db/migrations').filter((n) => /^\d{4}_.+\.sql$/.test(n)).sort());
  });
  it('is not ready without a database or when connection fails', () => {
    expect(evaluateReadiness('not-configured', null, true).ready).toBe(false);
    expect(evaluateReadiness('unreachable', null, true).ready).toBe(false);
  });
  it('is not ready on an old schema even when the database is reachable', () => {
    const r = evaluateReadiness('connected', REQUIRED_MIGRATIONS.slice(0, -1), true);
    expect(r.schema).toBe('outdated');
    expect(r.ready).toBe(false);
    expect(evaluateReadiness('connected', ['other_migration.sql'], true).ready).toBe(false);
  });
  it('requires production session configuration and all named migrations', () => {
    expect(sessionReady(undefined, true)).toBe(false);
    expect(sessionReady('short', true)).toBe(false);
    expect(sessionReady('x'.repeat(32), true)).toBe(true);
    expect(sessionReady(undefined, false)).toBe(true);
    expect(evaluateReadiness('connected', REQUIRED_MIGRATIONS, false).ready).toBe(false);
    expect(evaluateReadiness('connected', REQUIRED_MIGRATIONS, true).ready).toBe(true);
  });
});

describe('Neon connection configuration', () => {
  const standard = 'postgresql://user:p%40ss@ep-demo-pooler.c-12.us-east-1.aws.neon.tech/praxis?sslmode=require&channel_binding=require';
  it('preserves valid connection details', () => {
    expect(normaliseNeonConnectionString(standard)).toBe(standard);
  });
  it('removes non-breaking spaces only from a Neon hostname', () => {
    const wrapped = standard.replace('neon.tech', 'neon  .tech');
    expect(normaliseNeonConnectionString(wrapped)).toBe(standard);
    expect(normaliseNeonConnectionString(standard.replace('neon.tech', 'neon%C2%A0.tech'))).toBe(standard);
  });
  it('does not rewrite unknown hosts or whitespace in passwords', () => {
    const unknown = standard.replace('aws.neon.tech', 'example .com');
    expect(normaliseNeonConnectionString(unknown)).toBe(unknown);
    const password = standard.replace('p%40ss', 'p%C2%A0ss');
    expect(normaliseNeonConnectionString(password)).toBe(password);
  });
});
