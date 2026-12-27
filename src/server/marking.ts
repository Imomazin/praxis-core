/**
 * Marking, second marking, moderation and release.
 *
 * - The simulation's score is a suggestion only. A mark exists only when a
 *   marker records one, and a participant sees it only after an organisation
 *   administrator releases the assignment's marks (the academic approval step).
 * - First mark: any facilitator or administrator of the organisation.
 * - Second mark (when the assignment's policy requires it): a different
 *   person from the first marker, recorded blind: until both marks exist,
 *   each marker sees only their own.
 * - Agreed mark: needs the first mark (and the second, under the policy). If
 *   first and second differ by more than the policy threshold, the agreed mark
 *   needs a written rationale.
 * - Marks are never edited (database trigger). A revised agreed mark is a new
 *   row; the latest counts. Nothing can be marked after release.
 * - There are no automatic flags or allegations of any kind.
 */
import 'server-only';
import { one, q, tx } from './db';
import { badRequest, conflict, notFound } from './errors';
import { audit } from './audit';
import { hasOrgRole, type Actor } from './auth';
import { examEvidence } from './exams';
import { teamEvidence } from './portfolio';
import { csvLine } from '@/lib/csv';
import { EXEC_ROLES, parseRole } from '@/engine/roles';
import { levelFor, outcomeAttainment, scoresProblem, weightedMark, type CriterionScores, type Rubric } from '@/lib/rubric';

export interface MarkingPolicy {
  secondMarking: boolean;
  threshold: number;
  /** Individual board examination on each participant's results (G-08). Absent means off. */
  exam?: boolean;
  /** Individual marks for each member of a team run, set against the team's agreed mark (G-10). Team assignments only. */
  individualMarks?: boolean;
}
export type MarkStage = 'first' | 'second' | 'agreed';

interface AssignmentRow {
  id: string;
  organisation_id: string;
  cohort_id: string;
  title: string;
  mode: string;
  marking: MarkingPolicy;
  rubric: Rubric | null;
  marks_released_at: string | null;
}
interface MarkRow {
  id: string;
  session_id: string;
  stage: MarkStage;
  marker_id: string | null;
  marker_name: string | null;
  mark: string;
  feedback: string | null;
  note: string | null;
  suggested: string | null;
  criteria: CriterionScores | null;
  individual: boolean;
  member_id: string | null;
  created_at: string;
}

const isMarker = (actor: Actor, orgId: string) => hasOrgRole(actor, orgId, ['facilitator', 'admin']);
const isApprover = (actor: Actor, orgId: string) => hasOrgRole(actor, orgId, ['admin']);

async function assignmentFor(actor: Actor, assignmentId: string, db?: Parameters<typeof one>[2]) {
  if (!/^[0-9a-f-]{36}$/i.test(assignmentId)) throw notFound('Assignment not found.');
  const a = await one<AssignmentRow>(`select id, organisation_id, cohort_id, title, mode, marking, rubric, marks_released_at from assignments where id = $1${db ? ' for update' : ''}`, [assignmentId], db);
  if (!a || !isMarker(actor, a.organisation_id)) throw notFound('Assignment not found.');
  if (await one("select 1 from cohort_members where cohort_id = $1 and user_id = $2 and role = 'participant'", [a.cohort_id, actor.userId], db)) throw notFound('Assignment not found.');
  return a;
}

const num = (v: string | null) => (v === null ? null : Number(v));

