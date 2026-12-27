/**
 * Capstone debrief: what was hidden, revealed after the campaign ends.
 *
 * The enterprise is assessed with the CORE assessment on the enterprise
 * state. Its reference run holds the opening plan with no initiatives under
 * identical random conditions, which is the "do nothing new" baseline for the
 * capstone too. The programme, intelligence and board sections are evidence
 * for discussion and instructor judgement; they are not scored.
 */
import type { Rubric } from '../scenario';
import { qualityQuadrant, type AssessmentResult, type Quadrant, type RegisterEntry } from '../assessment';
import { assessCore } from '../core/assessment';
import type { CapstoneConfig, CapstoneState, IntelKind, Reliability } from './types';
import type { MarketContext } from '../core/model';

export interface ProgrammeReveal {
  id: string;
  name: string;
  status: string;
  approvedPeriod: number;
  completedPeriod: number | null;
  plannedBudget: number;
  trueCost: number;
  spent: number;
  plannedQuarters: number;
  trueQuarters: number;
  /** Largest gap between reported and true progress during delivery (percentage points). */
  maxReportingGap: number;
  audited: boolean;
  benefitScale: number | null;
}

export interface IntelReveal {
  id: string;
  period: number;
  kind: IntelKind;
  reliability: Reliability;
  title: string;
  investigated: boolean;
  /** What investigating would have found (or did find). */
  truth: string | null;
}

export interface CapstoneDebrief {
  lab: 'capstone';
  assessment: AssessmentResult;
  quality: { decisionQuality: number | null; outcomeQuality: number | null; quadrant: Quadrant };
  programmes: ProgrammeReveal[];
  intelligence: { items: IntelReveal[]; investigated: number; rumours: number; rumoursInvestigated: number };
  board: CapstoneState['board'];
  summary: string[];
}

export function buildCapstoneDebrief(
  config: CapstoneConfig,
  rubric: Rubric,
  initial: CapstoneState,
  s: CapstoneState,
  register: RegisterEntry[],
  cachedAssessment?: unknown,
  marketFor?: (period: number) => MarketContext | undefined,
): CapstoneDebrief {
  const assessment = (cachedAssessment as AssessmentResult | undefined) ?? assessCore(config.enterprise, rubric, initial.core, s.core, register, marketFor);
  const cur = config.enterprise.currencySymbol;
  const money = (v: number) => `${v < 0 ? '−' : ''}${cur}${Math.abs(Math.round(v)).toLocaleString('en-GB')}`;

  const programmes: ProgrammeReveal[] = s.projects.map((p) => {
    const gaps = p.progressLog.map((x) => 100 * (x.reported - x.actual));
    return {
      id: p.id,
      name: p.name,
      status: p.status,
      approvedPeriod: p.approvedPeriod,
      completedPeriod: p.completedPeriod,
      plannedBudget: p.plannedBudget,
      trueCost: p.trueCost,
      spent: p.spent,
      plannedQuarters: p.plannedQuarters,
      trueQuarters: p.trueQuarters,
      maxReportingGap: gaps.length ? Math.max(0, ...gaps) : 0,
      audited: p.auditedPeriod !== null,
      benefitScale: p.status === 'completed' ? p.benefitScale : null,
    };
  });

  const investigatedIds = new Set(s.history.flatMap((h) => h.investigated));
  const items: IntelReveal[] = s.intel
    .filter((i) => i.cost > 0)
    .map((i) => ({
      id: i.id,
      period: i.period,
      kind: i.kind,
      reliability: i.reliability,
      title: i.title,
      investigated: investigatedIds.has(i.id),
      truth: i.revealed?.text ?? i.finding ?? (i.related?.projectId ? 'Project report: see the programme reveal for the true position.' : null),
    }));
  const rumours = items.filter((i) => i.kind === 'rumour');

  const summary: string[] = [];
  const over = programmes.filter((p) => p.trueCost > p.plannedBudget * 1.1);
  if (programmes.length === 0) summary.push('No initiatives were approved. The enterprise ran on its existing capabilities throughout.');
  else
    summary.push(
      `${programmes.length} initiative(s) approved; ${programmes.filter((p) => p.status === 'completed').length} completed, ${programmes.filter((p) => p.status === 'cancelled').length} cancelled. ${over.length} had a true cost more than 10% above the business case.`,
    );
  const unaudited = programmes.filter((p) => !p.audited && p.maxReportingGap >= 10);
  if (unaudited.length) summary.push(`Reports overstated progress by 10 points or more on ${unaudited.map((p) => p.name).join(', ')}, and no audit was commissioned.`);
  summary.push(`Board confidence ended ${Math.round(s.board.confidence * 100)} (started ${Math.round(config.board.openingConfidence * 100)}); ${s.board.recalibrations} posture change(s) after the lock period.`);
  summary.push(`Total programme spend ${money(programmes.reduce((a, p) => a + p.spent, 0))}. ${investigatedIds.size} intelligence item(s) investigated, ${rumours.length} rumour(s) received.`);

  return {
    lab: 'capstone',
    assessment,
    quality: qualityQuadrant(assessment.dimensions),
    programmes,
    intelligence: { items, investigated: investigatedIds.size, rumours: rumours.length, rumoursInvestigated: rumours.filter((r) => r.investigated).length },
    board: s.board,
    summary,
  };
}
