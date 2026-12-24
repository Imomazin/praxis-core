import { describe, it, expect } from 'vitest';
import { rightsFor, mergeSections, changedSections, parseRole, sectionOwners } from '@/engine/roles';

describe('executive roles', () => {
  it('owns every decision section exactly once', () => {
    for (const lab of ['core', 'capstone'] as const) {
      const owners = sectionOwners(lab);
      const all = (['chief-executive', 'finance', 'operations', 'commercial', 'people'] as const).flatMap((r) => rightsFor(lab, r, ['chief-executive', 'finance', 'operations', 'commercial', 'people']).sections);
      expect(all.sort()).toEqual(Object.keys(owners).sort());
    }
  });
  it('is open without a chief executive and gives unheld areas to the chief executive', () => {
    expect(rightsFor('capstone', 'finance', ['finance', null])).toMatchObject({ enforced: false, canCommit: true });
    const ceo = rightsFor('capstone', 'chief-executive', ['chief-executive', 'finance']);
    expect(ceo.sections).toContain('core.people');
    expect(ceo.sections).not.toContain('core.finance');
    expect(rightsFor('capstone', null, ['chief-executive'])).toMatchObject({ enforced: true, sections: [], canCommit: false });
  });
  it('merges only the granted sections and detects changes', () => {
    const base = { core: { finance: { dividend: 0 }, people: { wageIndex: 1 } }, board: { posture: null } };
    const input = { core: { finance: { dividend: 5 }, people: { wageIndex: 2 } }, board: { posture: 'cost' } };
    const m = mergeSections(base, input, ['core.finance']);
    expect(m).toEqual({ core: { finance: { dividend: 5 }, people: { wageIndex: 1 } }, board: { posture: null } });
    expect(base.core.finance.dividend).toBe(0);
    expect(changedSections('capstone', base, input).sort()).toEqual(['board', 'core.finance', 'core.people']);
  });
  it('reads role ids and labels', () => {
    expect(parseRole('Finance director')).toBe('finance');
    expect(parseRole('CHIEF-EXECUTIVE')).toBe('chief-executive');
    expect(parseRole('Treasurer')).toBeNull();
  });
});
