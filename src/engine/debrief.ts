/**
 * Debrief computation shared by persisted runs (server) and demonstrations
 * (browser). Pure: given the scenario, the initial and completed states and
 * the decision register, it returns the assessment and the analyses that
 * explain it. The server caches the assessment; demonstrations recompute it.
 */
import type { MarketContext } from './core/model';
import type { Rubric } from './scenario';
import { qualityQuadrant, type RegisterEntry, type AssessmentResult, type Quadrant } from './assessment';
import type { CoreConfig, CoreState } from './core/types';
import type { PiConfig, PiOutcome, PiState } from './pi/types';
import { assessCore } from './core/assessment';
import { attributePeriod, luckAnalysis, replayCore, type Attribution, type LuckAnalysis } from './core/analysis';
import { assessPi, type PiAssessment } from './pi/assessment';
import { piOutcome } from './pi/model';
import { buildCapstoneDebrief, type CapstoneDebrief } from './capstone/debrief';
import type { CapstoneConfig, CapstoneState } from './capstone/types';
import { buildOperationsDebrief, type OperationsDebrief } from './operations/debrief';
import type { OperationsLabConfig, OperationsLabState } from './operations/lab';
import { assertNever } from './labs';

export type { CapstoneDebrief, OperationsDebrief };

export interface CoreDebrief {
  lab: 'core';
  assessment: AssessmentResult;
  /** Process and reasoning dimensions against outcome dimensions. */
  quality: { decisionQuality: number | null; outcomeQuality: number | null; quadrant: Quadrant };
  attribution: Attribution[];
  luck: LuckAnalysis;
}

export interface PiDebrief {
  lab: 'pi';
  assessment: PiAssessment;
  outcome: PiOutcome;
}

export type Debrief = CoreDebrief | PiDebrief | CapstoneDebrief | OperationsDebrief;

export function buildDebrief(
  lab: 'core' | 'pi' | 'capstone' | 'operations',
  config: unknown,
  rubric: Rubric,
  initial: unknown,
  state: unknown,
  register: RegisterEntry[],
  cachedAssessment?: unknown,
  opts: { luckReplicates?: number; evaluations?: number; marketFor?: (period: number) => MarketContext | undefined } = {},
): Debrief {
  switch (lab) {
    case 'capstone':
      return buildCapstoneDebrief(config as CapstoneConfig, rubric, initial as CapstoneState, state as CapstoneState, register, cachedAssessment, opts.marketFor);
    case 'operations':
      return buildOperationsDebrief(config as OperationsLabConfig, rubric, initial as OperationsLabState, state as OperationsLabState, register, {
        cachedAssessment: cachedAssessment as AssessmentResult | undefined,
      });
    case 'core': {
      const c = config as CoreConfig;
      const i = initial as CoreState;
      const s = state as CoreState;
      const assessment = (cachedAssessment as AssessmentResult | undefined) ?? assessCore(c, rubric, i, s, register);
      const attribution = s.history.map((rec, k) => attributePeriod(c, replayCore(c, i, s.history, k), rec));
      return { lab, assessment, quality: qualityQuadrant(assessment.dimensions), attribution, luck: luckAnalysis(c, i, s, opts.luckReplicates ?? 40) };
    }
    case 'pi': {
      const c = config as PiConfig;
      const i = initial as PiState;
      const s = state as PiState;
      const assessment = (cachedAssessment as PiAssessment | undefined) ?? assessPi(c, rubric, i, s, register, { evaluations: opts.evaluations ?? 12, luckReplicates: opts.luckReplicates ?? 30 });
      return { lab, assessment, outcome: piOutcome(c, s) };
    }
    default:
      return assertNever(lab, 'lab');
  }
}
