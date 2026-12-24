/**
 * Persistence invariants: a session's state is stored as PostgreSQL jsonb,
 * which (a) turns non-finite numbers into null and (b) reorders object keys
 * (shorter keys first, then bytewise). Stepping from a stored-and-reloaded
 * state must give exactly the same result as stepping in memory, otherwise
 * replay verification and resumed sessions would drift.
 */
import { describe, expect, it } from 'vitest';
import { initState, stepState, defaultsFor, instructorEvents } from '@/engine/registry';
import { hashValue } from '@/server/hash';
import { CAPSTONE_SCENARIOS } from '@/engine/capstone/scenarios';
import { CATALOGUE as BROWSER_CATALOGUE } from '@/engine/registry';

const CATALOGUE = [...BROWSER_CATALOGUE, ...CAPSTONE_SCENARIOS.map((s) => ({ lab: 'capstone' as const, meta: s.meta, config: s.config }))];

/** Emulate jsonb: JSON round trip with keys re-ordered the way jsonb stores them. */
function jsonbRoundTrip<T>(v: T): T {
  const reorder = (x: unknown): unknown => {
    if (Array.isArray(x)) return x.map(reorder);
    if (x && typeof x === 'object') {
      const keys = Object.keys(x as object).sort((a, b) => a.length - b.length || (a < b ? -1 : a > b ? 1 : 0));
      return Object.fromEntries(keys.map((k) => [k, reorder((x as Record<string, unknown>)[k])]));
    }
    return x;
  };
  return reorder(JSON.parse(JSON.stringify(v))) as T;
}

describe('state survives jsonb persistence without changing outcomes', () => {
  for (const entry of CATALOGUE) {
    for (const difficulty of ['foundation', 'executive'] as const) {
      it(`${entry.meta.id} (${difficulty})`, () => {
        const opts = { scenarioId: entry.meta.id, scenarioVersion: entry.meta.version, seed: 4242, difficulty };
        let mem = initState(entry.lab, entry.config, opts);
        let db = jsonbRoundTrip(mem);
        expect(hashValue(db)).toBe(hashValue(mem));
        const injectable = instructorEvents(entry.lab, entry.config)[0]?.id;
        while (mem.status === 'active') {
          const d = defaultsFor(entry.lab, entry.config, mem);
          const inject = injectable && mem.period === 2 ? [injectable] : [];
          mem = stepState(entry.lab, entry.config, mem, d, inject);
          db = jsonbRoundTrip(stepState(entry.lab, entry.config, db, jsonbRoundTrip(d), inject));
          expect(hashValue(db), `period ${mem.period}`).toBe(hashValue(mem));
        }
        expect(JSON.stringify(mem)).not.toContain('null,"until"');
      });
    }
  }
});
