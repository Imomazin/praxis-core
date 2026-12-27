import { describe, expect, it } from 'vitest';
import { buildBoardExam, scoreExam, parseNumeric, type ExamAnswers } from '@/engine/exam/board-exam';
import { initCoreState, stepCore, defaultDecisions } from '@/engine/core/model';
import { CORE_SCENARIOS } from '@/engine/core/scenarios';
import { CAPSTONE_SCENARIOS } from '@/engine/capstone/scenarios';
import { initCapstoneState, stepCapstone, defaultCapstoneDecisions } from '@/engine/capstone/model';

function coreHistory(i: number, seed = 3) {
  const e = CORE_SCENARIOS[i];
  let s = initCoreState(e.config, { scenarioId: e.meta.id, scenarioVersion: 1, seed, difficulty: 'intermediate' });
  while (s.status === 'active') s = stepCore(e.config, s, defaultDecisions(e.config, s));
  return { ent: e.config, history: s.history };
}

function capstoneHistory() {
  const c = CAPSTONE_SCENARIOS[0].config;
  let s = initCapstoneState(c, { scenarioId: 'x', scenarioVersion: 1, seed: 8, difficulty: 'intermediate' });
  while (s.status === 'active') s = stepCapstone(c, s, defaultCapstoneDecisions(c, s));
  return { ent: c.enterprise, history: s.core.history };
}

const keyedAnswers = (paper: ReturnType<typeof buildBoardExam>): ExamAnswers =>
  Object.fromEntries(Object.entries(paper.keys).map(([id, k]): [string, string | number] => (k.kind === 'numeric' ? [id, k.answer] : k.kind === 'choice' ? [id, k.answer] : [id, 'A written answer.'])));

describe('board examination', () => {
  it('is deterministic for a participant and differs between participants on the same results', () => {
    const { ent, history } = capstoneHistory();
    const a1 = buildBoardExam(ent, history, 'run-1:user-a');
    const a2 = buildBoardExam(ent, history, 'run-1:user-a');
    expect(a2).toEqual(a1);
    const papers = ['b', 'c', 'd', 'e', 'f'].map((u) => JSON.stringify(buildBoardExam(ent, history, `run-1:user-${u}`).questions));
    expect(papers.some((p) => p !== JSON.stringify(a1.questions))).toBe(true);
  });

  it('has six objective and two written questions, every one keyed, and no key inside a question', () => {
    for (const [i] of CORE_SCENARIOS.entries()) {
      const { ent, history } = coreHistory(i);
      for (const u of ['a', 'b', 'c']) {
        const p = buildBoardExam(ent, history, `s${i}:${u}`);
        expect(p.questions.filter((q) => q.kind !== 'written')).toHaveLength(6);
        expect(p.questions.filter((q) => q.kind === 'written')).toHaveLength(2);
        expect(Object.keys(p.keys).sort()).toEqual(p.questions.map((q) => q.id).sort());
        const json = JSON.stringify(p.questions);
        expect(json).not.toMatch(/"answer"|"tolerance"|"explanation"|markerGuidance/);
        for (const q of p.questions) if (q.kind === 'choice') expect(q.options.map((o) => o.id)).toContain((p.keys[q.id] as { answer: string }).answer);
      }
    }
  });

  it('scores the keyed answers 100% and wrong answers lower; written answers are never auto-scored', () => {
    const { ent, history } = capstoneHistory();
    const p = buildBoardExam(ent, history, 'r:u');
    const right = scoreExam(p, keyedAnswers(p));
    expect(right.score).toBe(100);
    expect(right.objective).toBe(6);
    for (const q of p.questions.filter((x) => x.kind === 'written')) expect(right.perQuestion[q.id].correct).toBeNull();
    const wrong = { ...keyedAnswers(p) };
    const numeric = p.questions.find((q) => q.kind === 'numeric')!;
    wrong[numeric.id] = Number(wrong[numeric.id]) + 1e7;
    expect(scoreExam(p, wrong).score).toBeCloseTo((5 / 6) * 100, 1);
    expect(scoreExam(p, {}).score).toBe(0);
  });

  it('the key for each numeric question can be reproduced from the figures in its own exhibit', () => {
    const { ent, history } = coreHistory(0);
    for (const u of ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']) {
      const p = buildBoardExam(ent, history, `exhibit:${u}`);
      const gm = p.questions.find((q) => q.id === 'gross-margin');
      if (gm && gm.kind === 'numeric') {
        const [rev, cos] = gm.exhibit.rows.map(([, v]) => parseNumeric(v)!);
        const k = p.keys['gross-margin'];
        expect(k.kind === 'numeric' && Math.abs(((rev - cos) / rev) * 100 - k.answer)).toBeLessThan(0.05);
      }
      const fcf = p.questions.find((q) => q.id === 'free-cash-flow');
      if (fcf && fcf.kind === 'numeric') {
        const [ocf, capex] = fcf.exhibit.rows.map(([, v]) => parseNumeric(v)!);
        const k = p.keys['free-cash-flow'];
        expect(k.kind === 'numeric' && Math.abs(ocf - capex - k.answer)).toBeLessThanOrEqual(1);
      }
    }
  });

  it('never sets a price-effect question whose answer is trivially zero', () => {
    for (const [i] of CORE_SCENARIOS.entries()) {
      const { ent, history } = coreHistory(i);
      for (let u = 0; u < 30; u++) {
        const k = buildBoardExam(ent, history, `pe:${i}:${u}`).keys['price-effect'];
        if (k && k.kind === 'numeric') expect(Math.abs(k.answer)).toBeGreaterThan(0);
      }
    }
  });

  it('parses the ways people type numbers', () => {
    expect(parseNumeric('£1,234')).toBe(1234);
    expect(parseNumeric('−£5,000')).toBe(-5000);
    expect(parseNumeric('(250)')).toBe(-250);
    expect(parseNumeric('42.5%')).toBe(42.5);
    expect(parseNumeric('1.85×')).toBe(1.85);
    expect(parseNumeric('abc')).toBeNull();
    expect(parseNumeric('')).toBeNull();
  });
});
