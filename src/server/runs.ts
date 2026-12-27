/**
 * Simulation runs (sim_sessions): creation, participant views, shared drafts,
 * idempotent period submission with optimistic concurrency, previews,
 * debriefs, counterfactual branches and replay verification.
 *
 * Every function takes the acting user and checks access itself; a run that
 * exists but is not visible to the actor is reported as not found, so ids
 * cannot be probed across institutions.
 */
import { operationsMetrics } from '@/engine/operations/model';
import { previewOperationsLab, operationsCounterfactual, type OperationsLabConfig, type OperationsLabState } from '@/engine/operations/lab';
import 'server-only';
import crypto from 'node:crypto';
import type pg from 'pg';
import { one, q, tx } from './db';
import { badRequest, conflict, forbidden, notFound } from './errors';
import { hashValue } from './hash';
import { audit } from './audit';
import { hasOrgRole, type Actor } from './auth';
import { ensureLibraryVersion, getScenarioVersion, type ScenarioVersionRow } from './scenarios';
import {
  initState,
  stepState,
  participantView,
  publicConfig,
  defaultsFor,
  instructorEvents,
  LAB_ENGINE_VERSION,
  type AnyState,
  type LabKey,
} from '@/engine/registry';
import { DIFFICULTY_PROFILES, type Difficulty } from '@/engine/kernel/types';
import type { RegisterEntry } from '@/engine/assessment';
import type { CoreConfig, CoreDecisions, CoreState } from '@/engine/core/types';
import type { PiConfig, PiState } from '@/engine/pi/types';
import { previewDecisions, runCounterfactual } from '@/engine/core/analysis';
import { buildDebrief } from '@/engine/debrief';
import { piScheduleRisk, runPiCounterfactual, progressGap } from '@/engine/pi/analysis';
import { cloneState } from '@/engine/kernel/math';
import type { CapstoneConfig, CapstoneState } from '@/engine/capstone/types';
import { assertNever } from '@/engine/registry';
import { confidenceBand, stepCapstone } from '@/engine/capstone/model';
import { previewCapstone, capstoneCounterfactual, type CapstoneBranchInput } from '@/engine/capstone/analysis';
import { releasedMark } from './marking';
import { draftSections, recordContribution } from './contributions';
import { rightsOf, draftUnderRights, commitUnderRights } from './rights';
import { joinMarket, marketContexts, marketStatus, previewMarket, submitToMarket } from './markets';

export interface RunRow {
  id: string;
  organisation_id: string;
  lab: LabKey;
  scenario_version_id: string;
  assignment_id: string | null;
  cohort_id: string | null;
  team_id: string | null;
  owner_user_id: string;
  title: string;
  seed: string;
  difficulty: Difficulty;
  engine_version: string;
  status: string;
  current_period: number;
  total_periods: number;
  state: AnyState;
  state_hash: string;
  draft: unknown;
  draft_register: unknown;
  draft_updated_by: string | null;
  draft_updated_at: string | null;
  row_version: number;
  is_practice: boolean;
  created_at: string;
  updated_at: string;
  completed_at: string | null;
  market_id: string | null;
  market_label: string | null;
}

export type Access = 'owner' | 'team' | 'facilitator';

const RUN_COLUMNS = `id, organisation_id, lab, scenario_version_id, assignment_id, cohort_id, team_id, owner_user_id, title, seed, difficulty,
  engine_version, status, current_period, total_periods, state, state_hash, draft, draft_register, draft_updated_by, draft_updated_at,
  row_version, is_practice, created_at, updated_at, completed_at, market_id, market_label`;

// ---------------------------------------------------------------------------
// Access
// ---------------------------------------------------------------------------

