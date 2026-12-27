/**
 * Contribution and evidence portfolio for team runs (gap G-10).
 *
 * - Contributions: the server records, per member and quarter, which decision
 *   sections they changed in the shared draft and who committed. It is an
 *   activity record for markers, not a measure of quality: it says nothing
 *   about thinking done away from the keyboard, and the interface says so.
 * - Reflections: each member writes an individual account of their own
 *   contribution and learning after the run. Submitted reflections are frozen
 *   (database trigger); unsubmitted ones close when marks are released.
 * - No peer ratings, no automated judgement, no inference about personality.
 */
import 'server-only';
import type pg from 'pg';
import { one, q, tx } from './db';
import { badRequest, conflict, notFound } from './errors';
import { audit } from './audit';
import type { Actor } from './auth';
import { isParticipant, loadRun } from './runs';
import { sectionLabel } from './contributions';
import { EXEC_ROLES, parseRole } from '@/engine/roles';

export interface MemberEvidence {
  userId: string | null;
  name: string;
  role: string | null;
  quarters: { period: number; sections: string[]; saves: number; committed: boolean }[];
  reflection: { contribution: string; learning: string; submittedAt: string | null } | null;
}

/** Contribution record and submitted reflections for a team run's members (markers only; caller checks). */
export async function teamEvidence(sessionIds: string[], db?: pg.PoolClient): Promise<Map<string, MemberEvidence[]>> {
  const out = new Map<string, MemberEvidence[]>();
  if (!sessionIds.length) return out;
  const members = await q<{ session_id: string; user_id: string; name: string | null; team_role: string | null }>(
    `select s.id as session_id, m.user_id, u.full_name as name, m.team_role
       from sim_sessions s join cohort_members m on m.team_id = s.team_id and m.role = 'participant' join users u on u.id = m.user_id
      where s.id = any($1::uuid[]) order by u.full_name`,
    [sessionIds], db,
  );
  const contrib = await q<{ session_id: string; user_id: string | null; period: number; action: string; sections: string[]; saves: number }>(
    'select session_id, user_id, period, action, sections, saves from sim_contributions where session_id = any($1::uuid[]) order by period',
    [sessionIds], db,
  );
  // Markers see reflections only once submitted.
  const refl = await q<{ session_id: string; user_id: string | null; contribution: string; learning: string; submitted_at: string }>(
    'select session_id, user_id, contribution, learning, submitted_at::text from sim_reflections where session_id = any($1::uuid[]) and submitted_at is not null',
    [sessionIds], db,
  );
  for (const id of sessionIds) {
    const ms = members.filter((m) => m.session_id === id);
    out.set(
      id,
      ms.map((m) => {
        const mine = contrib.filter((x) => x.session_id === id && x.user_id === m.user_id);
        const periods = [...new Set(mine.map((x) => x.period))].sort((a, b) => a - b);
        const r = refl.find((x) => x.session_id === id && x.user_id === m.user_id);
        return {
          userId: m.user_id,
          name: m.name ?? 'Team member',
          role: EXEC_ROLES.find((r) => r.id === parseRole(m.team_role))?.label ?? m.team_role,
          quarters: periods.map((p) => {
            const d = mine.find((x) => x.period === p && x.action === 'draft');
            return { period: p, sections: (d?.sections ?? []).map(sectionLabel), saves: d?.saves ?? 0, committed: mine.some((x) => x.period === p && x.action === 'commit') };
          }),
          reflection: r ? { contribution: r.contribution, learning: r.learning, submittedAt: new Date(r.submitted_at).toISOString() } : null,
        };
      }),
    );
  }
  return out;
}

// ---------------------------------------------------------------------------
// Participant: own record and reflection
// ---------------------------------------------------------------------------

async function context(actor: Actor, runId: string, db?: pg.PoolClient) {
  const { run, access } = await loadRun(actor, runId, db ? { lock: true, db } : {});
  if (!isParticipant(access)) throw notFound('Run not found.');
  if (!run.team_id) throw notFound('Reflections are for team runs.');
  const a = run.assignment_id ? await one<{ marks_released_at: string | null }>('select marks_released_at from assignments where id = $1', [run.assignment_id], db) : null;
  return { run, released: Boolean(a?.marks_released_at) };
}

export async function getReflection(actor: Actor, runId: string) {
  const { run, released } = await context(actor, runId);
  const mine = await q<{ period: number; action: string; sections: string[]; saves: number }>(
    'select period, action, sections, saves from sim_contributions where session_id = $1 and user_id = $2 order by period',
    [run.id, actor.userId],
  );
  const periods = [...new Set(mine.map((x) => x.period))].sort((a, b) => a - b);
  const r = await one<{ contribution: string; learning: string; updated_at: string; submitted_at: string | null }>(
    'select contribution, learning, updated_at::text, submitted_at::text from sim_reflections where session_id = $1 and user_id = $2',
    [run.id, actor.userId],
  );
  return {
    runId: run.id,
    title: run.title,
    finished: run.status !== 'active',
    released,
    quarters: periods.map((p) => {
      const d = mine.find((x) => x.period === p && x.action === 'draft');
      return { period: p, sections: (d?.sections ?? []).map(sectionLabel), saves: d?.saves ?? 0, committed: mine.some((x) => x.period === p && x.action === 'commit') };
    }),
    reflection: r ? { contribution: r.contribution, learning: r.learning, updatedAt: new Date(r.updated_at).toISOString(), submittedAt: r.submitted_at ? new Date(r.submitted_at).toISOString() : null } : null,
  };
}

async function writable(actor: Actor, runId: string, c: pg.PoolClient) {
  const { run, released } = await context(actor, runId, c);
  if (run.status === 'active') throw conflict('Reflections open when the run has finished.');
  if (released) throw conflict('Marks have been released; reflections are closed.');
  const r = await one<{ submitted_at: string | null }>('select submitted_at from sim_reflections where session_id = $1 and user_id = $2 for update', [run.id, actor.userId], c);
  if (r?.submitted_at) throw conflict('You have submitted your reflection; it can no longer change.');
  return run;
}

export async function saveReflection(actor: Actor, runId: string, input: { contribution: string; learning: string }) {
  return tx(async (c) => {
    const run = await writable(actor, runId, c);
    await c.query(
      `insert into sim_reflections (organisation_id, session_id, user_id, contribution, learning) values ($1,$2,$3,$4,$5)
       on conflict (session_id, user_id) do update set contribution = excluded.contribution, learning = excluded.learning, updated_at = now()`,
      [run.organisation_id, run.id, actor.userId, input.contribution, input.learning],
    );
    return { ok: true };
  });
}

export async function submitReflection(actor: Actor, runId: string) {
  return tx(async (c) => {
    const run = await writable(actor, runId, c);
    const r = await one<{ contribution: string }>('select contribution from sim_reflections where session_id = $1 and user_id = $2', [run.id, actor.userId], c);
    if (!r || !r.contribution.trim()) throw badRequest('Describe your contribution before submitting.');
    await c.query('update sim_reflections set submitted_at = now() where session_id = $1 and user_id = $2', [run.id, actor.userId]);
    await audit({ organisationId: run.organisation_id, actorUserId: actor.userId, action: 'reflection.submit', entityType: 'sim_session', entityId: run.id, detail: {} }, c);
    return { ok: true };
  });
}
