import { describe, expect, it } from 'vitest';
import { stream, deriveSeed } from '@/engine/kernel/rng';
import { summarise, percentileRank, hhi, saturate } from '@/engine/kernel/math';
import { createEventState, evaluateCondition, modified, resolveEvents, type EventDefinition } from '@/engine/kernel/events';
import { Ledger, closePeriod, emptyBalances } from '@/engine/kernel/ledger';

describe('random streams', () => {
  it('are reproducible for the same seed, period and key', () => {
    const a = stream(42, 3, 'demand');
    const b = stream(42, 3, 'demand');
    const xs = Array.from({ length: 20 }, () => a.next());
    const ys = Array.from({ length: 20 }, () => b.next());
    expect(xs).toEqual(ys);
  });

  it('differ across keys, periods and seeds (common random numbers are per stream)', () => {
    const base = stream(42, 3, 'demand').next();
    expect(stream(42, 3, 'supply').next()).not.toBe(base);
    expect(stream(42, 4, 'demand').next()).not.toBe(base);
    expect(stream(43, 3, 'demand').next()).not.toBe(base);
  });

  it('produce plausible distributions', () => {
    const s = stream(1, 1, 'test');
    const u = Array.from({ length: 20000 }, () => s.next());
    expect(Math.min(...u)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...u)).toBeLessThan(1);
    expect(summarise(u).mean).toBeCloseTo(0.5, 1);
    const n = Array.from({ length: 20000 }, () => s.normal(10, 2));
    const sn = summarise(n);
    expect(sn.mean).toBeCloseTo(10, 0);
    const ln = Array.from({ length: 20000 }, () => s.lognormalFactor(0.2));
    expect(summarise(ln).mean).toBeCloseTo(1, 1);
  });

  it('derives distinct, stable seeds', () => {
    expect(deriveSeed(7, 'a')).toBe(deriveSeed(7, 'a'));
    expect(deriveSeed(7, 'a')).not.toBe(deriveSeed(7, 'b'));
  });
});

describe('math helpers', () => {
  it('computes percentile ranks and concentration', () => {
    expect(percentileRank([1, 2, 3, 4], 2.5)).toBeCloseTo(0.5);
    expect(hhi([1])).toBeCloseTo(1);
    expect(hhi([0.5, 0.5])).toBeCloseTo(0.5);
    expect(saturate(0, 10)).toBe(0);
    expect(saturate(1e9, 10)).toBeCloseTo(1);
  });
});

describe('event engine', () => {
  const defs: EventDefinition[] = [
    { id: 'scheduled', title: 'S', description: '', kind: 'scheduled', trigger: { period: 2 }, effects: [{ target: 'x', op: 'multiply', value: 2, duration: 2 }], visibility: 'public', tone: 'neutral' },
    { id: 'conditional', title: 'C', description: '', kind: 'conditional', trigger: { when: { metric: 'cash', op: '<', value: 0 } }, effects: [{ target: 'y', op: 'add', value: 5, duration: 1 }], visibility: 'hidden', tone: 'warning' },
    { id: 'advanced', title: 'A', description: '', kind: 'scheduled', trigger: { period: 1 }, effects: [{ target: 'z', op: 'set', value: 9, duration: 0 }], visibility: 'public', tone: 'neutral', tags: ['advanced'] },
    { id: 'instructor', title: 'I', description: '', kind: 'instructor', trigger: {}, effects: [{ target: 'x', op: 'add', value: 1, duration: 1 }], visibility: 'public', tone: 'critical' },
  ];

  it('evaluates nested conditions', () => {
    expect(evaluateCondition({ all: [{ metric: 'a', op: '>', value: 1 }, { not: { metric: 'b', op: '==', value: 0 } }] }, { a: 2, b: 1 })).toBe(true);
    expect(evaluateCondition({ any: [{ metric: 'a', op: '<', value: 0 }, { metric: 'b', op: '>=', value: 2 }] }, { a: 2, b: 1 })).toBe(false);
  });

  it('fires scheduled events once, applies modifiers for their duration and then expires them', () => {
    const es = createEventState();
    resolveEvents(defs, es, 1, { cash: 10 }, 1, { advancedEvents: false, volatility: 1 });
    expect(modified(es, 'z', 1, 1)).toBe(1); // advanced event skipped
    const fired = resolveEvents(defs, es, 2, { cash: 10 }, 1, { advancedEvents: false, volatility: 1 });
    expect(fired.map((f) => f.eventId)).toEqual(['scheduled']);
    expect(modified(es, 'x', 10, 2)).toBe(20);
    expect(modified(es, 'x', 10, 3)).toBe(20);
    expect(modified(es, 'x', 10, 4)).toBe(10);
    const again = resolveEvents(defs, es, 3, { cash: 10 }, 1, { advancedEvents: false, volatility: 1 });
    expect(again).toHaveLength(0);
  });

  it('fires conditional events when the condition holds and queued instructor events on demand', () => {
    const es = createEventState();
    es.queued.push('instructor');
    const fired = resolveEvents(defs, es, 1, { cash: -5 }, 1, { advancedEvents: true, volatility: 1 });
    expect(fired.map((f) => f.eventId).sort()).toEqual(['advanced', 'conditional', 'instructor']);
    expect(modified(es, 'y', 0, 1)).toBe(5);
    expect(modified(es, 'z', 1, 50)).toBe(9); // permanent
  });
});

describe('double-entry ledger', () => {
  it('rejects unbalanced entries', () => {
    const l = new Ledger(emptyBalances());
    expect(() => l.post({ memo: 'bad', lines: [{ account: 'cash', amount: 10 }, { account: 'revenue', amount: -5 }] })).toThrow();
  });

  it('produces statements that satisfy accounting identities', () => {
    const opening = emptyBalances();
    opening.cash = 1000;
    opening.shareCapital = -1000;
    const l = new Ledger(opening);
    l.move('Credit sale', 'receivables', 'revenue', 500, 'operating', 'Customers');
    l.move('Cash received', 'cash', 'receivables', 300, 'operating', 'Customers');
    l.move('Materials bought', 'inventoryMaterials', 'payables', 200, 'operating', 'Suppliers');
    l.move('Materials used', 'cogs', 'inventoryMaterials', 150, 'operating', 'Suppliers');
    l.move('Supplier paid', 'payables', 'cash', 120, 'operating', 'Suppliers');
    l.move('Machine bought', 'ppeGross', 'cash', 400, 'investing', 'Capital expenditure');
    l.move('Depreciation', 'depreciation', 'accumDepreciation', 40, 'operating', 'Depreciation');
    l.move('Loan drawn', 'cash', 'termDebt', 250, 'financing', 'Term debt drawn');
    const { statements, closing } = closePeriod(l, 0);
    for (const v of Object.values(statements.checks)) expect(Math.abs(v)).toBeLessThan(1e-6);
    expect(statements.income.revenue).toBeCloseTo(500);
    expect(statements.income.netIncome).toBeCloseTo(500 - 150 - 40);
    expect(statements.balance.cash).toBeCloseTo(1000 + 300 - 120 - 400 + 250);
    expect(closing.cash).toBeCloseTo(statements.balance.cash);
  });
});