async function accessFor(actor: Actor, run: Pick<RunRow, 'owner_user_id' | 'team_id' | 'organisation_id'>, db?: pg.PoolClient): Promise<Access | null> {
  if (!run.team_id && run.owner_user_id === actor.userId) return 'owner';
  if (run.team_id) {
    const m = await one("select 1 from cohort_members where team_id = $1 and user_id = $2 and role = 'participant'", [run.team_id, actor.userId], db);
    if (m) return 'team';
  }
  if (hasOrgRole(actor, run.organisation_id, ['facilitator', 'admin'])) {
    // Facilitators of a personal workspace are the owner themselves only.
    const org = await one<{ is_personal: boolean }>('select is_personal from organisations where id = $1', [run.organisation_id], db);
    if (org && !org.is_personal) return 'facilitator';
  }
  return null;
}

export async function loadRun(actor: Actor, runId: string, opts: { lock?: boolean; db?: pg.PoolClient } = {}): Promise<{ run: RunRow; access: Access }> {
  if (!/^[0-9a-f-]{36}$/i.test(runId)) throw notFound('Simulation run not found.');
  const run = await one<RunRow>(`select ${RUN_COLUMNS} from sim_sessions where id = $1 ${opts.lock ? 'for update' : ''}`, [runId], opts.db);
  if (!run) throw notFound('Simulation run not found.');
  const access = await accessFor(actor, run, opts.db);
  if (!access) throw notFound('Simulation run not found.');
  return { run, access };
}

export const isParticipant = (a: Access) => a === 'owner' || a === 'team';

// ---------------------------------------------------------------------------
// Creation
// ---------------------------------------------------------------------------

export interface CreateRunInput {
  scenarioKey?: string;
  difficulty?: Difficulty;
  seed?: number;
  assignmentId?: string;
}

export async function createRun(actor: Actor, input: CreateRunInput, meta: { ip?: string } = {}) {
  return tx(async (c) => {
    let version: ScenarioVersionRow;
    let organisationId: string;
    let difficulty: Difficulty;
    let seed: number;
    let assignmentId: string | null = null;
    let cohortId: string | null = null;
    let teamId: string | null = null;
    let isPractice = true;
    let title: string;
    let market: { id: string; label: string } | null = null;

    if (input.assignmentId) {
      const a = await one<{ id: string; organisation_id: string; cohort_id: string; scenario_version_id: string; difficulty: Difficulty; mode: string; seed: string; title: string; status: string; opens_at: string | null; closes_at: string | null; marks_released_at: string | null }>(
        'select id, organisation_id, cohort_id, scenario_version_id, difficulty, mode, seed, title, status, opens_at, closes_at, marks_released_at from assignments where id = $1 for update',
        [input.assignmentId],
        c,
      );
      if (!a) throw notFound('Assignment not found.');
      const member = await one<{ role: string; team_id: string | null }>('select role, team_id from cohort_members where cohort_id = $1 and user_id = $2 for update', [a.cohort_id, actor.userId], c);
      if (!member || member.role !== 'participant') throw notFound('Assignment not found.');
      if ((a.mode === 'team' || a.mode === 'market') && !member.team_id) throw conflict('Your facilitator has not placed you in a team yet.');
      teamId = a.mode === 'team' || a.mode === 'market' ? member.team_id : null;
      // One run per participant (or per team) per assignment: return the existing one.
      const existing = await one<{ id: string }>(
        teamId ? 'select id from sim_sessions where assignment_id = $1 and team_id = $2' : 'select id from sim_sessions where assignment_id = $1 and owner_user_id = $2 and team_id is null',
        [a.id, teamId ?? actor.userId],
        c,
      );
      if (existing) return { id: existing.id, existing: true };
      if (a.marks_released_at) throw conflict('Marks have been released for this assignment; new runs cannot start.');
      if (a.status !== 'active') throw conflict('This assignment is closed.');
      if (a.opens_at && new Date(a.opens_at) > new Date()) throw conflict('This assignment has not opened yet.');
      if (a.closes_at && new Date(a.closes_at) < new Date()) throw conflict('This assignment has closed.');
      version = await getScenarioVersion(a.scenario_version_id, c);
      organisationId = a.organisation_id;
      difficulty = a.difficulty;
      seed = Number(a.seed);
      if (a.mode === 'market') {
        // Each team is one firm in the shared market, with its own private seed.
        const joined = await joinMarket(c, a.id, teamId!);
        market = { id: joined.marketId, label: joined.label };
        seed = joined.seed;
      }
      assignmentId = a.id;
      cohortId = a.cohort_id;
      isPractice = false;
      title = a.title;
    } else {
      if (!input.scenarioKey) throw badRequest('Choose a scenario.');
      if (!actor.personalOrgId) throw forbidden('Your account has no personal workspace.');
      version = await ensureLibraryVersion(input.scenarioKey, c);
      organisationId = actor.personalOrgId;
      difficulty = input.difficulty ?? version.meta.defaultDifficulty;
      seed = input.seed ?? crypto.randomInt(1, 2_147_483_646);
      title = version.meta.title;
    }

    const state = initState(version.lab, version.config, { scenarioId: version.scenario_key, scenarioVersion: version.version, seed, difficulty });
    const row = await one<{ id: string }>(
      `insert into sim_sessions (organisation_id, lab, scenario_version_id, assignment_id, cohort_id, team_id, owner_user_id, title, seed, difficulty,
         engine_version, status, current_period, total_periods, state, state_hash, is_practice, market_id, market_label)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'active',0,$12,$13,$14,$15,$16,$17) returning id`,
      [organisationId, version.lab, version.id, assignmentId, cohortId, teamId, actor.userId, title, seed, difficulty, LAB_ENGINE_VERSION[version.lab], state.totalPeriods, JSON.stringify(state), hashValue(state), isPractice, market?.id ?? null, market?.label ?? null],
      c,
    );
    await audit({ organisationId, actorUserId: actor.userId, action: 'run.create', entityType: 'sim_session', entityId: row!.id, detail: { scenario: version.scenario_key, version: version.version, difficulty, practice: isPractice }, ip: meta.ip }, c);
    return { id: row!.id, existing: false };
  });
}

