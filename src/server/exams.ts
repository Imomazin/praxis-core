/**
 * Individual board examinations (gap G-08).
 *
 * - Available to participants of a finished run in an assignment whose
 *   marking policy enables the examination. Each participant (including each
 *   member of a team) gets their own paper on the run's results.
 * - Papers and keys are generated once and stored; keys never leave the
 *   server until the assignment's marks are released.
 * - Submitted attempts are immutable (database trigger). The objective score
 *   is evidence for markers, never a mark: marks still go through first,
 *   second and agreed marking, and release.
 */
import 'server-only';
import type pg from 'pg';
import { one, q, tx } from './db';
import { badRequest, conflict, notFound } from './errors';
import { audit } from './audit';
import type { Actor } from './auth';
import { loadRun } from './runs';
import { getScenarioVersion } from './scenarios';
import { buildBoardExam, scoreExam, type ExamAnswers, type ExamKeyEntry, type ExamPaper, type ExamQuestion } from '@/engine/exam/board-exam';
import type { CoreConfig, CoreState } from '@/engine/core/types';
import type { CapstoneConfig, CapstoneState } from '@/engine/capstone/types';

interface AttemptRow {
  id: string;
  exam_version: string;
  questions: ExamQuestion[];
  keys: Record<string, ExamKeyEntry>;
  answers: ExamAnswers;
  objective_score: string | null;
  started_at: string;
  submitted_at: string | null;
}

const MAX_WRITTEN = 4000;

async function context(actor: Actor, runId: string, db?: pg.PoolClient) {
  const { run, access } = await loadRun(actor, runId, { db });
  if (access !== 'owner' && access !== 'team') throw notFound('Examinations are taken by participants.');
  if (!run.assignment_id) throw notFound('This run is not part of an assignment.');
  const a = await one<{ id: string; organisation_id: string; marking: { exam?: boolean }; marks_released_at: string | null }>(
    'select id, organisation_id, marking, marks_released_at from assignments where id = $1',
    [run.assignment_id],
    db,
  );
  if (!a?.marking?.exam) throw notFound('This assignment has no board examination.');
  if (run.lab !== 'core' && run.lab !== 'capstone') throw notFound('This assignment has no board examination.');
  return { run, a };
}

async function generate(run: Awaited<ReturnType<typeof loadRun>>['run'], userId: string): Promise<ExamPaper> {
  const version = await getScenarioVersion(run.scenario_version_id);
  if (run.lab === 'capstone') {
    const cfg = version.config as CapstoneConfig;
    return buildBoardExam(cfg.enterprise, (run.state as CapstoneState).core.history, `${run.id}:${userId}`);
  }
  return buildBoardExam(version.config as CoreConfig, (run.state as CoreState).history, `${run.id}:${userId}`);
}

function present(row: AttemptRow, released: boolean) {
  const base = {
    version: row.exam_version,
    questions: row.questions,
    answers: row.answers,
    startedAt: new Date(row.started_at).toISOString(),
    submittedAt: row.submitted_at ? new Date(row.submitted_at).toISOString() : null,
  };
  if (!released || !row.submitted_at) return { ...base, review: null };
  const result = scoreExam({ version: row.exam_version, questions: row.questions, keys: row.keys }, row.answers);
  return {
    ...base,
    review: {
      score: result.score,
      correct: result.correct,
      objective: result.objective,
      items: row.questions.map((qq) => {
        const k = row.keys[qq.id];
        return {
          id: qq.id,
          correct: result.perQuestion[qq.id]?.correct ?? null,
          answer: k?.kind === 'numeric' ? k.answer : k?.kind === 'choice' ? (qq.kind === 'choice' ? qq.options.find((o) => o.id === k.answer)?.label ?? k.answer : k.answer) : null,
          explanation: k?.kind === 'written' ? 'Marked by your markers; see the feedback with your mark.' : k?.explanation ?? '',
        };
      }),
    },
  };
}

/** Open (or resume) the participant's own examination. */
export async function getExam(actor: Actor, runId: string) {
  const pre = await context(actor, runId);
  if (pre.run.status === 'active') throw conflict('The board examination opens when the run ends.');
  const existing = await one<AttemptRow>('select id, exam_version, questions, keys, answers, objective_score, started_at, submitted_at from exam_attempts where session_id = $1 and user_id = $2', [pre.run.id, actor.userId]);
  if (existing) return present(existing, Boolean(pre.a.marks_released_at));
  if (pre.a.marks_released_at) throw conflict('Marks for this assignment have been released; the examination is closed.');
  const paper = await generate(pre.run, actor.userId);
  return tx(async (c) => {
    await c.query(
      `insert into exam_attempts (organisation_id, assignment_id, session_id, user_id, exam_version, questions, keys)
       values ($1,$2,$3,$4,$5,$6,$7) on conflict (session_id, user_id) do nothing`,
      [pre.a.organisation_id, pre.a.id, pre.run.id, actor.userId, paper.version, JSON.stringify(paper.questions), JSON.stringify(paper.keys)],
    );
    const row = (await one<AttemptRow>('select id, exam_version, questions, keys, answers, objective_score, started_at, submitted_at from exam_attempts where session_id = $1 and user_id = $2', [pre.run.id, actor.userId], c))!;
    await audit({ organisationId: pre.a.organisation_id, actorUserId: actor.userId, action: 'exam.start', entityType: 'sim_session', entityId: pre.run.id, detail: { assignmentId: pre.a.id } }, c);
    return present(row, false);
  });
}

