/**
 * Marking rubrics aligned with module learning outcomes (gap G-09).
 *
 * Shared by the server (which enforces every rule) and the client (which only
 * previews). A rubric belongs to one assignment and freezes with the marking
 * policy when the first mark is recorded, so every mark in an assignment is
 * made against the same rubric.
 *
 * - Criteria carry integer weights summing to 100 and map to one or more of
 *   the module's learning outcomes.
 * - Markers score each criterion 0–100. The mark is the weighted sum, computed
 *   on the server, one decimal place. A marker cannot type a total that
 *   disagrees with their criterion scores.
 * - The level scale (bands of 0–100) is the institution's to define. The
 *   template's bands and outcomes are placeholders to replace, not an
 *   institutional or accreditation standard.
 */
import { z } from 'zod';

export interface RubricLevel {
  label: string;
  min: number;
  max: number;
}
export interface RubricOutcome {
  id: string;
  code: string;
  text: string;
}
export interface RubricCriterion {
  id: string;
  title: string;
  description: string;
  weight: number;
  outcomes: string[];
  /** Where the marker should look for evidence in Praxis. */
  evidence?: string;
}
export interface Rubric {
  title: string;
  outcomes: RubricOutcome[];
  criteria: RubricCriterion[];
  levels: RubricLevel[];
}
export type CriterionScores = Record<string, number>;

const id = z.string().regex(/^[a-z0-9-]{1,40}$/, 'Use lower-case letters, digits and hyphens.');
const oneDp = (v: number) => Math.abs(Math.round(v * 10) - v * 10) < 1e-9;

export const rubricSchema = z
  .object({
    title: z.string().trim().min(1).max(120),
    outcomes: z.array(z.object({ id, code: z.string().trim().min(1).max(20), text: z.string().trim().min(1).max(400) })).max(12),
    criteria: z
      .array(
        z.object({
          id,
          title: z.string().trim().min(1).max(120),
          description: z.string().trim().max(800),
          weight: z.number().int().min(1).max(100),
          outcomes: z.array(id).max(12),
          evidence: z.string().trim().max(300).optional(),
        }),
      )
      .min(1)
      .max(12),
    levels: z.array(z.object({ label: z.string().trim().min(1).max(40), min: z.number().int().min(0).max(100), max: z.number().int().min(0).max(100) })).min(2).max(8),
  })
  .superRefine((r, ctx) => {
    const total = r.criteria.reduce((a, c) => a + c.weight, 0);
    if (total !== 100) ctx.addIssue({ code: 'custom', message: `Criterion weights must add up to 100 (they add up to ${total}).`, path: ['criteria'] });
    const dup = (xs: string[]) => xs.find((x, i) => xs.indexOf(x) !== i);
    const dc = dup(r.criteria.map((c) => c.id));
    if (dc) ctx.addIssue({ code: 'custom', message: `Two criteria share the id “${dc}”.`, path: ['criteria'] });
    const doc = dup(r.outcomes.map((o) => o.id));
    if (doc) ctx.addIssue({ code: 'custom', message: `Two learning outcomes share the id “${doc}”.`, path: ['outcomes'] });
    const known = new Set(r.outcomes.map((o) => o.id));
    for (const c of r.criteria) {
      for (const o of c.outcomes) if (!known.has(o)) ctx.addIssue({ code: 'custom', message: `“${c.title}” refers to an unknown learning outcome.`, path: ['criteria'] });
      if (r.outcomes.length && !c.outcomes.length) ctx.addIssue({ code: 'custom', message: `Map “${c.title}” to at least one learning outcome.`, path: ['criteria'] });
    }
    for (const o of r.outcomes) if (!r.criteria.some((c) => c.outcomes.includes(o.id))) ctx.addIssue({ code: 'custom', message: `No criterion assesses ${o.code}.`, path: ['outcomes'] });
    // Levels: ascending, contiguous, covering 0..100 exactly.
    const lv = [...r.levels].sort((a, b) => a.min - b.min);
    if (lv[0].min !== 0 || lv[lv.length - 1].max !== 100) ctx.addIssue({ code: 'custom', message: 'Levels must cover 0 to 100.', path: ['levels'] });
    for (let i = 0; i < lv.length; i++) {
      if (lv[i].max < lv[i].min) ctx.addIssue({ code: 'custom', message: `Level “${lv[i].label}” ends before it starts.`, path: ['levels'] });
      if (i > 0 && lv[i].min !== lv[i - 1].max + 1) ctx.addIssue({ code: 'custom', message: `Levels “${lv[i - 1].label}” and “${lv[i].label}” leave a gap or overlap.`, path: ['levels'] });
    }
  });