// ---------------------------------------------------------------------------
// Listing and views
// ---------------------------------------------------------------------------

function coreHeadline(s: CoreState) {
  const last = s.history.at(-1);
  return {
    cash: s.balances.cash,
    netIncome: last?.kpis.netIncome ?? null,
    revenue: last?.kpis.revenue ?? null,
    marketShare: last?.kpis.marketShare ?? null,
    cumulativeEconomicProfit: s.history.reduce((a, h) => a + h.kpis.economicProfit, 0),
  };
}

function headline(lab: LabKey, state: AnyState) {
  switch (lab) {
    case 'core':
      return coreHeadline(state as CoreState);
    case 'capstone': {
      const s = state as CapstoneState;
      return {
        ...coreHeadline(s.core),
        boardConfidence: s.board.confidence,
        posture: s.board.posture,
        activeProjects: s.projects.filter((p) => p.status === 'active' || p.status === 'paused').length,
      };
    }
    case 'pi': {
      const s = state as PiState;
      const last = s.history.at(-1);
      return {
        reportedStatus: last?.decisions.report.status ?? null,
        cpi: last?.evmReported.cpi ?? null,
        spi: last?.evmReported.spi ?? null,
        actualCost: s.actualCost,
        goLivePeriod: s.goLive.period ?? null,
      };
    }
    case 'operations': {
      const s = state as OperationsLabState;
      if (!s.history.length) return {};
      const m = operationsMetrics(s.ops);
      return { service: m.service, totalCost: m.totalCost, carbon: m.carbon, backlog: m.backlog };
    }
    default:
      return assertNever(lab, 'lab');
  }
}

export async function listRuns(actor: Actor) {
  const rows = await q<Omit<RunRow, 'state'> & { state: AnyState; scenario_key: string }>(
    `select s.id, s.lab, s.title, s.difficulty, s.status, s.current_period, s.total_periods, s.is_practice, s.assignment_id, s.team_id,
            s.updated_at, s.created_at, s.state, v.scenario_key
       from sim_sessions s join scenario_versions v on v.id = s.scenario_version_id
      where (s.team_id is null and s.owner_user_id = $1)
         or s.team_id in (select team_id from cohort_members where user_id = $1 and team_id is not null and role = 'participant')
      order by s.updated_at desc limit 100`,
    [actor.userId],
  );
  return rows.map(({ state, ...r }) => ({ ...r, headline: headline(r.lab, state) }));
}