/** The latest mark per stage for one run, as a given viewer may see it. */
function viewMarks(rows: MarkRow[], policy: MarkingPolicy, viewerId: string | null) {
  const latest = (stage: MarkStage) => rows.filter((r) => r.stage === stage).sort((a, b) => a.created_at.localeCompare(b.created_at)).at(-1) ?? null;
  const first = latest('first');
  const second = latest('second');
  const agreed = latest('agreed');
  // Blind second marking: until both marks exist, a marker sees only their own.
  const bothIn = Boolean(first && (second || !policy.secondMarking));
  const show = (m: MarkRow | null) =>
    m && (bothIn || viewerId === null || m.marker_id === viewerId)
      ? { mark: Number(m.mark), by: m.marker_name ?? 'Former marker', yours: m.marker_id === viewerId, note: m.note, at: m.created_at, criteria: m.criteria }
      : m
        ? { hidden: true as const, yours: false }
        : null;
  const gap = first && second ? Math.abs(Number(first.mark) - Number(second.mark)) : null;
  return {
    first: show(first),
    second: policy.secondMarking ? show(second) : null,
    agreed: agreed ? { mark: Number(agreed.mark), by: agreed.marker_name ?? 'Former marker', feedback: agreed.feedback, note: agreed.note, at: agreed.created_at, criteria: agreed.criteria } : null,
    gap: bothIn ? gap : null,
    needsRationale: bothIn && gap !== null && gap > policy.threshold,
    firstMarkerId: first?.marker_id ?? null,
    stage: agreed ? 'agreed' : !first ? 'awaiting-first' : policy.secondMarking && !second ? 'awaiting-second' : 'awaiting-agreement',
  } as const;
}

export async function markingSheet(actor: Actor, assignmentId: string) {
  const { a, runs, marks, exams, teams } = await tx(async (c) => {
    const a = await assignmentFor(actor, assignmentId, c);
    const runs = await q<{ id: string; team_id: string | null; status: string; current_period: number; total_periods: number; participant: string; suggested: string | null }>(
    `select s.id, s.team_id, s.status, s.current_period, s.total_periods,
            coalesce(t.name, u.full_name, 'Participant') as participant,
            (select (x.result->>'weightedScore') from sim_assessments x where x.session_id = s.id order by x.created_at desc limit 1) as suggested
       from sim_sessions s left join teams t on t.id = s.team_id left join users u on u.id = s.owner_user_id
      where s.assignment_id = $1 order by participant`,
    [a.id], c,
  );
    const marks = await q<MarkRow>(
      `select m.id, m.session_id, m.stage, m.marker_id, u.full_name as marker_name, m.mark, m.feedback, m.note, m.suggested, m.criteria, m.individual, m.member_id, m.created_at::text
       from assessment_marks m left join users u on u.id = m.marker_id where m.assignment_id = $1`,
      [a.id], c,
    );
    const exams = a.marking.exam ? await examEvidence(a.id, c) : [];
    const teams = await teamEvidence(runs.filter((r) => r.team_id).map((r) => r.id), c);
    return { a, runs, marks, exams, teams };
  });
  // Finished runs should have suggested scores even if learners have never opened their debrief.
  // Bound work per request; the next refresh handles remaining uncached runs.
  const missing = runs.filter((r) => r.status !== 'active' && r.suggested === null).slice(0, 6);
  if (missing.length) {
    const { debrief } = await import('./runs');
    for (let i = 0; i < missing.length; i += 2) {
      await Promise.all(missing.slice(i, i + 2).map(async (r) => {
        try {
          const result = await debrief(actor, r.id);
          const score = result.assessment.weightedScore;
          if (typeof score === 'number' && Number.isFinite(score)) r.suggested = String(score);
        } catch {
          // Assessment is formative evidence. A transient failure must not block academic marking.
        }
      }));
    }
  }
  const rows = runs.map((r) => {
    const own = marks.filter((m) => m.session_id === r.id);
    const v = viewMarks(own.filter((m) => !m.individual), a.marking, actor.userId);
    const latestFor = (uid: string | null) => own.filter((m) => m.individual && m.member_id === uid && uid !== null).sort((x, y) => x.created_at.localeCompare(y.created_at)).at(-1) ?? null;
    const members = (teams.get(r.id) ?? []).map((e) => {
      const im = latestFor(e.userId);
      return { ...e, individual: im ? { mark: Number(im.mark), by: im.marker_name ?? 'Former marker', feedback: im.feedback, note: im.note, at: im.created_at } : null };
    });
    const { firstMarkerId, ...visible } = v;
    return {
      sessionId: r.id,
      participant: r.participant,
      finished: r.status !== 'active',
      progress: `${r.current_period}/${r.total_periods}`,
      suggested: num(r.suggested),
      ...visible,
      canSecondMark: a.marking.secondMarking && firstMarkerId !== actor.userId,
      exams: exams.filter((e) => e.sessionId === r.id),
      team: Boolean(r.team_id),
      members,
      individualsDone: members.filter((m) => m.individual).length,
    };
  });
  const indiv = Boolean(a.marking.individualMarks);
  // Under individual marks, a team run is ready when it has an agreed team mark and every member has an individual mark.
  const ready = rows.filter((r) => r.agreed && (!indiv || !r.team || r.individualsDone === r.members.length)).length;
  // Assurance of learning: attainment per learning outcome across agreed rubric marks.
  const agreedScores = rows.map((r) => r.agreed?.criteria).filter((c): c is CriterionScores => Boolean(c));
  const outcomes = a.rubric && agreedScores.length
    ? a.rubric.outcomes.map((o) => {
        const xs = agreedScores.map((c) => outcomeAttainment(a.rubric!, c).find((x) => x.outcome.id === o.id)!.score);
        const mean = Math.round((xs.reduce((p, q2) => p + q2, 0) / xs.length) * 10) / 10;
        const lowest = [...a.rubric!.levels].sort((l1, l2) => l1.min - l2.min)[0];
        return { id: o.id, code: o.code, text: o.text, mean, level: levelFor(a.rubric!, mean)?.label ?? null, n: xs.length, lowestLevel: lowest.label, inLowest: xs.filter((x) => levelFor(a.rubric!, x)?.label === lowest.label).length };
      })
    : [];
  return {
    rubric: a.rubric,
    outcomes,
    assignment: { id: a.id, cohortId: a.cohort_id, title: a.title, mode: a.mode, policy: a.marking, releasedAt: a.marks_released_at ? new Date(a.marks_released_at).toISOString() : null },
    rows,
    ready,
    total: rows.length,
    canRelease: isApprover(actor, a.organisation_id) && !a.marks_released_at && rows.length > 0 && ready === rows.length,
    isApprover: isApprover(actor, a.organisation_id),
    policyLocked: Boolean(a.marks_released_at) || marks.length > 0 || !isApprover(actor, a.organisation_id),
  };
}