export const criterionScoresSchema = z.record(id, z.number().min(0).max(100).refine(oneDp, 'Use at most one decimal place.'));

/** Every criterion scored, nothing extra. Returns an error message or null. */
export function scoresProblem(rubric: Rubric, scores: CriterionScores): string | null {
  const missing = rubric.criteria.filter((c) => typeof scores[c.id] !== 'number' || !Number.isFinite(scores[c.id]));
  if (missing.length) return `Score every criterion (missing: ${missing.map((c) => c.title).join(', ')}).`;
  const extra = Object.keys(scores).filter((k) => !rubric.criteria.some((c) => c.id === k));
  if (extra.length) return 'Scores were given for criteria that are not in this rubric.';
  return null;
}

/** Weighted mark, one decimal place. Weights sum to 100, so this is a weighted mean. */
export function weightedMark(rubric: Rubric, scores: CriterionScores): number {
  const sum = rubric.criteria.reduce((a, c) => a + (scores[c.id] ?? 0) * c.weight, 0);
  return Math.round(sum / 10) / 10;
}

export function levelFor(rubric: Rubric, score: number): RubricLevel | null {
  const s = Math.floor(score);
  return rubric.levels.find((l) => s >= l.min && s <= l.max) ?? null;
}

/** Attainment per learning outcome: the weight-averaged score of the criteria that assess it. */
export function outcomeAttainment(rubric: Rubric, scores: CriterionScores): { outcome: RubricOutcome; score: number }[] {
  return rubric.outcomes.map((o) => {
    const cs = rubric.criteria.filter((c) => c.outcomes.includes(o.id));
    const w = cs.reduce((a, c) => a + c.weight, 0);
    return { outcome: o, score: w ? Math.round((cs.reduce((a, c) => a + (scores[c.id] ?? 0) * c.weight, 0) / w) * 10) / 10 : 0 };
  });
}

/**
 * A starting point for an integrated management capstone. The criteria follow
 * the directive's assessment components and point to the evidence Praxis
 * records; the learning outcomes and level bands are placeholders that the
 * module team replaces with its approved outcomes and marking scale.
 */
export function capstoneRubricTemplate(): Rubric {
  return {
    title: 'Integrated capstone rubric (template: replace the outcomes and bands with your module’s approved ones)',
    outcomes: [
      { id: 'lo1', code: 'LO1', text: 'Placeholder: apply strategic analysis to formulate and execute a competitive strategy.' },
      { id: 'lo2', code: 'LO2', text: 'Placeholder: interpret financial statements and use them to make and justify decisions.' },
      { id: 'lo3', code: 'LO3', text: 'Placeholder: make and evaluate decisions under uncertainty, testing assumptions against evidence.' },
      { id: 'lo4', code: 'LO4', text: 'Placeholder: weigh the interests of stakeholders and act responsibly.' },
    ],
    criteria: [
      { id: 'performance', title: 'Enterprise performance', description: 'Results achieved against the board’s mandate, judged in the light of the market conditions faced.', weight: 15, outcomes: ['lo1'], evidence: 'Suggested score; debrief luck analysis and counterfactuals.' },
      { id: 'strategy', title: 'Strategic reasoning and execution', description: 'A coherent posture, initiatives that fit it, and consistent execution.', weight: 20, outcomes: ['lo1'], evidence: 'Boardroom decisions; decision register.' },
      { id: 'finance', title: 'Financial literacy', description: 'Correct reading of the accounts; capital, cash and covenant managed deliberately.', weight: 20, outcomes: ['lo2'], evidence: 'Board examination objective questions; Finance office.' },
      { id: 'uncertainty', title: 'Response to uncertainty', description: 'Assumptions stated, tested and revised as evidence arrived.', weight: 20, outcomes: ['lo3'], evidence: 'Decision register predictions; intelligence commissioned; written assumption answer.' },
      { id: 'stakeholders', title: 'Ethical judgement and stakeholders', description: 'Trade-offs between employees, customers, suppliers and investors recognised and justified.', weight: 15, outcomes: ['lo4'], evidence: 'Written stakeholder answer; people and supplier outcomes.' },
      { id: 'reflection', title: 'Board defence and reflection', description: 'A candid, evidenced account of what drove results and what would be done differently.', weight: 10, outcomes: ['lo1', 'lo3'], evidence: 'Written board defence.' },
    ],
    levels: [
      { label: 'Below threshold', min: 0, max: 39 },
      { label: 'Threshold', min: 40, max: 49 },
      { label: 'Sound', min: 50, max: 59 },
      { label: 'Good', min: 60, max: 69 },
      { label: 'Excellent', min: 70, max: 100 },
    ],
  };
}
