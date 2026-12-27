/**
 * What participants may see of a capstone run and its configuration.
 *
 * Removed: true project cost, duration, progress and reporting bias; the
 * content of uninvestigated findings; benefits queued for next quarter; the
 * scenario's uncertainty parameters, raw benefit numbers, strategic-fit
 * weights and rumour findings; and everything CORE itself hides
 * (competitor internals, hidden events, latent economy).
 */
import { coreParticipantView, corePublicConfig } from '../views';
import type { CapstoneConfig, CapstoneState, InitiativeConfig, Posture } from './types';

const fitLabel = (v: number) => (v >= 0.5 ? 'strong fit' : v >= 0.15 ? 'fits' : v > -0.15 ? 'neutral' : 'conflicts');

export function capstonePublicConfig(c: CapstoneConfig) {
  return {
    enterprise: corePublicConfig(c.enterprise),
    enterpriseScenarioId: c.enterpriseScenarioId,
    appointment: c.appointment,
    postures: c.postures,
    initiatives: c.initiatives.map((i: InitiativeConfig) => ({
      id: i.id,
      name: i.name,
      function: i.function,
      summary: i.summary,
      benefitStatement: i.benefitStatement,
      budget: i.budget,
      plannedQuarters: i.plannedQuarters,
      capexShare: i.capexShare,
      requires: i.requires ?? [],
      availableFrom: i.availableFrom ?? 1,
      disruptsOutput: !!i.implementationDrag,
      timeCritical: i.benefitWindow ? { byPeriod: i.benefitWindow.byPeriod, reason: i.benefitWindow.reason } : null,
      fit: Object.fromEntries(Object.entries(i.strategicFit).map(([k, v]) => [k, fitLabel(v)])) as Record<Posture, string>,
    })),
    board: c.board,
    campaign: c.campaign,
  };
}
export type CapstonePublicConfig = ReturnType<typeof capstonePublicConfig>;

/** The seed lets a deterministic engine be re-run to recover hidden truths, so participants never receive it. */
function withoutSeed<T extends { seed: number }>(v: T): Omit<T, 'seed'> {
  const { seed: _s, ...rest } = v;
  return rest;
}

export function capstoneParticipantView(config: CapstoneConfig, s: CapstoneState) {
  return {
    lab: s.lab,
    engineVersion: s.engineVersion,
    scenarioId: s.scenarioId,
    scenarioVersion: s.scenarioVersion,
    difficulty: s.difficulty,
    period: s.period,
    totalPeriods: s.totalPeriods,
    status: s.status,
    core: withoutSeed(coreParticipantView(config.enterprise, s.core)),
    board: s.board,
    projects: s.projects.map((p) => ({
      id: p.id,
      initiativeId: p.initiativeId,
      name: p.name,
      status: p.status,
      pace: p.pace,
      approvedPeriod: p.approvedPeriod,
      completedPeriod: p.completedPeriod,
      plannedBudget: p.plannedBudget,
      plannedQuarters: p.plannedQuarters,
      spent: p.spent,
      capexSpent: p.capexSpent,
      assetsUnderConstruction: p.assetsUnderConstruction,
      reportedProgress: p.reportedProgress,
      audit: p.audit,
      benefitScale: p.status === 'completed' ? p.benefitScale : null,
      reportedLog: p.progressLog.map((x) => ({ period: x.period, reported: x.reported })),
    })),
    intel: s.intel.map(({ finding: _f, ...rest }) => rest),
    history: s.history,
    view: 'participant' as const,
  };
}
export type CapstoneParticipantView = ReturnType<typeof capstoneParticipantView>;
