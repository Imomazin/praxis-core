/** Administration of existing, named facilitator accounts within one teaching workspace. */
import 'server-only';
import { one, q, tx } from './db';
import { badRequest, conflict, notFound } from './errors';
import { hasOrgRole, type Actor } from './auth';
import { audit } from './audit';

export async function listWorkspaceStaff(actor: Actor) {
  const ids = actor.memberships.filter(m => !m.isPersonal && m.role === 'admin').map(m => m.organisationId);
  if (!ids.length) return [];
  return q<{ organisation_id: string; user_id: string; email: string; full_name: string | null; administrator: boolean }>(
    `select m.organisation_id, u.id as user_id, u.email, u.full_name,
            exists(select 1 from memberships a join roles ar on ar.id = a.role_id
              where a.user_id = u.id and a.organisation_id = m.organisation_id and ar.key = 'admin') as administrator
      from memberships m join roles r on r.id = m.role_id join users u on u.id = m.user_id
      where m.organisation_id = any($1::uuid[]) and r.key = 'facilitator' and u.is_active
      order by u.full_name, u.email`, [ids]);
}

/** An administrator must match both the account's random ID and its registered email.
 * The account holder shares these details directly with the administrator.
 * No account search or unverified email-only grant is exposed. */
export async function changeWorkspaceStaff(actor: Actor, organisationId: string, input: { userId: string; email: string; action: 'grant' | 'revoke' }) {
  if (!hasOrgRole(actor, organisationId, ['admin'])) throw notFound('Workspace not found.');
  if (actor.userId === input.userId) throw badRequest('You cannot change your own facilitator access.');
  return tx(async (c) => {
    const org = await one('select id from organisations where id = $1 and is_personal = false for update', [organisationId], c);
    if (!org) throw notFound('Workspace not found.');
    // Re-check live administrator membership under the transaction.
    const admin = await one("select 1 from memberships m join roles r on r.id = m.role_id where m.organisation_id = $1 and m.user_id = $2 and r.key = 'admin'", [organisationId, actor.userId], c);
    if (!admin) throw notFound('Workspace not found.');
    const target = await one('select id from users where id = $1 and email = $2 and is_active = true for update', [input.userId, input.email.trim().toLowerCase()], c);
    if (!target) throw notFound('No active account matches both details.');
    const targetAdmin = await one("select 1 from memberships m join roles r on r.id = m.role_id where m.organisation_id = $1 and m.user_id = $2 and r.key = 'admin'", [organisationId, input.userId], c);
    if (targetAdmin) throw conflict('Administrator access is not managed through this form.');
    if (input.action === 'grant') {
      const participant = await one("select 1 from cohort_members where organisation_id = $1 and user_id = $2 and role = 'participant' limit 1", [organisationId, input.userId], c);
      if (participant) throw conflict('A participant in this workspace cannot be appointed as its facilitator.');
      await c.query("insert into memberships (user_id, organisation_id, role_id) select $1, $2, id from roles where key = 'facilitator' on conflict do nothing", [input.userId, organisationId]);
    } else {
      await c.query("delete from memberships m using roles r where m.role_id = r.id and r.key = 'facilitator' and m.organisation_id = $1 and m.user_id = $2", [organisationId, input.userId]);
    }
    await audit({ organisationId, actorUserId: actor.userId, action: `facilitator.${input.action}`, entityType: 'organisation', entityId: organisationId, detail: { userId: input.userId } }, c);
    return { ok: true };
  });
}
