/**
 * Assessment types and register-based scoring shared by every laboratory.
 * Scores are suggestions with evidence for instructor review, never final grades.
 */
import { mean } from './kernel/math';
import type { DecisionRecordInput } from './kernel/types';

export interface RegisterEntry extends DecisionRecordInput {
  period: number;
}

export interface DimensionScore {
  id: string;
  label: string;
  weight: number;
  basis: string;
  /** null = insufficient evidence; excluded from the weighted total. */
  score: number | null;
  evidence: string[];
}

export interface AssessmentResult {
  rubricId: string;
  dimensions: DimensionScore[];
  weightedScore: number | null;
  coverage: number;
  generatedBy: 'engine-rules';
  caveats: string[];
}

/** Register content comes from user input; never assume its shape. */
export const txt = (v: unknown) => (typeof v === 'string' ? v.trim() : Array.isArray(v) ? v.join(' ').trim() : '');
export const list = <T,>(v: T[] | undefined | unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);

/**
 * Completeness of the decision register per period: rationale (30%),
 * at least one assumption (25%), expected consequences (20%), stated
 * confidence (10%), rejected alternatives or checkable predictions (15%).
 * Measures completeness of reasoning, not its correctness.
 */
export function scoreReasoning(register: RegisterEntry[], periods: number[]): { score: number | null; evidence: string[] } {
  const perPeriod = periods.map((p) => {
    const entries = register.filter((r) => r.period === p);
    if (!entries.length) return 0;
    const has = (f: (e: RegisterEntry) => boolean) => (entries.some(f) ? 1 : 0);
    return (
      0.3 * has((e) => txt(e.rationale).length >= 40) +
      0.25 * has((e) => list<string>(e.assumptions).filter((a) => txt(a).length > 5).length > 0) +
      0.2 * has((e) => txt(e.expectedConsequences).length >= 20) +
      0.1 * has((e) => typeof e.confidence === 'number') +
      0.15 * has((e) => list(e.rejectedAlternatives).length > 0 || list(e.predictions).length > 0)
    );
  });
  const documented = perPeriod.filter((v) => v > 0).length;
  return {
    score: periods.length ? 100 * mean(perPeriod) : null,
    evidence: [
      `Register entries documented for ${documented} of ${periods.length} periods.`,
      'Per period: rationale ≥ 40 characters (30%), at least one assumption (25%), expected consequences (20%), stated confidence (10%), alternatives or checkable predictions (15%).',
      'This measures completeness of reasoning, not its correctness; instructors should review the content.',
    ],
  };
}

export function finaliseAssessment(
  rubric: { id: string; dimensions: { id: string; label: string; weight: number; basis: string }[] },
  scores: Record<string, { score: number | null; evidence: string[] }>,
  caveats: string[],
): AssessmentResult {
  const dimensions: DimensionScore[] = rubric.dimensions.map((d) => ({
    id: d.id,
    label: d.label,
    weight: d.weight,
    basis: d.basis,
    score: scores[d.id] ? (scores[d.id].score === null ? null : Math.round(scores[d.id].score!)) : null,
    evidence: scores[d.id]?.evidence ?? ['This dimension is assessed by the instructor.'],
  }));
  const scored = dimensions.filter((d) => d.score !== null);
  const wsum = scored.reduce((a, d) => a + d.weight, 0);
  const total = dimensions.reduce((a, d) => a + d.weight, 0);
  return {
    rubricId: rubric.id,
    dimensions,
    weightedScore: wsum > 0 ? Math.round(scored.reduce((a, d) => a + d.weight * (d.score as number), 0) / wsum) : null,
    coverage: total > 0 ? wsum / total : 0,
    generatedBy: 'engine-rules',
    caveats,
  };
}

export type Quadrant = 'sound-and-successful' | 'sound-but-unlucky' | 'fortunate' | 'needs-development' | 'insufficient-evidence';

/**
 * Separate process quality from outcome quality using the rubric's own
 * dimension bases: process and reasoning dimensions against outcome
 * dimensions. Thresholds match the PI laboratory (60 for process, 55 for
 * outcome) so the quadrant means the same thing in every laboratory.
 */
export function qualityQuadrant(dimensions: DimensionScore[], processBases: string[] = ['process', 'reasoning']): { decisionQuality: number | null; outcomeQuality: number | null; quadrant: Quadrant } {
  const wavg = (ds: DimensionScore[]) => {
    const s = ds.filter((d) => d.score !== null);
    const w = s.reduce((a, d) => a + d.weight, 0);
    return w > 0 ? Math.round(s.reduce((a, d) => a + d.weight * (d.score as number), 0) / w) : null;
  };
  const dq = wavg(dimensions.filter((d) => processBases.includes(d.basis)));
  const oq = wavg(dimensions.filter((d) => d.basis === 'outcome'));
  const quadrant: Quadrant = dq === null || oq === null ? 'insufficient-evidence' : dq >= 60 ? (oq >= 55 ? 'sound-and-successful' : 'sound-but-unlucky') : oq >= 55 ? 'fortunate' : 'needs-development';
  return { decisionQuality: dq, outcomeQuality: oq, quadrant };
}
