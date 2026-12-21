/**
 * Participant views.
 *
 * The engine state is authoritative and contains information a participant
 * must not see while a simulation is running: hidden threat levels, true
 * progress, assumption validity, competitor internals, latent economic
 * processes, unannounced events and the credibility ledger. These projections
 * are the only shape of state that leaves the server for an active run.
 *
 * After a run ends, the debrief reveals the full picture deliberately.
 */
import type { CoreConfig, CoreState, PeriodRecord } from './core/types';
import type { PiConfig, PiPeriodRecord, PiState } from './pi/types';
import type { EventState } from './kernel/events';
import { DIFFICULTY_PROFILES } from './kernel/types';
import { availableActions, currentNetwork } from './pi/model';

const r1 = (v: number) => Math.round(v * 10) / 10;
const r2 = (v: number) => Math.round(v * 100) / 100;

function publicEvents(events: EventState, defs: { id: string; visibility: 'public' | 'hidden' }[]) {
  const hidden = new Set(defs.filter((d) => d.visibility === 'hidden').map((d) => d.id));
  return {
    log: events.log.filter((e) => e.visibility === 'public' && !hidden.has(e.eventId)),
    queued: [] as string[],
  };
}

// ---------------------------------------------------------------------------
// Public configuration (what a participant may know about the scenario)
// ---------------------------------------------------------------------------

/** CORE: market-model weights, competitor strategy parameters, true supplier reliability and events stay hidden. */
export function corePublicConfig(c: CoreConfig) {
  return {
    ...c,
    segments: c.segments.map((g) => ({ id: g.id, name: g.name, description: g.description, potential: g.potential, referencePrice: g.referencePrice, seasonality: g.seasonality })),
    competitors: c.competitors.map((k) => ({ id: k.id, name: k.name, description: k.description, products: k.products.map((p) => ({ id: p.id, name: p.name, price: p.price })) })),
    suppliers: c.suppliers.map(({ reliability: _r, ...rest }) => rest),
    economy: { demandIndex: c.economy.demandIndex, commodityIndex: c.economy.commodityIndex, wageInflation: c.economy.wageInflation },
    events: [],
  };
}
export type CorePublicConfig = ReturnType<typeof corePublicConfig>;

/** PI: threats, noise, assumption truth, reporting bias, future change requests and events stay hidden. */
export function piPublicConfig(c: PiConfig) {
  const { threats: _t, noiseSignals: _n, events: _e, reportingBias: _b, changeRequests: _c, goLive: _g, ...rest } = c;
  return {
    ...rest,
    assumptions: c.assumptions.map((a) => ({ id: a.id, statement: a.statement, owner: a.owner, criticality: a.criticality, test: a.test })),
    stakeholders: c.stakeholders.map((k) => ({
      id: k.id,
      name: k.name,
      role: k.role,
      organisation: k.organisation,
      description: k.description,
      power: k.power,
      interest: k.interest,
      concerns: k.concerns,
      behaviour: k.behaviour ? { kind: k.behaviour.kind } : undefined,
    })),
  };
}
export type PiPublicConfig = ReturnType<typeof piPublicConfig>;

// ---------------------------------------------------------------------------
// PRAXIS CORE
// ---------------------------------------------------------------------------

export function coreRecordView(config: CoreConfig, r: PeriodRecord): PeriodRecord {
  const hidden = new Set(config.events.filter((e) => e.visibility === 'hidden').map((e) => e.id));
  return { ...r, events: r.events.filter((id) => !hidden.has(id)), injected: [] };
}

export function coreParticipantView(config: CoreConfig, s: CoreState) {
  const { competitors, economy, events, history, ...rest } = s;
  return {
    ...rest,
    economy: {
      demandIndex: r2(economy.demandIndex),
      commodityIndex: r2(economy.commodityIndex),
      interestRate: economy.interestRate,
      wageIndex: r2(economy.wageIndex),
    },
    competitors: competitors.map((c) => ({
      id: c.id,
      name: c.name,
      postureNote: c.postureNote,
      products: c.products.map((p) => ({ id: p.id, name: p.name, price: p.price })),
    })),
    events: publicEvents(events, config.events),
    history: history.map((h) => coreRecordView(config, h)),
    view: 'participant' as const,
  };
}
export type CoreParticipantView = ReturnType<typeof coreParticipantView>;

// ---------------------------------------------------------------------------
// PRAXIS PI
// ---------------------------------------------------------------------------

