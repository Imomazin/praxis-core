/**
 * PRAXIS CORE assessment.
 *
 * Every suggested score carries the evidence used to produce it. Outcome
 * dimensions are benchmarked against the *same scenario and the same random
 * conditions* with the opening plan held constant, so a team is not rewarded
 * for a lucky quarter nor penalised for an unlucky one that would have hit
 * any plan. Reasoning dimensions use the decision register. Scores are
 * suggestions for instructor review, never final grades.
 */
import { clamp, mean, sum } from '../kernel/math';
import { scoreReasoning, finaliseAssessment, type RegisterEntry, type DimensionScore, type AssessmentResult, list } from '../assessment';
import type { Rubric } from '../scenario';
import { stepCore, type MarketContext } from './model';
import type { CoreConfig, CoreState } from './types';

export type { RegisterEntry, DimensionScore, AssessmentResult };

function referenceRun(config: CoreConfig, initial: CoreState, completed: CoreState, marketFor?: (period: number) => MarketContext | undefined): CoreState {
  let r = structuredClone(initial);
  for (const h of completed.history) {
    if (r.status !== 'active') break;
    // In a shared market the benchmark meets the same rivals, as they actually played.
    const market = marketFor?.(h.period);
    r = stepCore(config, r, initial.lastDecisions, { injectEvents: h.injected, ...(market ? { market } : {}) });
  }
  return r;
}

const pct = (v: number) => `${(v * 100).toFixed(1)}%`;

