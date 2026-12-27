import { describe, expect, it } from 'vitest';
import { capstoneRubricTemplate, criterionScoresSchema, levelFor, outcomeAttainment, rubricSchema, scoresProblem, weightedMark, type Rubric } from '@/lib/rubric';

const tpl = capstoneRubricTemplate();
const clone = (): Rubric => JSON.parse(JSON.stringify(tpl));
const errors = (r: unknown) => {
  const p = rubricSchema.safeParse(r);
  return p.success ? [] : p.error.issues.map((i) => i.message);
};

describe('marking rubrics (G-09)', () => {
  it('the template is valid: weights sum to 100, every outcome is assessed, levels cover 0–100', () => {
    expect(errors(tpl)).toEqual([]);
    expect(tpl.criteria.reduce((a, c) => a + c.weight, 0)).toBe(100);
  });

  it('rejects weights that do not sum to 100', () => {
    const r = clone();
    r.criteria[0].weight += 5;
    expect(errors(r).join(' ')).toMatch(/add up to 100 \(they add up to 105\)/);
  });

  it('rejects unknown outcomes, unmapped criteria and unassessed outcomes', () => {
    const a = clone();
    a.criteria[0].outcomes = ['lo9'];
    expect(errors(a).join(' ')).toMatch(/unknown learning outcome/);
    const b = clone();
    b.criteria[1].outcomes = [];
    expect(errors(b).join(' ')).toMatch(/at least one learning outcome/);
    const c = clone();
    c.criteria = c.criteria.map((x) => ({ ...x, outcomes: x.outcomes.filter((o) => o !== 'lo4') }));
    c.criteria.find((x) => x.id === 'stakeholders')!.outcomes = ['lo1'];
    expect(errors(c).join(' ')).toMatch(/No criterion assesses LO4/);
  });

  it('rejects level scales with gaps, overlaps or incomplete coverage', () => {
    const gap = clone();
    gap.levels[1].min = 41;
    expect(errors(gap).join(' ')).toMatch(/gap or overlap/);
    const short = clone();
    short.levels[4].max = 99;
    expect(errors(short).join(' ')).toMatch(/cover 0 to 100/);
  });

  it('rejects duplicate criterion ids', () => {
    const r = clone();
    r.criteria[1].id = r.criteria[0].id;
    expect(errors(r).join(' ')).toMatch(/share the id/);
  });

  it('computes the weighted mark to one decimal place', () => {
    const all = (v: number) => Object.fromEntries(tpl.criteria.map((c) => [c.id, v]));
    expect(weightedMark(tpl, all(64))).toBe(64);
    // performance 15, strategy 20, finance 20, uncertainty 20, stakeholders 15, reflection 10
    const s = { performance: 40, strategy: 70, finance: 55.5, uncertainty: 62, stakeholders: 81, reflection: 49 };
    expect(weightedMark(tpl, s)).toBe(Math.round((40 * 15 + 70 * 20 + 55.5 * 20 + 62 * 20 + 81 * 15 + 49 * 10) / 10) / 10);
    expect(weightedMark(tpl, s)).toBe(60.6);
  });

  it('requires every criterion and nothing else', () => {
    const s = Object.fromEntries(tpl.criteria.map((c) => [c.id, 50]));
    expect(scoresProblem(tpl, s)).toBeNull();
    const { finance: _f, ...missing } = s;
    expect(scoresProblem(tpl, missing)).toMatch(/Financial literacy/);
    expect(scoresProblem(tpl, { ...s, invented: 90 })).toMatch(/not in this rubric/);
    expect(criterionScoresSchema.safeParse({ finance: 55.55 }).success).toBe(false);
    expect(criterionScoresSchema.safeParse({ finance: 101 }).success).toBe(false);
    expect(criterionScoresSchema.safeParse({ finance: 55.5 }).success).toBe(true);
  });

  it('bands scores into levels, including fractional boundary scores', () => {
    expect(levelFor(tpl, 39.9)?.label).toBe('Below threshold');
    expect(levelFor(tpl, 40)?.label).toBe('Threshold');
    expect(levelFor(tpl, 69.9)?.label).toBe('Good');
    expect(levelFor(tpl, 100)?.label).toBe('Excellent');
  });

  it('reports attainment per learning outcome from the criteria that assess it', () => {
    const s = { performance: 40, strategy: 70, finance: 55, uncertainty: 62, stakeholders: 81, reflection: 49 };
    const by = Object.fromEntries(outcomeAttainment(tpl, s).map((x) => [x.outcome.code, x.score]));
    // LO1: performance 15, strategy 20, reflection 10
    expect(by.LO1).toBe(Math.round(((40 * 15 + 70 * 20 + 49 * 10) / 45) * 10) / 10);
    expect(by.LO2).toBe(55);
    // LO3: uncertainty 20, reflection 10
    expect(by.LO3).toBe(Math.round(((62 * 20 + 49 * 10) / 30) * 10) / 10);
    expect(by.LO4).toBe(81);
  });
});