export function piRecordView(config: PiConfig, r: PiPeriodRecord) {
  const hidden = new Set(config.events.filter((e) => e.visibility === 'hidden').map((e) => e.id));
  const { evmTrue: _t, trueStatus: _ts, forecast, activities, stakeholders, ...rest } = r;
  return {
    ...rest,
    events: r.events.filter((id) => !hidden.has(id)),
    injected: [] as string[],
    forecast: { reportedFinishWeek: forecast.reportedFinishWeek, baselineGoLiveWeek: forecast.baselineGoLiveWeek },
    activities: activities.map((a) => ({ id: a.id, status: a.status, reportedPct: a.reportedPct })),
    stakeholders: Object.fromEntries(
      Object.entries(stakeholders).map(([k, v]) => [k, { support: r1(v.support), trust: r1(v.trust), blocking: v.blocking }]),
    ),
    readiness: r2(r.readiness),
    adoption: r2(r.adoption),
  };
}
export type PiRecordView = ReturnType<typeof piRecordView>;

export function piParticipantView(config: PiConfig, s: PiState) {
  return {
    lab: s.lab,
    engineVersion: s.engineVersion,
    scenarioId: s.scenarioId,
    scenarioVersion: s.scenarioVersion,
    seed: s.seed,
    difficulty: s.difficulty,
    period: s.period,
    totalPeriods: s.totalPeriods,
    status: s.status,
    terminatedBy: s.terminatedBy,
    week: s.week,
    activities: Object.fromEntries(
      Object.values(s.activities).map((a) => [
        a.id,
        {
          id: a.id,
          status: a.status,
          reportedPct: a.reportedPct,
          startWeek: a.startWeek,
          finishWeek: a.finishWeek,
          waitingForSignOff: a.waitingForSignOff,
          otherCostIncurred: a.otherCostIncurred,
        },
      ]),
    ),
    pools: Object.fromEntries(Object.entries(s.pools).map(([k, p]) => [k, { fte: p.fte, pipeline: p.pipeline, onboarding: p.onboarding }])),
    threats: Object.fromEntries(
      Object.values(s.threats)
        .filter((t) => t.identified || t.materialised)
        .map((t) => [
          t.id,
          {
            id: t.id,
            identified: t.identified,
            identifiedPeriod: t.identifiedPeriod,
            identifiedBy: t.identifiedBy,
            materialised: t.materialised,
            materialisedPeriod: t.materialisedPeriod,
            mitigations: t.mitigations,
            estimate: t.estimate,
          },
        ]),
    ),
    /** Identified threats with the details a participant has now earned. */
    threatDetails: Object.fromEntries(
      config.threats
        .filter((t) => s.threats[t.id]?.identified || s.threats[t.id]?.materialised)
        .map((t) => [t.id, { id: t.id, name: t.name, category: t.category, description: t.description, mitigation: { name: t.mitigation.name, description: t.mitigation.description, cost: t.mitigation.cost } }]),
    ),
    assumptions: s.assumptions,
    /** Change requests that have been raised so far. */
    changeRequestDetails: Object.fromEntries(
      s.changeRequests
        .map((cr) => config.changeRequests.find((c) => c.id === cr.id))
        .filter((c): c is NonNullable<typeof c> => Boolean(c))
        .map((c) => [c.id, { id: c.id, title: c.title, description: c.description, raisedBy: c.raisedBy }]),
    ),
    stakeholders: Object.fromEntries(
      Object.values(s.stakeholders).map((k) => [k.id, { id: k.id, support: r1(k.support), trust: r1(k.trust), blocking: k.blocking }]),
    ),
    signals: s.signals.map((g) => ({ id: g.id, period: g.period, source: g.source, text: g.text, investigated: g.investigated, finding: g.finding })),
    changeRequests: s.changeRequests,
    scopeRemoved: s.scopeRemoved,
    approach: s.approach,
    supplierReplaced: s.supplierReplaced,
    readiness: r2(s.readiness),
    baseline: { version: s.baseline.version, bac: s.baseline.bac, pvByPeriod: s.baseline.pvByPeriod, goLiveWeek: s.baseline.goLiveWeek, finishWeek: s.baseline.finishWeek },
    rebaselines: s.rebaselines,
    actualCost: s.actualCost,
    contingencyRemaining: s.contingencyRemaining,
    contingencyReleased: s.contingencyReleased,
    budgetAuthorised: s.budgetAuthorised,
    goLive: s.goLive,
    adoption: r2(s.adoption),
    benefitsRealised: s.benefitsRealised,
    events: publicEvents(s.events, config.events),
    lastDecisions: s.lastDecisions,
    lastMetrics: {},
    /** Governance actions open this period (with reasons when closed). */
    actions: availableActions(config, s),
    attentionPoints: DIFFICULTY_PROFILES[s.difficulty].attentionPoints,
    /** Forward schedule on the reported basis: what the team's own numbers imply. */
    network: s.status === 'active' ? currentNetwork(config, s, 'reported').cpm : null,
    history: s.history.map((h) => piRecordView(config, h)),
    view: 'participant' as const,
  };
}
export type PiParticipantView = ReturnType<typeof piParticipantView>;