export function assessCore(config: CoreConfig, rubric: Rubric, initial: CoreState, completed: CoreState, register: RegisterEntry[], marketFor?: (period: number) => MarketContext | undefined): AssessmentResult {
  const H = completed.history;
  const ref = referenceRun(config, initial, completed, marketFor);
  const R = ref.history;
  const cur = config.currencySymbol;
  const money = (v: number) => `${v < 0 ? '−' : ''}${cur}${Math.abs(Math.round(v)).toLocaleString('en-GB')}`;
  const scores: Record<string, { score: number | null; evidence: string[] }> = {};

  // Value creation
  {
    const ep = sum(H.map((h) => h.kpis.economicProfit));
    const epRef = sum(R.map((h) => h.kpis.economicProfit));
    const scale = Math.max(Math.abs(epRef), 0.04 * sum(R.map((h) => h.kpis.revenue)), 1);
    const score = clamp(55 + 45 * ((ep - epRef) / scale), 0, 100);
    scores.value = {
      score,
      evidence: [
        `Cumulative economic profit: ${money(ep)} over ${H.length} quarters.`,
        `Opening plan held constant under identical conditions: ${money(epRef)}.`,
        `Difference: ${money(ep - epRef)} (scale ${money(scale)}).`,
      ],
    };
  }
  // Financial resilience
  {
    const emergencies = H.filter((h) => h.statements.balance.emergencyLoan > 0).length;
    const revolverQ = H.filter((h) => h.statements.balance.revolver > 0).length;
    const last = H.at(-1)!;
    const lev = last.kpis.debtToEbitda;
    let score = 100 - emergencies * 30 - revolverQ * 6 - (lev > 3 ? 15 : 0) - (completed.status === 'insolvent' ? 40 : 0);
    if (last.kpis.cash < config.finance.minimumCash) score -= 10;
    scores.resilience = {
      score: clamp(score, 0, 100),
      evidence: [
        `Quarters needing emergency funding: ${emergencies}; quarters using the revolver: ${revolverQ}.`,
        `Closing cash ${money(last.kpis.cash)}; debt/EBITDA ${lev >= 99 ? 'not meaningful (EBITDA ≤ 0)' : lev.toFixed(2) + 'x'}.`,
        completed.status === 'insolvent' ? 'The company entered administration.' : 'The company remained solvent.',
      ],
    };
  }
  // Customer & market
  {
    const svc = mean(H.map((h) => h.kpis.serviceLevel));
    const sat = mean(H.map((h) => h.kpis.satisfaction));
    const shareDelta = H.at(-1)!.kpis.marketShare - (H[0]?.kpis.marketShare ?? 0);
    const refShareDelta = R.at(-1)!.kpis.marketShare - (R[0]?.kpis.marketShare ?? 0);
    const score = clamp(40 * svc + 40 * sat + 20 + 200 * (shareDelta - refShareDelta), 0, 100);
    scores.customer = {
      score,
      evidence: [
        `Average service level ${pct(svc)}; average satisfaction ${pct(sat)}.`,
        `Market share moved ${(shareDelta * 100).toFixed(1)} pts (opening plan: ${(refShareDelta * 100).toFixed(1)} pts).`,
      ],
    };
  }
  // Organisation
  {
    const eng = mean(H.map((h) => h.kpis.engagement));
    const to = mean(H.map((h) => h.kpis.turnoverRate));
    const refTo = mean(R.map((h) => h.kpis.turnoverRate));
    const score = clamp(100 * eng + 400 * (refTo - to) + 25, 0, 100);
    scores.organisation = {
      score,
      evidence: [`Average engagement ${pct(eng)}.`, `Average quarterly turnover ${pct(to)} (opening plan: ${pct(refTo)}).`],
    };
  }
  // Future capability
  {
    const qStart = mean(initial.products.filter((p) => !p.locked).map((p) => p.quality));
    const qEnd = mean(completed.products.filter((p) => p.active).map((p) => p.quality));
    const progress = H.at(-1)!.kpis.innovationProgress;
    const capability = H.at(-1)!.kpis.capability;
    const launched = completed.innovation.launched;
    const score = clamp(45 + 250 * (qEnd - qStart) + 20 * progress + 25 * capability + (launched ? 10 : 0), 0, 100);
    scores.future = {
      score,
      evidence: [
        `Average product quality ${pct(qStart)} → ${pct(qEnd)}.`,
        `Exploration progress ${pct(progress)}${launched ? '; new offering launched' : ''}.`,
        `R&D capability index ${pct(capability)}.`,
      ],
    };
  }
  // Reasoning
  scores.reasoning = scoreReasoning(register, H.map((h) => h.period));
  // Calibration
  {
    let checked = 0,
      correct = 0;
    const metricOf = (k: string, idx: number) => {
      const h = H[idx];
      const map: Record<string, number> = {
        netIncome: h.kpis.netIncome,
        cash: h.kpis.cash,
        revenue: h.kpis.revenue,
        marketShare: h.kpis.marketShare,
        satisfaction: h.kpis.satisfaction,
        fillRate: h.kpis.fillRate,
        engagement: h.kpis.engagement,
      };
      return map[k];
    };
    for (const e of register) {
      for (const p of list<{ metric: string; direction: string }>(e.predictions)) {
        const i = e.period - 1;
        if (i < 0 || i >= H.length) continue;
        const now = metricOf(p.metric, i);
        const before = i > 0 ? metricOf(p.metric, i - 1) : undefined;
        if (now === undefined || before === undefined) continue;
        const rel = Math.abs(before) > 1e-9 ? (now - before) / Math.abs(before) : now - before;
        const dir = rel > 0.02 ? 'up' : rel < -0.02 ? 'down' : 'flat';
        checked++;
        if (dir === p.direction) correct++;
      }
    }
    scores.calibration = {
      score: checked >= 3 ? (100 * correct) / checked : null,
      evidence:
        checked >= 3
          ? [`${correct} of ${checked} recorded directional predictions matched what happened (±2% counts as flat).`]
          : [`Only ${checked} checkable predictions recorded; at least 3 are needed to evidence calibration.`],
    };
  }

  return finaliseAssessment(rubric, scores, [
      'Suggested scores are generated by transparent rules and require instructor review before use in summative assessment.',
      'Outcome dimensions compare your results with the opening plan held constant under identical random conditions.',
      'Dimensions without sufficient evidence are excluded from the weighted total rather than scored as zero.',
    ]);
}