export async function setMarkingPolicy(actor: Actor, assignmentId: string, input: MarkingPolicy) {
  return tx(async (c) => {
    const a = await assignmentFor(actor, assignmentId, c);
    if (!isApprover(actor, a.organisation_id)) throw notFound('Assignment not found.');
    if (a.marks_released_at) throw conflict('Marks for this assignment have been released; the policy can no longer change.');
    if (await one('select 1 from assessment_marks where assignment_id = $1 limit 1', [a.id], c)) throw conflict('Marking policy is locked after the first mark is recorded.');
    if (input.individualMarks && a.mode !== 'team' && a.mode !== 'market') throw badRequest('Individual marks within teams apply to team assignments only.');
    if (a.marking.exam && !input.exam && (await one('select 1 from exam_attempts where assignment_id = $1 limit 1', [a.id], c))) throw conflict('Participants have already opened the board examination, so it cannot be switched off.');
    await c.query('update assignments set marking = $2 where id = $1', [a.id, JSON.stringify({ ...input, exam: Boolean(input.exam), individualMarks: Boolean(input.individualMarks) })]);
    await audit({ organisationId: a.organisation_id, actorUserId: actor.userId, action: 'marking.policy', entityType: 'assignment', entityId: a.id, detail: { ...input } }, c);
    return { ok: true };
  });
}