export async function getRun(actor: Actor, runId: string) {
  const { run, access } = await loadRun(actor, runId);
  const version = await getScenarioVersion(run.scenario_version_id);
  const finished = run.status !== 'active';
  const view = participantView(run.lab, version.config, run.state);
  const facilitator = access === 'facilitator';
  // Facilitator notes reveal hidden conditions. In the capstone the seed is withheld too: with it, the
  // deterministic engine could be re-run to recover hidden project truths.
  const { instructorNotes: _notes, ...participantMeta } = version.meta;
  const runSummary = summary(run);
  const base = {
    run: !facilitator && !finished && run.lab === 'capstone' ? { ...runSummary, seed: null } : runSummary,
    access,
    meta: facilitator ? version.meta : { ...participantMeta, instructorNotes: [] as string[] },
    config: access === 'facilitator' ? version.config : publicConfig(run.lab, version.config),
    view,
    draft: run.draft ?? defaultsFor(run.lab, version.config, run.state),
    draftRegister: run.draft_register ?? [],
    draftUpdatedAt: run.draft_updated_at,
    instructorEvents: access === 'facilitator' ? instructorEvents(run.lab, version.config) : [],
    injections: access === 'facilitator' ? await q('select event_id, queued_for, created_at from sim_injections where session_id = $1 order by created_at', [run.id]) : [],
    finished,
    market: run.market_id ? await marketStatus(run.market_id, access === 'facilitator' ? null : run.id) : null,
    rights: await rightsOf(facilitator ? null : actor, run),
  };
  if (access === 'facilitator') return { ...base, instructor: instructorLens(run.lab, version.config, run.state) };
  return base;
}

function summary(run: RunRow) {
  return {
    id: run.id,
    lab: run.lab,
    title: run.title,
    difficulty: run.difficulty,
    status: run.status,
    currentPeriod: run.current_period,
    totalPeriods: run.total_periods,
    seed: Number(run.seed),
    engineVersion: run.engine_version,
    isPractice: run.is_practice,
    assignmentId: run.assignment_id,
    teamId: run.team_id,
    rowVersion: run.row_version,
    createdAt: run.created_at,
    updatedAt: run.updated_at,
  };
}

/** What a facilitator can see that participants cannot (for monitoring and coaching). */
function instructorLens(lab: LabKey, config: unknown, state: AnyState) {
  switch (lab) {
    case 'pi': {
      const s = state as PiState;
      const last = s.history.at(-1);
      return {
        trueStatus: last?.trueStatus ?? null,
        trueFinishWeek: last?.forecast.trueFinishWeek ?? null,
        progressGap: progressGap(config as PiConfig, s),
        credibilityDebt: s.credibilityDebt,
        threats: Object.values(s.threats).map((t) => ({ id: t.id, name: (config as PiConfig).threats.find((c) => c.id === t.id)?.name ?? t.id, level: t.level, identified: t.identified, materialised: t.materialised })),
      };
    }
    case 'core': {
      const s = state as CoreState;
      return {
        competitors: s.competitors.map((c) => ({ id: c.id, name: c.name, lastShare: c.lastShare, posture: c.postureNote })),
        economy: s.economy,
      };
    }
    case 'capstone': {
      const s = state as CapstoneState;
      return {
        competitors: s.core.competitors.map((c) => ({ id: c.id, name: c.name, lastShare: c.lastShare, posture: c.postureNote })),
        economy: s.core.economy,
        board: { confidence: s.board.confidence, band: confidenceBand(s.board.confidence) },
        projects: s.projects.map((p) => ({
          id: p.id,
          name: p.name,
          status: p.status,
          reportedProgress: p.reportedProgress,
          trueProgress: p.trueProgress,
          plannedBudget: p.plannedBudget,
          trueCost: p.trueCost,
          plannedQuarters: p.plannedQuarters,
          trueQuarters: p.trueQuarters,
        })),
      };
    }
    case 'operations': {
      // Operations has no hidden truth beyond future random draws; facilitators see the pipeline in detail.
      const s = state as OperationsLabState;
      return { pipeline: s.ops.pipeline, condition: s.ops.condition, raw: s.ops.raw, stock: s.ops.stock, backlog: s.ops.backlog };
    }
    default:
      return assertNever(lab, 'lab');
  }
}

