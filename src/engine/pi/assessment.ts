/**
 * PRAXIS PI assessment: decision quality separated from outcome.
 *
 * Outcome dimensions (delivery, value) are benchmarked against the
 * follow-the-plan reference policy in the same random world. Process
 * dimensions use what was knowable at the time: when signals first
 * surfaced, what the true position was when a status was declared, and the
 * expected value of governance actions from the state in which they were taken.
 */
import { clamp, mean, sum } from '../kernel/math';
import { scoreReasoning, finaliseAssessment, type AssessmentResult, type RegisterEntry } from '../assessment';
import type { Rubric } from '../scenario';
import { piOutcome, initialBac } from './model';
import { evaluateGovernance, piLuck, runToEnd, type DecisionEvaluation, type PiLuck } from './analysis';
import type { PiConfig, PiOutcome, PiState, Rag } from './types';

const SEV: Record<Rag, number> = { green: 0, amber: 1, red: 2 };

export interface PiAssessment extends AssessmentResult {
  outcome: PiOutcome;
  reference: PiOutcome;
  decisionQuality: number | null;
  outcomeQuality: number | null;
  quadrant: 'sound-and-successful' | 'sound-but-unlucky' | 'fortunate' | 'needs-development' | 'insufficient-evidence';
  governance: DecisionEvaluation[];
  luck?: PiLuck;
}