function cleanAnswers(questions: ExamQuestion[], input: Record<string, unknown>): ExamAnswers {
  const out: ExamAnswers = {};
  for (const qq of questions) {
    const v = input[qq.id];
    if (v === undefined || v === null || v === '') continue;
    if (qq.kind === 'choice') {
      if (typeof v !== 'string' || !qq.options.some((o) => o.id === v)) throw badRequest(`Choose one of the options for “${qq.prompt}”.`);
      out[qq.id] = v;
    } else if (qq.kind === 'numeric') {
      if (typeof v !== 'string' && typeof v !== 'number') throw badRequest('Answers must be numbers or text.');
      out[qq.id] = typeof v === 'string' ? v.slice(0, 40) : v;
    } else {
      if (typeof v !== 'string') throw badRequest('Written answers must be text.');
      if (v.length > MAX_WRITTEN) throw badRequest(`Written answers are limited to ${MAX_WRITTEN} characters.`);
      out[qq.id] = v;
    }
  }
  return out;
}

async function lockedAttempt(actor: Actor, runId: string, c: pg.PoolClient) {
  const pre = await context(actor, runId, c);
  const row = await one<AttemptRow>('select id, exam_version, questions, keys, answers, objective_score, started_at, submitted_at from exam_attempts where session_id = $1 and user_id = $2 for update', [pre.run.id, actor.userId], c);
  if (!row) throw conflict('Open the examination first.');
  if (row.submitted_at) throw conflict('This examination has been submitted and can no longer change.');
  const released = await one<{ r: string | null }>('select marks_released_at as r from assignments where id = $1', [pre.a.id], c);
  if (released?.r) throw conflict('Marks for this assignment have been released; the examination is closed.');
  return { ...pre, row };
}

export async function saveExamAnswers(actor: Actor, runId: string, answers: Record<string, unknown>) {
  return tx(async (c) => {
    const { row } = await lockedAttempt(actor, runId, c);
    const clean = cleanAnswers(row.questions, answers);
    await c.query('update exam_attempts set answers = $2, updated_at = now() where id = $1', [row.id, JSON.stringify(clean)]);
    return { saved: true, answers: clean };
  });
}

export async function submitExam(actor: Actor, runId: string, answers: Record<string, unknown>) {
  return tx(async (c) => {
    const { row, a, run } = await lockedAttempt(actor, runId, c);
    const clean = cleanAnswers(row.questions, answers);
    const result = scoreExam({ version: row.exam_version, questions: row.questions, keys: row.keys }, clean);
    await c.query('update exam_attempts set answers = $2, objective_score = $3, submitted_at = now(), updated_at = now() where id = $1', [row.id, JSON.stringify(clean), result.score]);
    // The audit log records the submission, not the score.
    await audit({ organisationId: a.organisation_id, actorUserId: actor.userId, action: 'exam.submit', entityType: 'sim_session', entityId: run.id, detail: { assignmentId: a.id } }, c);
    return { submitted: true };
  });
}

/** Evidence for markers: every attempt in an assignment. Callers must already have checked marker access. */
export async function examEvidence(assignmentId: string, db?: pg.PoolClient) {
  const rows = await q<{ session_id: string; name: string | null; questions: ExamQuestion[]; answers: ExamAnswers; objective_score: string | null; submitted_at: string | null }>(
    `select e.session_id, u.full_name as name, e.questions, e.answers, e.objective_score, e.submitted_at
       from exam_attempts e left join users u on u.id = e.user_id where e.assignment_id = $1 order by u.full_name`,
    [assignmentId],
    db,
  );
  return rows.map((r) => ({
    sessionId: r.session_id,
    participant: r.name ?? 'Former participant',
    submittedAt: r.submitted_at ? new Date(r.submitted_at).toISOString() : null,
    objectiveScore: r.objective_score === null ? null : Number(r.objective_score),
    written: r.questions.filter((qq) => qq.kind === 'written').map((qq) => ({ id: qq.id, prompt: qq.prompt, answer: r.submitted_at ? String(r.answers[qq.id] ?? '') : null })),
  }));
}

/** Whether a participant's run offers an examination, for linking from the debrief. */
export async function examAvailable(assignmentId: string | null): Promise<boolean> {
  if (!assignmentId) return false;
  const a = await one<{ exam: boolean | null }>("select (marking->>'exam')::boolean as exam from assignments where id = $1", [assignmentId]);
  return Boolean(a?.exam);
}