// ---------------------------------------------------------------------------
// Drafts (shared working copy for the next period)
// ---------------------------------------------------------------------------

export async function saveDraft(actor: Actor, runId: string, input: { decisions: unknown; register: unknown; expectedRowVersion: number }) {
  return tx(async (c) => {
    const { run, access } = await loadRun(actor, runId, { lock: true, db: c });
    if (!isParticipant(access)) throw forbidden('Only participants can edit decisions.');
    if (run.status !== 'active') throw conflict('This run has finished.');
    if (run.market_id && await one('select 1 from sim_market_submissions where session_id = $1 and period = $2', [run.id, run.current_period + 1], c)) throw conflict('This quarter has already been committed. Wait for the market to clear.');
    const rights = await rightsOf(actor, run, c);
    let decisions = input.decisions;
    let register = input.register;
    if (rights?.enforced) {
      // Each role changes only its own sections, on top of the latest draft: no lost updates between roles.
      const version = await getScenarioVersion(run.scenario_version_id, c);
      decisions = draftUnderRights(rights, run.draft ?? defaultsFor(run.lab, version.config, run.state), input.decisions);
      // The chief executive keeps the team's decision record.
      if (!rights.canCommit) register = run.draft_register ?? [];
    } else if (run.row_version !== input.expectedRowVersion) {
      throw conflict('Someone else changed these decisions. Reload to see the latest version.', { rowVersion: run.row_version });
    }
    if (run.team_id) {
      const version = await getScenarioVersion(run.scenario_version_id, c);
      const before = run.draft ?? defaultsFor(run.lab, version.config, run.state);
      await recordContribution(c, run, actor.userId, run.current_period + 1, 'draft', draftSections(run.lab, before, decisions, run.draft_register ?? [], register ?? []));
    }
    const r = await one<{ row_version: number; draft_updated_at: string }>(
      `update sim_sessions set draft = $2, draft_register = $3, draft_updated_by = $4, draft_updated_at = now(), row_version = row_version + 1, updated_at = now()
        where id = $1 returning row_version, draft_updated_at`,
      [run.id, JSON.stringify(decisions ?? null), JSON.stringify(register ?? []), actor.userId],
      c,
    );
    return { rowVersion: r!.row_version, draftUpdatedAt: r!.draft_updated_at, ...(rights?.enforced ? { draft: decisions, draftRegister: register } : {}) };
  });
}

// ---------------------------------------------------------------------------
// Period submission
// ---------------------------------------------------------------------------

export interface SubmitInput {
  period: number;
  decisions: unknown;
  register: Omit<RegisterEntry, 'period'>[];
  idempotencyKey: string;
}