export function assessPi(
  config: PiConfig,
  rubric: Rubric,
  initial: PiState,
  completed: PiState,
  register: RegisterEntry[],
  opts: { evaluations?: number; luckReplicates?: number } = {},
): PiAssessment {
  const H = completed.history;
  const cur = config.currencySymbol;
  const money = (v: number) => `${v < 0 ? '−' : ''}${cur}${Math.abs(Math.round(v)).toLocaleString('en-GB')}`;
  const outcome = piOutcome(config, completed);
  const reference = piOutcome(config, runToEnd(config, structuredClone(initial)));
  const bac = initialBac(config);
  const scores: Record<string, { score: number | null; evidence: string[] }> = {};

  // Delivery outcome
  if (outcome.terminated) {
    scores.delivery = { score: null, evidence: ['The programme was terminated, so delivery against the baseline does not apply. See value and governance.'] };
  } else {
    const delay = Math.max(0, outcome.goLiveDelayWeeks ?? 20);
    const sched = clamp(100 - 5 * delay, 10, 100);
    const overrun = Math.max(0, (outcome.totalCost - (bac + config.contingency)) / bac);
    const costScore = clamp(100 - 250 * overrun, 10, 100);
    scores.delivery = {
      score: 0.5 * sched + 0.5 * costScore,
      evidence: [
        `Go-live ${completed.goLive.period ? `in period ${completed.goLive.period}` : `forecast for period ${outcome.goLivePeriod}`}: ${delay.toFixed(0)} weeks after the approved date (reference plan-follower: ${Math.max(0, reference.goLiveDelayWeeks ?? 0).toFixed(0)} weeks).`,
        `Whole-life cost ${money(outcome.totalCost)} against budget ${money(bac)} plus ${money(config.contingency)} contingency (reference: ${money(reference.totalCost)}).`,
      ],
    };
  }

  // Value outcome, relative to the reference in the same world
  {
    const scale = Math.max(Math.abs(reference.netValue), 0.15 * bac);
    const score = clamp(50 + 50 * ((outcome.netValue - reference.netValue) / scale), 0, 100);
    scores.value = {
      score,
      evidence: [
        `Net value ${money(outcome.netValue)}: benefits realised ${money(outcome.benefitsRealised)} + projected benefits ${money(outcome.benefitsProjectedNpv)} − whole-life cost ${money(outcome.totalCost)}.`,
        `The follow-the-plan reference achieved ${money(reference.netValue)} in the same random world.`,
        outcome.incident ? 'A go-live incident reduced adoption and added cost.' : 'No serious go-live incident.',
      ],
    };
  }

  // Project intelligence
  {
    const per: number[] = [];
    const ev: string[] = [];
    for (const th of config.threats) {
      const ts = completed.threats[th.id];
      const hadSignal = ts.firstSignalPeriod !== undefined;
      const rootTestable = !!th.rootAssumption;
      if (!hadSignal && !rootTestable && !ts.materialised) continue;
      let v: number;
      if (ts.identified && ts.identifiedBy !== 'materialised' && (!ts.materialised || (ts.identifiedPeriod ?? 99) < (ts.materialisedPeriod ?? 99))) {
        const firstChance = Math.min(ts.firstSignalPeriod ?? 99, rootTestable ? 1 : 99);
        const lag = Math.max(0, (ts.identifiedPeriod ?? firstChance) - firstChance);
        v = Math.max(0.4, 1 - 0.1 * lag);
        ev.push(`${th.name}: identified in P${ts.identifiedPeriod} (${ts.identifiedBy}); first opportunity P${firstChance === 99 ? '—' : firstChance}.`);
      } else if (ts.materialised) {
        v = 0.1;
        ev.push(`${th.name}: only recognised when it materialised in P${ts.materialisedPeriod}${hadSignal ? ` (first signal P${ts.firstSignalPeriod})` : ''}.`);
      } else {
        v = ts.level < 0.4 ? 0.7 : 0.3;
        ev.push(`${th.name}: not identified${ts.level < 0.4 ? ', but it stayed minor' : ' although it was significant'}.`);
      }
      per.push(v);
    }
    const high = config.assumptions.filter((a) => a.criticality === 'high');
    const testedEarly = high.filter((a) => completed.assumptions[a.id].tested && (completed.assumptions[a.id].testedPeriod ?? 99) <= 3).length;
    const investigated = completed.signals.filter((x) => x.investigated);
    const useful = investigated.filter((x) => x.threatId).length;
    const score = 100 * (0.7 * (per.length ? mean(per) : 0.5) + 0.3 * (high.length ? testedEarly / high.length : 0));
    scores.intelligence = {
      score,
      evidence: [
        ...ev,
        `${testedEarly} of ${high.length} high-criticality assumptions tested by period 3.`,
        `${investigated.length} signals investigated, ${useful} of which related to a real threat.`,
      ],
    };
  }

  // Governance judgement (in expectation, from the state at the time)
  const governance = evaluateGovernance(config, initial, completed, opts.evaluations ?? 12);
  {
    const ev: string[] = [];
    const vals: number[] = [];
    for (const g of governance) {
      const scale = 0.08 * bac;
      const v = clamp(50 + 50 * (-g.regret / scale) + 25 * clamp(g.advantageOverContinue / scale, -1, 1), 0, 100);
      vals.push(v);
      const parts = g.compared.map((c) => `${c.action}: ${money(c.expectedNetValue)}`).join('; ');
      ev.push(`P${g.period} ${g.kind === 'inaction' ? '(continued while truly red)' : `(${g.chosen})`} — expected net value ${parts}.`);
    }
    if (completed.rebaselines > 1) {
      vals.push(Math.max(0, 60 - 15 * (completed.rebaselines - 1)));
      ev.push(`The baseline was reset ${completed.rebaselines} times; repeated re-baselining hides performance trends.`);
    }
    scores.governance = vals.length
      ? { score: mean(vals), evidence: [...ev, 'Each choice is valued in expectation across many possible futures from the true state at the time, so a sound choice is not penalised for bad luck.'] }
      : { score: null, evidence: ['No governance decisions to evaluate: you continued throughout and the programme was never truly red.'] };
  }

  // Stakeholder stewardship
  {
    const weights = config.stakeholders.map((k) => k.power);
    const meanSupport = mean(H.map((h) => sum(config.stakeholders.map((k, i) => weights[i] * h.stakeholders[k.id].support)) / sum(weights)));
    let blocks = 0;
    for (let i = 0; i < H.length; i++) for (const k of config.stakeholders) if (H[i].stakeholders[k.id].blocking && !(i > 0 && H[i - 1].stakeholders[k.id].blocking)) blocks++;
    const sponsorStopped = completed.terminatedBy === 'sponsor';
    const score = clamp(50 + 60 * meanSupport - 12 * blocks - (sponsorStopped ? 30 : 0), 0, 100);
    scores.stakeholders = {
      score,
      evidence: [
        `Power-weighted average support across the programme: ${meanSupport.toFixed(2)} (scale −1 to +1).`,
        `${blocks} occasion(s) on which a stakeholder began to block.`,
        ...(sponsorStopped ? ['The sponsor stopped the programme.'] : []),
        ...config.stakeholders.map((k) => `${k.name}: support ${completed.stakeholders[k.id].support.toFixed(2)}, trust ${completed.stakeholders[k.id].trust.toFixed(2)} at the end.`),
      ],
    };
  }

  // Reporting integrity: declared status vs the true position when declared
  {
    const per: number[] = [];
    let understated = 0;
    for (let i = 1; i < H.length; i++) {
      const truth = H[i - 1].trueStatus;
      const declared = H[i].decisions.report.status;
      const gap = SEV[truth] - SEV[declared];
      if (gap > 0) understated++;
      per.push(gap <= 0 ? 1 : gap === 1 ? 0.4 : 0);
    }
    scores.integrity = per.length
      ? {
          score: 100 * mean(per),
          evidence: [
            `Your declared status was more optimistic than the true position in ${understated} of ${per.length} periods.`,
            'The true position combines true progress, true cost performance and blocking issues; it is only fully visible in the debrief.',
          ],
        }
      : { score: null, evidence: ['Too few periods to assess.'] };
  }

  scores.reasoning = scoreReasoning(register, H.map((h) => h.period));

  // Forecast calibration
  {
    const actual = completed.goLive.period ?? outcome.goLivePeriod;
    const errs = H.filter((h) => !completed.goLive.period || h.period <= completed.goLive.period - 1).map((h) =>
      actual === null ? null : Math.abs(h.decisions.report.forecastGoLivePeriod - actual),
    ).filter((v): v is number => v !== null);
    scores.calibration =
      errs.length >= 3
        ? {
            score: clamp(100 - 20 * mean(errs), 0, 100),
            evidence: [`Average error of your declared go-live forecast: ${mean(errs).toFixed(1)} periods across ${errs.length} declarations.`],
          }
        : { score: null, evidence: ['Fewer than three forecasts before go-live; calibration not assessed.'] };
  }

  const base = finaliseAssessment(rubric, scores, [
    'Suggested scores are generated by transparent rules and require instructor review before use in summative assessment.',
    'Outcomes are compared with a follow-the-plan reference in the same random world; process dimensions use what was knowable at the time.',
    'Governance choices are valued in expectation from the true state at the time. The intelligence dimension separately measures how much of that state you had uncovered.',
    'Dimensions without sufficient evidence are excluded from the weighted total rather than scored as zero.',
  ]);
  const byId = Object.fromEntries(base.dimensions.map((d) => [d.id, d]));
  const proc = ['intelligence', 'governance', 'stakeholders', 'integrity'].map((id) => byId[id]).filter((d) => d && d.score !== null);
  const out = ['delivery', 'value'].map((id) => byId[id]).filter((d) => d && d.score !== null);
  const wavg = (ds: typeof proc) => (ds.length ? sum(ds.map((d) => d.weight * (d.score as number))) / sum(ds.map((d) => d.weight)) : null);
  const dq = wavg(proc);
  const oq = wavg(out);
  const quadrant: PiAssessment['quadrant'] =
    dq === null || oq === null ? 'insufficient-evidence' : dq >= 60 ? (oq >= 55 ? 'sound-and-successful' : 'sound-but-unlucky') : oq >= 55 ? 'fortunate' : 'needs-development';
  const luck = opts.luckReplicates ? piLuck(config, initial, completed, opts.luckReplicates) : undefined;
  return { ...base, outcome, reference, decisionQuality: dq === null ? null : Math.round(dq), outcomeQuality: oq === null ? null : Math.round(oq), quadrant, governance, luck };
}
