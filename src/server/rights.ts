/**
 * Server-side decision rights for team runs. See src/engine/roles.ts.
 *
 * - Drafts: a member's save changes only the sections their role owns, applied
 *   to the latest stored draft (sections are disjoint, so concurrent saves by
 *   different roles do not overwrite each other).
 * - Commit: only the chief executive commits; the committed decisions are the
 *   stored draft with the chief executive's own sections from the request, so
 *   no one can change another role's section at commit time either.
 */
import 'server-only';
import type pg from 'pg';
import { q } from './db';
import { forbidden } from './errors';
import type { Actor } from './auth';
import { parseRole, rightsFor, rolesApply, mergeSections, EXEC_ROLES, type Rights } from '@/engine/roles';

export async function rightsOf(actor: Actor | null, run: { lab: string; team_id: string | null }, db?: pg.PoolClient): Promise<(Rights & { team: { role: string; name: string }[] }) | null> {
  if (!run.team_id || !rolesApply(run.lab)) return null;
  const members = await q<{ user_id: string; team_role: string | null; full_name: string | null }>(
    `select m.user_id, m.team_role, u.full_name from cohort_members m join users u on u.id = m.user_id
      where m.team_id = $1 and m.role = 'participant' order by u.full_name`,
    [run.team_id],
    db,
  );
  const held = members.map((m) => parseRole(m.team_role));
  const mine = actor ? parseRole(members.find((m) => m.user_id === actor.userId)?.team_role) : null;
  const team = members.map((m) => ({ role: EXEC_ROLES.find((r) => r.id === parseRole(m.team_role))?.label ?? 'No role', name: m.full_name ?? 'Team member' }));
  return { ...rightsFor(run.lab, mine, held), team };
}

/** Decisions to store for a draft save, or null when rights are not enforced. */
export function draftUnderRights(rights: Rights | null, base: unknown, input: unknown) {
  if (!rights?.enforced) return null;
  if (!rights.sections.length) throw forbidden('You have no executive role in this team, so you cannot change its decisions. Ask your facilitator to assign one.');
  return mergeSections(base, input, rights.sections);
}

/** Decisions to commit, or the request's own when rights are not enforced. */
export function commitUnderRights(rights: Rights | null, base: unknown, input: unknown) {
  if (!rights?.enforced) return input;
  if (!rights.canCommit) throw forbidden('Only the chief executive commits the quarter.');
  return mergeSections(base, input, rights.sections);
}