export async function submitPeriod(actor: Actor, runId: string, input: SubmitInput, meta: { ip?: string } = {}) {
  const pre = await loadRun(actor, runId);
  if (pre.run.market_id) {
    if (!isParticipant(pre.access)) throw forbidden('Only participants can submit decisions.');
    const result = await submitToMarket(actor, { id: runId, market_id: pre.run.market_id }, input, meta);
    return { ...result, ...(await getRun(actor, runId)) };
  }
  const requestHash = hashValue({ period: input.period, decisions: input.decisions, register: input.register });
  const result = await tx(async (c) => {
    const { run, access } = await loadRun(actor, runId, { lock: true, db: c });
    if (!isParticipant(access)) throw forbidden('Only participants can submit decisions.');

    const prior = await one<{ period: number; request_hash: string }>('select period, request_hash from sim_decisions where session_id = $1 and idempotency_key = $2', [run.id, input.idempotencyKey], c);
    if (prior) {
      if (prior.request_hash !== requestHash) throw conflict('This idempotency key was already used for a different submission.');
      return { replayed: true, period: prior.period };
    }
    if (run.status !== 'active') throw conflict('This run has finished; no further periods can be submitted.');
    if (input.period !== run.current_period + 1) {
      throw conflict(`This run is at period ${run.current_period}; your submission was for period ${input.period}. Reload to continue.`, { currentPeriod: run.current_period });
    }

    const version = await getScenarioVersion(run.scenario_version_id, c);
    const decisions = commitUnderRights(await rightsOf(actor, run, c), run.draft ?? defaultsFor(run.lab, version.config, run.state), input.decisions);
    const injections = await q<{ event_id: string }>('select event_id from sim_injections where session_id = $1 and queued_for = $2 order by created_at', [run.id, input.period], c);
    const injected = injections.map((i) => i.event_id);
    let next: AnyState;
    try {
      next = stepState(run.lab, version.config, run.state, decisions, injected);
    } catch (e) {
      throw badRequest(e instanceof Error ? e.message : 'The decisions could not be applied.');
    }
    const record = next.history.at(-1)!;
    const stateHash = hashValue(next);
    const register = input.register.map((r) => ({ ...r, period: input.period }));
    await c.query(
      `insert into sim_decisions (organisation_id, session_id, period, submitted_by, decisions, register, idempotency_key, request_hash)
       values ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [run.organisation_id, run.id, input.period, actor.userId, JSON.stringify(record.decisions), JSON.stringify(register), input.idempotencyKey, requestHash],
    );
    await c.query('insert into sim_snapshots (session_id, period, state_hash, record) values ($1,$2,$3,$4)', [run.id, input.period, stateHash, JSON.stringify(record)]);
    await c.query(
      `update sim_sessions set state = $2, state_hash = $3, current_period = $4, status = $5, draft = null, draft_register = null,
              row_version = row_version + 1, updated_at = now(), completed_at = case when $5 <> 'active' then now() else completed_at end
        where id = $1`,
      [run.id, JSON.stringify(next), stateHash, next.period, next.status],
    );
    await recordContribution(c, run, actor.userId, input.period, 'commit', []);
    await audit({ organisationId: run.organisation_id, actorUserId: actor.userId, action: 'run.submit', entityType: 'sim_session', entityId: run.id, detail: { period: input.period, injected, status: next.status }, ip: meta.ip }, c);
    return { replayed: false, period: input.period };
  });
  return { ...result, ...(await getRun(actor, runId)) };
}

// ---------------------------------------------------------------------------
// Decision support during play
// ---------------------------------------------------------------------------

export async function previewRun(actor: Actor, runId: string, draft: unknown) {
  const { run, access } = await loadRun(actor, runId);
  if (!isParticipant(access)) throw forbidden();
  if (run.status !== 'active') throw conflict('This run has finished.');
  const version = await getScenarioVersion(run.scenario_version_id);
  const lab = run.lab;
  switch (lab) {
    case 'capstone':
      if (!DIFFICULTY_PROFILES[run.difficulty].previewAllowed) throw forbidden('Decision previews are not available at this difficulty.');
      // Simulates the participant's information set only: see src/engine/capstone/analysis.ts.
      if (run.market_id) {
        const mk = await previewMarket(run.market_id, run.id, run.market_label, version.config as CapstoneConfig, run.state as CapstoneState);
        const p = previewCapstone(version.config as CapstoneConfig, run.state as CapstoneState, draft, 60, mk.context);
        return { lab: 'capstone' as const, preview: { ...p, basis: `${p.basis} ${mk.basis}` } };
      }
      return { lab: 'capstone' as const, preview: previewCapstone(version.config as CapstoneConfig, run.state as CapstoneState, draft, 60) };
    case 'core':
      // Difficulty changes mechanics: at some levels decisions must be made without a preview.
      if (!DIFFICULTY_PROFILES[run.difficulty].previewAllowed) throw forbidden('Decision previews are not available at this difficulty.');
      return { lab: 'core' as const, preview: previewDecisions(version.config as CoreConfig, run.state as CoreState, draft as CoreDecisions, 120) };
    case 'pi':
      // Schedule risk analysis on the participant's (reported) view of progress.
      return { lab: 'pi' as const, scheduleRisk: piScheduleRisk(version.config as PiConfig, run.state as PiState, 400) };
    case 'operations':
      if (!DIFFICULTY_PROFILES[run.difficulty].previewAllowed) throw forbidden('Decision previews are not available at this difficulty.');
      return { lab: 'operations' as const, preview: previewOperationsLab(version.config as OperationsLabConfig, run.state as OperationsLabState, draft, 48) };
    default:
      return assertNever(lab, 'lab');
  }
}

// ---------------------------------------------------------------------------
// Debrief (after the run ends): full reveal, assessment, luck, attribution
// ---------------------------------------------------------------------------

async function registerFor(runId: string, db?: pg.PoolClient): Promise<RegisterEntry[]> {
  const rows = await q<{ register: RegisterEntry[] }>('select register from sim_decisions where session_id = $1 order by period', [runId], db);
  return rows.flatMap((r) => (Array.isArray(r.register) ? r.register : []));
}

function initialFor(run: RunRow, version: ScenarioVersionRow): AnyState {
  return initState(run.lab, version.config, { scenarioId: version.scenario_key, scenarioVersion: version.version, seed: Number(run.seed), difficulty: run.difficulty });
}

export async function debrief(actor: Actor, runId: string) {
  const { run, access } = await loadRun(actor, runId);
  if (run.status === 'active') throw conflict('The debrief opens when the run ends.');
  const version = await getScenarioVersion(run.scenario_version_id);
  const initial = initialFor(run, version);
  const register = await registerFor(run.id);
  const cached = await one<{ result: unknown }>('select result from sim_assessments where session_id = $1 and engine_version = $2 order by created_at desc limit 1', [run.id, run.engine_version]);

  const marketFor = run.market_id ? await marketContexts(run.market_id, run.id, run.market_label) : undefined;
  const result = buildDebrief(run.lab, version.config, version.meta.rubric, initial, run.state, register, cached?.result, marketFor ? { marketFor } : {});
  const assessment = result.assessment;
  if (!cached) {
    await q('insert into sim_assessments (organisation_id, session_id, rubric_id, engine_version, result) values ($1,$2,$3,$4,$5)', [
      run.organisation_id,
      run.id,
      version.meta.rubric.id,
      run.engine_version,
      JSON.stringify(assessment),
    ]);
  }
  const counterfactuals = await q('select id, from_period, alternative, result, created_at from sim_counterfactuals where session_id = $1 order by created_at desc limit 10', [run.id]);
  // The run has ended: the full configuration and state are revealed deliberately.
  // An official mark appears only once an administrator has released the assignment's marks.
  const officialMark = isParticipant(access) ? await releasedMark(run.id, run.assignment_id, actor.userId) : null;
  return { run: summary(run), access, meta: version.meta, config: version.config, state: run.state, register, counterfactuals, officialMark, ...result };
}

export async function counterfactual(actor: Actor, runId: string, input: { fromPeriod: number; decisions: unknown }) {
  const { run, access } = await loadRun(actor, runId);
  if (run.status === 'active') throw conflict('Counterfactual branches open after the run ends, so they cannot be used to probe the hidden state during play.');
  const version = await getScenarioVersion(run.scenario_version_id);
  const initial = initialFor(run, version);
  const n = run.state.history.length;
  if (!Number.isInteger(input.fromPeriod) || input.fromPeriod < 1 || input.fromPeriod > n) throw badRequest(`Choose a period between 1 and ${n}.`);
  let result: unknown;
  const lab = run.lab;
  switch (lab) {
    case 'capstone': {
      const raw = (input.decisions && typeof input.decisions === 'object' ? input.decisions : {}) as Record<string, unknown>;
      const branch: CapstoneBranchInput = {};
      if ('posture' in raw) branch.posture = typeof raw.posture === 'string' ? (raw.posture as CapstoneBranchInput['posture']) : null;
      if (Array.isArray(raw.propose)) branch.propose = raw.propose.filter((x): x is string => typeof x === 'string').slice(0, 20);
      if (raw.initiatives && typeof raw.initiatives === 'object') branch.initiatives = Object.fromEntries(Object.entries(raw.initiatives as Record<string, unknown>).filter(([, v]) => typeof v === 'string').slice(0, 20)) as CapstoneBranchInput['initiatives'];
      const marketFor = run.market_id ? await marketContexts(run.market_id, run.id, run.market_label) : undefined;
      result = capstoneCounterfactual(version.config as CapstoneConfig, initial as CapstoneState, run.state as CapstoneState, input.fromPeriod, branch, marketFor);
      break;
    }
    case 'core':
      result = runCounterfactual(version.config as CoreConfig, initial as CoreState, run.state as CoreState, input.fromPeriod, input.decisions as CoreDecisions);
      break;
    case 'pi':
      result = runPiCounterfactual(version.config as PiConfig, initial as PiState, run.state as PiState, input.fromPeriod, input.decisions as never);
      break;
    case 'operations':
      result = operationsCounterfactual(version.config as OperationsLabConfig, initial as OperationsLabState, run.state as OperationsLabState, input.fromPeriod, input.decisions);
      break;
    default:
      return assertNever(lab, 'lab');
  }
  const row = await one<{ id: string }>('insert into sim_counterfactuals (organisation_id, session_id, from_period, alternative, result, created_by) values ($1,$2,$3,$4,$5,$6) returning id', [
    run.organisation_id,
    run.id,
    input.fromPeriod,
    JSON.stringify(input.decisions ?? null),
    JSON.stringify(result),
    actor.userId,
  ]);
  await audit({ organisationId: run.organisation_id, actorUserId: actor.userId, action: 'run.counterfactual', entityType: 'sim_session', entityId: run.id, detail: { fromPeriod: input.fromPeriod, access } });
  return { id: row!.id, result };
}

/** Replay the run from its seed and stored decisions and compare every period's state hash. */
export async function verifyRun(actor: Actor, runId: string) {
  const { run } = await loadRun(actor, runId);
  const version = await getScenarioVersion(run.scenario_version_id);
  const snaps = await q<{ period: number; state_hash: string }>('select period, state_hash from sim_snapshots where session_id = $1 order by period', [run.id]);
  const decisions = await q<{ period: number; decisions: unknown }>('select period, decisions from sim_decisions where session_id = $1 order by period', [run.id]);
  const injections = await q<{ event_id: string; queued_for: number }>('select event_id, queued_for from sim_injections where session_id = $1 order by created_at', [run.id]);
  let s = initialFor(run, version);
  const periods: { period: number; stored: string; replayed: string; match: boolean }[] = [];
  const marketFor = run.market_id ? await marketContexts(run.market_id, run.id, run.market_label) : undefined;
  for (const d of decisions) {
    const inj = injections.filter((i) => i.queued_for === d.period).map((i) => i.event_id);
    const market = marketFor?.(d.period);
    s = market
      ? stepCapstone(version.config as CapstoneConfig, cloneState(s) as CapstoneState, d.decisions, { injectEvents: inj, market })
      : stepState(run.lab, version.config, cloneState(s), d.decisions, inj);
    const replayed = hashValue(s);
    const stored = snaps.find((x) => x.period === d.period)?.state_hash ?? '';
    periods.push({ period: d.period, stored, replayed, match: stored === replayed });
  }
  const ok = periods.every((p) => p.match) && hashValue(s) === run.state_hash;
  return { ok, engineVersion: run.engine_version, scenarioVersion: version.version, configHash: version.config_hash, periods };
}

// Re-exported for the instructor centre.
export { headline, summary as runSummary };