/** The assignment's rubric (or null for unstructured marks). Administrators only, before the first mark. */
export async function setRubric(actor: Actor, assignmentId: string, rubric: Rubric | null) {
  return tx(async (c) => {
    const a = await assignmentFor(actor, assignmentId, c);
    if (!isApprover(actor, a.organisation_id)) throw notFound('Assignment not found.');
    if (a.marks_released_at) throw conflict('Marks for this assignment have been released; the rubric can no longer change.');
    if (await one('select 1 from assessment_marks where assignment_id = $1 limit 1', [a.id], c)) throw conflict('The rubric is locked after the first mark is recorded, so every mark uses the same rubric.');
    await c.query('update assignments set rubric = $2 where id = $1', [a.id, rubric ? JSON.stringify(rubric) : null]);
    await audit({ organisationId: a.organisation_id, actorUserId: actor.userId, action: 'marking.rubric', entityType: 'assignment', entityId: a.id, detail: rubric ? { criteria: rubric.criteria.length, outcomes: rubric.outcomes.length } : { cleared: true } }, c);
    return { ok: true };
  });
}

export async function recordMark(actor: Actor, assignmentId: string, input: { sessionId: string; stage: MarkStage; mark?: number; criteria?: CriterionScores; feedback?: string; note?: string; memberId?: string }) {
  return tx(async (c) => {
    const a = await assignmentFor(actor, assignmentId, c);
    // assignmentFor locks the assignment before reading release status or policy.
    if (a.marks_released_at) throw conflict('Marks for this assignment have been released and can no longer change.');
    const run = await one<{ id: string; status: string; team_id: string | null }>('select id, status, team_id from sim_sessions where id = $1 and assignment_id = $2', [input.sessionId, a.id], c);
    if (!run) throw notFound('That run is not part of this assignment.');
    if (run.status === 'active') throw conflict('Runs are marked after they finish.');
    if (input.memberId) return recordIndividualMark(actor, a, run, input, c);
    const all = await q<MarkRow>(
      `select m.id, m.session_id, m.stage, m.marker_id, null as marker_name, m.mark, m.feedback, m.note, m.suggested, m.criteria, m.individual, m.member_id, m.created_at::text
         from assessment_marks m where m.session_id = $1`,
      [run.id],
      c,
    );
    const marks = all.filter((m) => !m.individual);
    const v = viewMarks(marks, a.marking, null);
    const has = (s: MarkStage) => marks.some((m) => m.stage === s);
    if (input.stage === 'first' && has('first')) throw conflict('This run already has a first mark. Record any change as the agreed mark.');
    if (input.stage === 'second') {
      if (!a.marking.secondMarking) throw badRequest('This assignment does not use second marking.');
      if (has('second')) throw conflict('This run already has a second mark.');
      if (!has('first')) throw conflict('The first mark comes before the second.');
      if (v.firstMarkerId === actor.userId) throw conflict('The second mark must come from a different marker than the first.');
    }
    if (input.stage === 'agreed') {
      if (!has('first')) throw conflict('Record the first mark before the agreed mark.');
      if (a.marking.secondMarking && !has('second')) throw conflict('This assignment needs a second mark before the agreed mark.');
      if (v.needsRationale && !input.note?.trim()) throw badRequest(`The first and second marks differ by more than ${a.marking.threshold}. Record the moderation rationale with the agreed mark.`);
    }
    // With a rubric the mark is the weighted sum of criterion scores, computed here; a typed total is not accepted.
    let mark: number;
    let criteria: CriterionScores | null = null;
    if (a.rubric) {
      if (!input.criteria) throw badRequest('This assignment is marked against a rubric: score each criterion.');
      const problem = scoresProblem(a.rubric, input.criteria);
      if (problem) throw badRequest(problem);
      criteria = input.criteria;
      mark = weightedMark(a.rubric, criteria);
    } else {
      if (input.criteria) throw badRequest('This assignment has no rubric; record a single mark.');
      if (typeof input.mark !== 'number') throw badRequest('Record a mark from 0 to 100.');
      mark = input.mark;
    }
    const suggested = await one<{ s: string | null }>("select (result->>'weightedScore') as s from sim_assessments where session_id = $1 order by created_at desc limit 1", [run.id], c);
    await c.query(
      `insert into assessment_marks (organisation_id, assignment_id, session_id, stage, marker_id, mark, feedback, note, suggested, criteria)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [a.organisation_id, a.id, run.id, input.stage, actor.userId, mark, input.stage === 'agreed' ? input.feedback?.trim() || null : null, input.note?.trim() || null, suggested?.s ?? null, criteria ? JSON.stringify(criteria) : null],
    );
    // The audit log records that a mark was entered, not the mark itself.
    await audit({ organisationId: a.organisation_id, actorUserId: actor.userId, action: `mark.${input.stage}`, entityType: 'sim_session', entityId: run.id, detail: { assignmentId: a.id } }, c);
    return { ok: true, mark };
  });
}

/**
 * An individual member's mark within a team run (policy individualMarks). Agreed stage only, after the
 * team's agreed mark; a mark that differs from the team's needs a rationale grounded in the evidence.
 */
async function recordIndividualMark(
  actor: Actor,
  a: AssignmentRow,
  run: { id: string; team_id: string | null },
  input: { stage: MarkStage; mark?: number; criteria?: CriterionScores; feedback?: string; note?: string; memberId?: string },
  c: import('pg').PoolClient,
) {
  if (!a.marking.individualMarks) throw badRequest('This assignment does not use individual marks within teams.');
  if (!run.team_id) throw badRequest('Individual marks apply to team runs.');
  if (input.stage !== 'agreed') throw badRequest('Individual marks are recorded at the agreed stage, after the team mark.');
  if (input.criteria) throw badRequest('Record an individual mark as a single number; the rubric applies to the team mark.');
  if (typeof input.mark !== 'number') throw badRequest('Record a mark from 0 to 100.');
  if (!(await one("select 1 from cohort_members where team_id = $1 and user_id = $2 and role = 'participant'", [run.team_id, input.memberId], c))) throw notFound('That person is not a member of this team.');
  const team = await one<{ mark: string }>("select mark from assessment_marks where session_id = $1 and stage = 'agreed' and not individual order by created_at desc limit 1", [run.id], c);
  if (!team) throw conflict('Record the team’s agreed mark before individual marks.');
  if (input.mark !== Number(team.mark) && !input.note?.trim()) throw badRequest(`This differs from the team’s agreed mark of ${Number(team.mark)}. Record the rationale, citing the contribution evidence.`);
  await c.query(
    `insert into assessment_marks (organisation_id, assignment_id, session_id, stage, marker_id, mark, feedback, note, individual, member_id)
     values ($1,$2,$3,'agreed',$4,$5,$6,$7,true,$8)`,
    [a.organisation_id, a.id, run.id, actor.userId, input.mark, input.feedback?.trim() || null, input.note?.trim() || null, input.memberId],
  );
  await audit({ organisationId: a.organisation_id, actorUserId: actor.userId, action: 'mark.individual', entityType: 'sim_session', entityId: run.id, detail: { assignmentId: a.id } }, c);
  return { ok: true, mark: input.mark };
}

/** The academic approval step: only an organisation administrator, only when every run has an agreed mark. */
export async function releaseMarks(actor: Actor, assignmentId: string) {
  return tx(async (c) => {
    const a = await assignmentFor(actor, assignmentId, c);
    if (!isApprover(actor, a.organisation_id)) throw notFound('Assignment not found.');
    // assignmentFor locks the assignment before reading release status.
    if (a.marks_released_at) throw conflict('These marks have already been released.');
    const runs = await q<{ id: string; agreed: boolean; unmarked: number }>(
      `select s.id, exists(select 1 from assessment_marks m where m.session_id = s.id and m.stage = 'agreed' and not m.individual) as agreed,
              (select count(*)::int from cohort_members cm where s.team_id is not null and cm.team_id = s.team_id and cm.role = 'participant'
                 and not exists (select 1 from assessment_marks m where m.session_id = s.id and m.individual and m.member_id = cm.user_id)) as unmarked
         from sim_sessions s where s.assignment_id = $1`,
      [a.id],
      c,
    );
    if (!runs.length) throw conflict('There is nothing to release yet.');
    const missing = runs.filter((r) => !r.agreed).length;
    if (missing) throw conflict(`${missing} run${missing === 1 ? ' has' : 's have'} no agreed mark yet.`);
    const people = a.marking.individualMarks ? runs.reduce((n, r) => n + r.unmarked, 0) : 0;
    if (people) throw conflict(`${people} team member${people === 1 ? ' has' : 's have'} no individual mark yet.`);
    await c.query('update assignments set marks_released_at = now(), marks_released_by = $2 where id = $1', [a.id, actor.userId]);
    await audit({ organisationId: a.organisation_id, actorUserId: actor.userId, action: 'marks.release', entityType: 'assignment', entityId: a.id, detail: { runs: runs.length } }, c);
    return { released: runs.length };
  });
}

/** What a participant may see: the agreed mark and feedback, only after release. */
export async function releasedMark(sessionId: string, assignmentId: string | null, viewerId: string | null = null) {
  if (!assignmentId) return null;
  const a = await one<{ marks_released_at: string | null; rubric: Rubric | null; marking: MarkingPolicy }>('select marks_released_at, rubric, marking from assignments where id = $1', [assignmentId]);
  if (!a?.marks_released_at) return null;
  const m = await one<{ mark: string; feedback: string | null; criteria: CriterionScores | null }>(
    "select mark, feedback, criteria from assessment_marks where session_id = $1 and stage = 'agreed' and not individual order by created_at desc limit 1",
    [sessionId],
  );
  if (!m) return null;
  const r = a.rubric;
  // Only the agreed criterion scores reach the participant: never first or second marks, notes or rationale.
  const breakdown = r && m.criteria
    ? {
        title: r.title,
        criteria: r.criteria.map((c) => ({ id: c.id, title: c.title, description: c.description, weight: c.weight, score: m.criteria![c.id], level: levelFor(r, m.criteria![c.id])?.label ?? null, outcomes: c.outcomes.map((o) => r.outcomes.find((x) => x.id === o)?.code ?? o) })),
        outcomes: outcomeAttainment(r, m.criteria).map((x) => ({ code: x.outcome.code, text: x.outcome.text, score: x.score, level: levelFor(r, x.score)?.label ?? null })),
      }
    : null;
  // Under individual marks, a team member sees their own mark (and the team's); never another member's.
  const mine = a.marking.individualMarks && viewerId
    ? await one<{ mark: string; feedback: string | null }>("select mark, feedback from assessment_marks where session_id = $1 and individual and member_id = $2 order by created_at desc limit 1", [sessionId, viewerId])
    : null;
  const base = { releasedAt: new Date(a.marks_released_at).toISOString(), breakdown };
  if (mine) return { ...base, mark: Number(mine.mark), feedback: mine.feedback ?? m.feedback, team: { mark: Number(m.mark), feedback: m.feedback } };
  return { ...base, mark: Number(m.mark), feedback: m.feedback, team: null };
}

/**
 * Released marks, one row per person, for upload to a student record system (G-22).
 *
 * - Markers of the organisation only, and only after release: the file holds
 *   approved marks and nothing else. Suggested simulation scores, exam
 *   objective scores, first and second marks, internal notes and moderation
 *   rationale are never included.
 * - `mark` is the person's official mark: their individual mark under
 *   individual marking, otherwise the run's agreed mark. Team runs list each
 *   member; `team_mark` repeats the run's agreed mark for reference.
 * - With a rubric, criterion and outcome columns hold the agreed team scores.
 * - Email is the only identifier Praxis holds for matching to a student
 *   record; the export is audited (row count only).
 */
export async function exportReleasedMarksCsv(actor: Actor, assignmentId: string): Promise<{ csv: string; filename: string }> {
  return tx(async (c) => {
    const a = await assignmentFor(actor, assignmentId, c);
    if (!a.marks_released_at) throw conflict('Marks for this assignment have not been released, so there is nothing to export yet.');
    const people = await q<{ session_id: string; team: string | null; user_id: string; name: string | null; email: string; team_role: string | null }>(
      `select s.id as session_id, t.name as team, u.id as user_id, u.full_name as name, u.email, cm.team_role
         from sim_sessions s
         left join teams t on t.id = s.team_id
         join cohort_members cm on cm.cohort_id = s.cohort_id and cm.role = 'participant'
              and ((s.team_id is not null and cm.team_id = s.team_id) or (s.team_id is null and cm.user_id = s.owner_user_id))
         join users u on u.id = cm.user_id
        where s.assignment_id = $1
        order by t.name nulls first, u.full_name`,
      [a.id], c,
    );
    const marks = await q<{ session_id: string; mark: string; feedback: string | null; criteria: CriterionScores | null; individual: boolean; member_id: string | null }>(
      `select session_id, mark, feedback, criteria, individual, member_id from assessment_marks
        where assignment_id = $1 and stage = 'agreed' order by created_at`,
      [a.id], c,
    );
    // Latest agreed row wins (revisions are new rows).
    const team = new Map<string, (typeof marks)[number]>();
    const indiv = new Map<string, (typeof marks)[number]>();
    for (const m of marks) {
      if (!m.individual) team.set(m.session_id, m);
      else if (m.member_id) indiv.set(`${m.session_id}:${m.member_id}`, m);
    }
    const r = a.rubric;
    const header = [
      'name', 'email', 'team', 'team_role', 'mark', 'mark_basis', 'team_mark', 'level',
      ...(r ? r.criteria.map((x) => `criterion:${x.id}`) : []),
      ...(r ? r.outcomes.map((o) => `outcome:${o.code}`) : []),
      'feedback', 'released_at',
    ];
    const releasedAt = new Date(a.marks_released_at).toISOString();
    const lines = [csvLine(header)];
    for (const p of people) {
      const t = team.get(p.session_id);
      if (!t) continue;
      const im = a.marking.individualMarks && p.team ? indiv.get(`${p.session_id}:${p.user_id}`) : undefined;
      const mark = Number((im ?? t).mark);
      const basis = im ? 'individual' : p.team ? 'team' : 'own run';
      const crit = t.criteria;
      lines.push(csvLine([
        p.name ?? '', p.email, p.team ?? '', p.team ? EXEC_ROLES.find((x) => x.id === parseRole(p.team_role))?.label ?? p.team_role ?? '' : '',
        mark, basis, p.team ? Number(t.mark) : '', r ? levelFor(r, mark)?.label ?? '' : '',
        ...(r ? r.criteria.map((x) => (crit ? crit[x.id] : '')) : []),
        ...(r ? outcomeAttainment(r, crit ?? {}).map((o) => (crit ? o.score : '')) : []),
        (im?.feedback ?? t.feedback) ?? '', releasedAt,
      ]));
    }
    await audit({ organisationId: a.organisation_id, actorUserId: actor.userId, action: 'marks.export', entityType: 'assignment', entityId: a.id, detail: { rows: lines.length - 1 } }, c);
    const slug = a.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'assignment';
    return { csv: lines.join('\n') + '\n', filename: `praxis-released-marks-${slug}.csv` };
  });
}
