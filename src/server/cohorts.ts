/**
 * Institutions, cohorts, teams, assignments and the instructor command
 * centre (monitoring, event injection, export). Every operation checks the
 * actor's role inside the owning organisation.
 */
import type { OperationsLabState } from '@/engine/operations/lab';
import 'server-only';
import crypto from 'node:crypto';
import type pg from 'pg';
import { one, q, tx } from './db';
import { badRequest, conflict, forbidden, notFound } from './errors';
import { audit } from './audit';
import { csvCell } from '@/lib/csv';
import { hasOrgRole, loadActor, type Actor } from './auth';
import { ensureLibraryVersion, getScenarioVersion } from './scenarios';
import { headline, loadRun, type RunRow } from './runs';
import { EXEC_ROLES, parseRole } from '@/engine/roles';
import { createMarket, marketForAssignment, marketStatus } from './markets';
import { instructorEvents, assertNever, type AnyState, type LabKey } from '@/engine/registry';
import type { CapstoneState } from '@/engine/capstone/types';
import type { Difficulty } from '@/engine/kernel/types';
import type { PiState } from '@/engine/pi/types';
import type { CoreState } from '@/engine/core/types';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const joinCode = () => Array.from(crypto.randomBytes(8), (b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join('');

function requireFacilitator(actor: Actor, organisationId: string) {
  if (!hasOrgRole(actor, organisationId, ['facilitator', 'admin'])) throw notFound('Not found.');
}

async function cohortFor(actor: Actor, cohortId: string, db?: pg.PoolClient) {
  if (!/^[0-9a-f-]{36}$/i.test(cohortId)) throw notFound('Cohort not found.');
  const c = await one<{ id: string; organisation_id: string; name: string; description: string | null; join_code: string; status: string; created_at: string }>(
    'select id, organisation_id, name, description, join_code, status, created_at from cohorts where id = $1',
    [cohortId],
    db,
  );
  if (!c) throw notFound('Cohort not found.');
  return c;
}

// ---------------------------------------------------------------------------
// Institutions
// ---------------------------------------------------------------------------

export async function createInstitution(actor: Actor, input: { name: string }) {
  const name = input.name.trim();
  if (name.length < 3) throw badRequest('Give the teaching workspace a name of at least 3 characters.');
  const orgId = await tx(async (c) => {
    const org = await one<{ id: string }>(`insert into organisations (name, kind, is_personal) values ($1, 'institution', false) returning id`, [name], c);
    await c.query(
      `insert into memberships (user_id, organisation_id, role_id) select $1, $2, id from roles where key in ('admin', 'facilitator') on conflict do nothing`,
      [actor.userId, org!.id],
    );
    await audit({ organisationId: org!.id, actorUserId: actor.userId, action: 'institution.create', entityType: 'organisation', entityId: org!.id }, c);
    return org!.id;
  });
  return { id: orgId, actor: await loadActor(actor.userId) };
}

// ---------------------------------------------------------------------------
// Cohorts and membership
// ---------------------------------------------------------------------------

export async function createCohort(actor: Actor, input: { organisationId: string; name: string; description?: string }) {
  requireFacilitator(actor, input.organisationId);
  const name = input.name.trim();
  if (name.length < 2) throw badRequest('Give the cohort a name.');
  return tx(async (c) => {
    let code = joinCode();
    for (let i = 0; i < 5 && (await one('select 1 from cohorts where join_code = $1', [code], c)); i++) code = joinCode();
    const row = await one<{ id: string; join_code: string }>(
      `insert into cohorts (organisation_id, name, description, join_code, created_by) values ($1,$2,$3,$4,$5) returning id, join_code`,
      [input.organisationId, name, input.description?.trim() || null, code, actor.userId],
      c,
    );
    await c.query(`insert into cohort_members (organisation_id, cohort_id, user_id, role) values ($1,$2,$3,'facilitator')`, [input.organisationId, row!.id, actor.userId]);
    await audit({ organisationId: input.organisationId, actorUserId: actor.userId, action: 'cohort.create', entityType: 'cohort', entityId: row!.id }, c);
    return row!;
  });
}

export async function joinCohort(actor: Actor, input: { joinCode: string }) {
  const code = input.joinCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  return tx(async (c) => {
    const cohort = await one<{ id: string; organisation_id: string; status: string; name: string }>('select id, organisation_id, status, name from cohorts where join_code = $1', [code], c);
    if (!cohort) throw notFound('No cohort matches that code. Check it with your facilitator.');
    if (cohort.status !== 'open') throw conflict('This cohort is not accepting new participants.');
    await c.query('select id from organisations where id = $1 for update', [cohort.organisation_id]);
    if (await one("select 1 from memberships m join roles r on r.id = m.role_id where m.user_id = $1 and m.organisation_id = $2 and r.key in ('admin','facilitator')", [actor.userId, cohort.organisation_id], c)) throw conflict('Teaching staff cannot enrol as participants in their own workspace.');
    await c.query(
      `insert into cohort_members (organisation_id, cohort_id, user_id, role) values ($1,$2,$3,'participant') on conflict (cohort_id, user_id) do nothing`,
      [cohort.organisation_id, cohort.id, actor.userId],
    );
    await c.query(
      `insert into memberships (user_id, organisation_id, role_id) select $1, $2, id from roles where key = 'participant' on conflict do nothing`,
      [actor.userId, cohort.organisation_id],
    );
    await audit({ organisationId: cohort.organisation_id, actorUserId: actor.userId, action: 'cohort.join', entityType: 'cohort', entityId: cohort.id }, c);
    return { cohortId: cohort.id, name: cohort.name };
  });
}

export async function listCohorts(actor: Actor) {
  const facilitating = await q<{ id: string; organisation_id: string; organisation_name: string; name: string; join_code: string; status: string; participants: string; assignments: string }>(
    `select c.id, c.organisation_id, o.name as organisation_name, c.name, c.join_code, c.status,
            (select count(*) from cohort_members m where m.cohort_id = c.id and m.role = 'participant')::text as participants,
            (select count(*) from assignments a where a.cohort_id = c.id)::text as assignments
       from cohorts c join organisations o on o.id = c.organisation_id
      where c.organisation_id = any($1::uuid[]) order by c.created_at desc`,
    [actor.memberships.filter((m) => m.role === 'facilitator' || m.role === 'admin').filter((m) => !m.isPersonal).map((m) => m.organisationId)],
  );
  const participating = await q<{ cohort_id: string; cohort_name: string; organisation_name: string; team_name: string | null }>(
    `select c.id as cohort_id, c.name as cohort_name, o.name as organisation_name, t.name as team_name
       from cohort_members m join cohorts c on c.id = m.cohort_id join organisations o on o.id = c.organisation_id
       left join teams t on t.id = m.team_id
      where m.user_id = $1 and m.role = 'participant' order by m.joined_at desc`,
    [actor.userId],
  );
  const assignments = participating.length
    ? await q<{ id: string; cohort_id: string; title: string; difficulty: string; mode: string; status: string; lab: string; closes_at: string | null; run_id: string | null; run_status: string | null; current_period: number | null; total_periods: number | null }>(
        `select a.id, a.cohort_id, a.title, a.difficulty, a.mode, a.status, v.lab, a.closes_at,
                s.id as run_id, s.status as run_status, s.current_period, s.total_periods
           from assignments a join scenario_versions v on v.id = a.scenario_version_id
           left join cohort_members m on m.cohort_id = a.cohort_id and m.user_id = $1
           left join sim_sessions s on s.assignment_id = a.id and (
                (a.mode = 'individual' and s.owner_user_id = $1 and s.team_id is null) or (a.mode in ('team', 'market') and s.team_id = m.team_id))
          where a.cohort_id = any($2::uuid[]) order by a.created_at desc`,
        [actor.userId, participating.map((p) => p.cohort_id)],
      )
    : [];
  return {
    facilitating: facilitating.map((f) => ({ ...f, participants: Number(f.participants), assignments: Number(f.assignments) })),
    participating: participating.map((p) => ({ ...p, assignments: assignments.filter((a) => a.cohort_id === p.cohort_id) })),
  };
}

// ---------------------------------------------------------------------------
// Teams
// ---------------------------------------------------------------------------

export async function createTeams(actor: Actor, cohortId: string, input: { names: string[] }) {
  const cohort = await cohortFor(actor, cohortId);
  requireFacilitator(actor, cohort.organisation_id);
  const names = [...new Set(input.names.map((n) => n.trim()).filter(Boolean))].slice(0, 50);
  if (!names.length) throw badRequest('Name at least one team.');
  for (const n of names) {
    await q('insert into teams (organisation_id, cohort_id, name) values ($1,$2,$3) on conflict (cohort_id, name) do nothing', [cohort.organisation_id, cohort.id, n]);
  }
  return q('select id, name from teams where cohort_id = $1 order by name', [cohort.id]);
}

export async function assignTeam(actor: Actor, cohortId: string, input: { userId: string; teamId: string | null; teamRole?: string | null }) {
  const cohort = await cohortFor(actor, cohortId);
  requireFacilitator(actor, cohort.organisation_id);
  return tx(async (c) => {
    if (input.teamId) {
      // Lock the team so two concurrent assignments cannot both take the same role.
      const t = await one('select 1 from teams where id = $1 and cohort_id = $2 for update', [input.teamId, cohort.id], c);
      if (!t) throw notFound('Team not found in this cohort.');
    }
    const current = await one<{ team_id: string | null; team_role: string | null }>("select team_id, team_role from cohort_members where cohort_id = $1 and user_id = $2 and role = 'participant' for update", [cohort.id, input.userId], c);
    if (!current) throw notFound('That participant is not in this cohort.');
    if (current.team_id !== input.teamId && (await one('select 1 from sim_sessions where cohort_id = $1 and (team_id = $2 or team_id = $3) limit 1', [cohort.id, current.team_id, input.teamId], c))) {
      throw conflict('Team membership cannot change once either team has started an assignment. Executive roles may still change.');
    }
    // An omitted role keeps the member's role while they stay in the same team; moving team clears it.
    const role = input.teamRole !== undefined ? (input.teamRole?.trim() ? input.teamRole.trim() : null) : current.team_id === input.teamId ? current.team_role : null;
    if (role && !input.teamId) throw badRequest('Place the participant in a team before giving them a role.');
    const exec = parseRole(role);
    if (role && !exec) throw badRequest(`Unknown role. Use one of: ${EXEC_ROLES.map((r) => r.label).join(', ')}.`);
    if (exec) {
      const others = await q<{ team_role: string | null }>("select team_role from cohort_members where team_id = $1 and user_id <> $2 and role = 'participant'", [input.teamId, input.userId], c);
      if (others.some((o) => parseRole(o.team_role) === exec)) throw conflict(`Someone in this team is already the ${EXEC_ROLES.find((r) => r.id === exec)!.label.toLowerCase()}.`);
    }
    await c.query("update cohort_members set team_id = $3, team_role = $4 where cohort_id = $1 and user_id = $2 and role = 'participant'", [cohort.id, input.userId, input.teamId, exec]);
    await audit({ organisationId: cohort.organisation_id, actorUserId: actor.userId, action: 'team.assign', entityType: 'cohort', entityId: cohort.id, detail: { userId: input.userId, teamId: input.teamId, role: exec } }, c);
    return { ok: true };
  });
}

// ---------------------------------------------------------------------------
// Assignments
// ---------------------------------------------------------------------------

export async function createAssignment(
  actor: Actor,
  cohortId: string,
  input: { scenarioKey: string; difficulty: Difficulty; mode: 'individual' | 'team' | 'market'; title?: string; seed?: number; closesAt?: string | null },
) {
  const cohort = await cohortFor(actor, cohortId);
  requireFacilitator(actor, cohort.organisation_id);
  const version = await ensureLibraryVersion(input.scenarioKey);
  if (input.mode === 'market' && version.lab !== 'capstone') throw badRequest('Shared markets are available for PRAXIS CAPSTONE scenarios only.');
  const seed = input.seed ?? crypto.randomInt(1, 2_147_483_646);
  const row = await tx(async (c) => {
    const r = await one<{ id: string }>(
      `insert into assignments (organisation_id, cohort_id, scenario_version_id, title, difficulty, mode, seed, closes_at, created_by)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9) returning id`,
      [cohort.organisation_id, cohort.id, version.id, input.title?.trim() || version.meta.title, input.difficulty, input.mode, seed, input.closesAt ?? null, actor.userId],
      c,
    );
    if (input.mode === 'market') await createMarket(c, { id: r!.id, organisation_id: cohort.organisation_id, seed });
    return r;
  });
  await audit({ organisationId: cohort.organisation_id, actorUserId: actor.userId, action: 'assignment.create', entityType: 'assignment', entityId: row!.id, detail: { scenario: version.scenario_key, difficulty: input.difficulty, mode: input.mode } });
  return row!;
}

// ---------------------------------------------------------------------------
// Command centre
// ---------------------------------------------------------------------------

function monitorLine(lab: LabKey, state: AnyState) {
  const base = headline(lab, state);
  switch (lab) {
    case 'pi': {
      const s = state as PiState;
      const last = s.history.at(-1);
      return { ...base, trueStatus: last?.trueStatus ?? null, credibilityDebt: Math.round(s.credibilityDebt * 10) / 10 };
    }
    case 'core': {
      const s = state as CoreState;
      return { ...base, alerts: s.history.at(-1)?.traces.filter((t) => t.severity === 'critical').length ?? 0 };
    }
    case 'capstone': {
      const s = state as CapstoneState;
      return { ...base, alerts: s.core.history.at(-1)?.traces.filter((t) => t.severity === 'critical').length ?? 0 };
    }
    case 'operations': {
      const s = state as OperationsLabState;
      return { ...base, alerts: s.history.at(-1)?.week.trace.length ?? 0 };
    }
    default:
      return assertNever(lab, 'lab');
  }
}

export async function cohortDetail(actor: Actor, cohortId: string) {
  const cohort = await cohortFor(actor, cohortId);
  requireFacilitator(actor, cohort.organisation_id);
  const [members, teams, assignments, runs] = await Promise.all([
    q<{ user_id: string; full_name: string | null; email: string; role: string; team_id: string | null; team_role: string | null; joined_at: string }>(
      `select m.user_id, u.full_name, u.email, m.role, m.team_id, m.team_role, m.joined_at
         from cohort_members m join users u on u.id = m.user_id where m.cohort_id = $1 order by m.role, u.full_name`,
      [cohort.id],
    ),
    q<{ id: string; name: string }>('select id, name from teams where cohort_id = $1 order by name', [cohort.id]),
    q<{ id: string; title: string; difficulty: string; mode: string; status: string; seed: string; lab: string; scenario_key: string; scenario_version_id: string; created_at: string }>(
      `select a.id, a.title, a.difficulty, a.mode, a.status, a.seed, v.lab, v.scenario_key, a.scenario_version_id, a.created_at
         from assignments a join scenario_versions v on v.id = a.scenario_version_id where a.cohort_id = $1 order by a.created_at desc`,
      [cohort.id],
    ),
    q<Pick<RunRow, 'id' | 'lab' | 'assignment_id' | 'team_id' | 'owner_user_id' | 'status' | 'current_period' | 'total_periods' | 'state' | 'updated_at'> & { register_entries: string }>(
      `select s.id, s.lab, s.assignment_id, s.team_id, s.owner_user_id, s.status, s.current_period, s.total_periods, s.state, s.updated_at,
              (select coalesce(sum(jsonb_array_length(d.register)), 0) from sim_decisions d where d.session_id = s.id)::text as register_entries
         from sim_sessions s where s.cohort_id = $1 order by s.updated_at desc`,
      [cohort.id],
    ),
  ]);
  const eventsByAssignment: Record<string, ReturnType<typeof instructorEvents>> = {};
  for (const a of assignments) eventsByAssignment[a.id] = instructorEvents(a.lab as LabKey, (await getScenarioVersion(a.scenario_version_id)).config);
  const nameOf = (uid: string) => members.find((m) => m.user_id === uid)?.full_name ?? 'Participant';
  return {
    cohort,
    members,
    teams,
    assignments: await Promise.all(
      assignments.map(async (a) => {
        const m = a.mode === 'market' ? await marketForAssignment(a.id) : null;
        return { ...a, seed: Number(a.seed), instructorEvents: eventsByAssignment[a.id], market: m ? await marketStatus(m.id, null) : null };
      }),
    ),
    runs: runs.map(({ state, register_entries, ...r }) => ({
      ...r,
      participant: r.team_id ? teams.find((t) => t.id === r.team_id)?.name ?? 'Team' : nameOf(r.owner_user_id),
      registerEntries: Number(register_entries),
      monitor: monitorLine(r.lab, state),
    })),
  };
}

export async function injectEvent(actor: Actor, input: { runId?: string; assignmentId?: string; eventId: string; note?: string }) {
  const targets: { id: string; organisation_id: string; current_period: number; scenario_version_id: string }[] = [];
  if (input.runId) {
    const { run, access } = await loadRun(actor, input.runId);
    if (access !== 'facilitator') throw forbidden('Only a facilitator of this cohort can inject events.');
    if (run.status !== 'active') throw conflict('That run has finished.');
    targets.push(run);
  } else if (input.assignmentId) {
    const a = await one<{ organisation_id: string }>('select organisation_id from assignments where id = $1', [input.assignmentId]);
    if (!a) throw notFound('Assignment not found.');
    requireFacilitator(actor, a.organisation_id);
    targets.push(...(await q<{ id: string; organisation_id: string; current_period: number; scenario_version_id: string }>(
      `select id, organisation_id, current_period, scenario_version_id from sim_sessions where assignment_id = $1 and status = 'active'`,
      [input.assignmentId],
    )));
  } else throw badRequest('Choose a run or an assignment.');

  let applied = 0;
  for (const t of targets) {
    const version = await getScenarioVersion(t.scenario_version_id);
    if (!instructorEvents(version.lab, version.config).some((e) => e.id === input.eventId)) throw badRequest('That event is not available for this scenario.');
    await tx(async (c) => {
      // Lock the run so the injection lands in a well-defined period.
      const locked = await one<{ current_period: number; status: string }>('select current_period, status from sim_sessions where id = $1 for update', [t.id], c);
      if (!locked || locked.status !== 'active') return;
      const dup = await one('select 1 from sim_injections where session_id = $1 and event_id = $2 and queued_for = $3', [t.id, input.eventId, locked.current_period + 1], c);
      if (dup) return;
      await c.query('insert into sim_injections (organisation_id, session_id, event_id, injected_by, queued_for, note) values ($1,$2,$3,$4,$5,$6)', [
        t.organisation_id,
        t.id,
        input.eventId,
        actor.userId,
        locked.current_period + 1,
        input.note?.slice(0, 500) ?? null,
      ]);
      await audit({ organisationId: t.organisation_id, actorUserId: actor.userId, action: 'run.inject', entityType: 'sim_session', entityId: t.id, detail: { eventId: input.eventId, period: locked.current_period + 1 } }, c);
      applied++;
    });
  }
  return { queued: applied };
}

export { csvCell } from '@/lib/csv';

export async function exportCohortCsv(actor: Actor, cohortId: string): Promise<string> {
  const d = await cohortDetail(actor, cohortId);
  const header = ['participant_or_team', 'assignment', 'lab', 'status', 'period', 'total_periods', 'register_entries', 'released_mark', 'metric', 'value'];
  const lines = [header.map(csvCell).join(',')];
  // The run's agreed (team or individual-run) mark, only once its assignment's marks are released; empty before.
  // Per-person marks under individual marking are in the assignment's released-marks export.
  const released = new Map(
    (await q<{ session_id: string; mark: string }>(
      `select distinct on (m.session_id) m.session_id, m.mark
         from assessment_marks m join assignments a on a.id = m.assignment_id
        where a.cohort_id = $1 and a.marks_released_at is not null and m.stage = 'agreed' and not m.individual
        order by m.session_id, m.created_at desc`,
      [cohortId],
    )).map((x) => [x.session_id, Number(x.mark)]),
  );
  for (const r of d.runs) {
    const a = d.assignments.find((x) => x.id === r.assignment_id);
    for (const [k, v] of Object.entries(r.monitor)) {
      lines.push([r.participant, a?.title ?? '', r.lab, r.status, r.current_period, r.total_periods, r.registerEntries, released.get(r.id) ?? null, k, typeof v === 'number' ? Math.round(v * 1000) / 1000 : v].map(csvCell).join(','));
    }
  }
  await audit({ organisationId: d.cohort.organisation_id, actorUserId: actor.userId, action: 'cohort.export', entityType: 'cohort', entityId: cohortId, detail: { rows: lines.length - 1 } });
  return lines.join('\n') + '\n';
}
