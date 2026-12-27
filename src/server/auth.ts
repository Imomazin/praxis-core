/**
 * Authentication (server only).
 *
 * Carries forward the approach of the original Praxis implementation
 * (legacy/lib/auth.js): bcrypt password hashes, a random 32-byte session
 * token in an HttpOnly cookie, and only an HMAC of the token stored in the
 * database, so a leaked auth_sessions row cannot be replayed as a cookie.
 *
 * Added: login throttling, a personal workspace per user, institution
 * memberships resolved per request, and audit records.
 */
import 'server-only';
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import type pg from 'pg';
import { one, q, tx } from './db';
import { badRequest, conflict, tooMany, unauthorised } from './errors';
import { audit } from './audit';

const BCRYPT_ROUNDS = 12;
export const SESSION_COOKIE = 'praxis_session';
export const SESSION_TTL_DAYS = 14;
const MAX_FAILURES = 8;
const FAILURE_WINDOW_MINUTES = 15;

export type OrgRole = 'admin' | 'facilitator' | 'participant' | 'researcher';

export interface Actor {
  userId: string;
  email: string;
  fullName: string | null;
  personalOrgId: string | null;
  memberships: { organisationId: string; organisationName: string; role: OrgRole; isPersonal: boolean }[];
}

export function deriveTokenHash(rawToken: string): string {
  const secret = process.env.SESSION_SECRET;
  if (secret) return crypto.createHmac('sha256', secret).update(rawToken).digest('hex');
  if (process.env.NODE_ENV === 'production') {
    throw new Error('SESSION_SECRET must be set in production.');
  }
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export const hashPassword = (plain: string) => bcrypt.hash(plain, BCRYPT_ROUNDS);
export const verifyPassword = (plain: string, hash: string) => bcrypt.compare(plain, hash);

let dummy: Promise<string> | null = null;
const dummyHash = () => (dummy ??= hashPassword(crypto.randomBytes(16).toString('hex')));

const normaliseEmail = (e: string) => e.trim().toLowerCase();
const attemptKey = (email: string) => crypto.createHash('sha256').update(`login:${normaliseEmail(email)}`).digest('hex');

export function validatePassword(pw: string) {
  if (pw.length < 10) throw badRequest('Use a password of at least 10 characters.');
  if (pw.length > 200) throw badRequest('Password is too long.');
}

/** Create a user with a personal workspace. */
export async function registerUser(input: { email: string; password: string; fullName: string }, meta: { ip?: string } = {}): Promise<{ userId: string }> {
  const email = normaliseEmail(input.email);
  validatePassword(input.password);
  const hash = await hashPassword(input.password);
  return tx(async (c) => {
    const exists = await one('select 1 from users where email = $1', [email], c);
    if (exists) throw conflict('An account with that email already exists. Sign in instead.');
    const org = await one<{ id: string }>(
      `insert into organisations (name, slug, kind, is_personal) values ($1, null, 'personal', true) returning id`,
      [`${input.fullName.trim() || email}’s workspace`],
      c,
    );
    const user = await one<{ id: string }>(
      `insert into users (organisation_id, email, password_hash, full_name) values ($1, $2, $3, $4) returning id`,
      [org!.id, email, hash, input.fullName.trim() || null],
      c,
    );
    await c.query(
      `insert into memberships (user_id, organisation_id, role_id) select $1, $2, id from roles where key = 'admin'`,
      [user!.id, org!.id],
    );
    await audit({ organisationId: org!.id, actorUserId: user!.id, action: 'user.register', entityType: 'user', entityId: user!.id, ip: meta.ip }, c);
    return { userId: user!.id };
  });
}

/** Verify credentials with throttling. Returns the user id or throws. */
export async function authenticate(emailRaw: string, password: string, meta: { ip?: string } = {}): Promise<string> {
  const email = normaliseEmail(emailRaw);
  const key = attemptKey(email);
  const recent = await one<{ n: string }>(
    `select count(*)::text as n from auth_attempts where key_hash = $1 and succeeded = false and created_at > now() - ($2 || ' minutes')::interval`,
    [key, String(FAILURE_WINDOW_MINUTES)],
  );
  if (Number(recent?.n ?? 0) >= MAX_FAILURES) {
    throw tooMany(`Too many failed sign-in attempts. Try again in ${FAILURE_WINDOW_MINUTES} minutes.`);
  }
  const user = await one<{ id: string; password_hash: string; is_active: boolean; organisation_id: string | null }>(
    'select id, password_hash, is_active, organisation_id from users where email = $1',
    [email],
  );
  // Compare against a dummy hash when the user does not exist, so response
  // time does not reveal which emails are registered.
  const ok = await verifyPassword(password, user?.password_hash ?? (await dummyHash()));
  await q('insert into auth_attempts (key_hash, succeeded) values ($1, $2)', [key, Boolean(user && ok && user.is_active)]);
  if (!user || !ok || !user.is_active) {
    throw unauthorised('Email or password is incorrect.');
  }
  await q('update users set last_login_at = now() where id = $1', [user.id]);
  await audit({ organisationId: user.organisation_id, actorUserId: user.id, action: 'user.login', entityType: 'user', entityId: user.id, ip: meta.ip });
  return user.id;
}

export async function createAuthSession(userId: string, meta: { userAgent?: string; ip?: string } = {}): Promise<{ token: string; expiresAt: Date }> {
  const token = crypto.randomBytes(32).toString('hex');
  const expiresAt = new Date(Date.now() + SESSION_TTL_DAYS * 86_400_000);
  await q(`insert into auth_sessions (user_id, token_hash, user_agent, ip, expires_at) values ($1, $2, $3, $4, $5)`, [
    userId,
    deriveTokenHash(token),
    (meta.userAgent ?? '').slice(0, 500),
    (meta.ip ?? '').slice(0, 100),
    expiresAt.toISOString(),
  ]);
  return { token, expiresAt };
}

export async function destroyAuthSession(token: string | undefined) {
  if (!token) return;
  await q('delete from auth_sessions where token_hash = $1', [deriveTokenHash(token)]);
}

export async function loadActor(userId: string, db?: pg.PoolClient): Promise<Actor | null> {
  const u = await one<{ id: string; email: string; full_name: string | null; organisation_id: string | null; is_active: boolean }>(
    'select id, email, full_name, organisation_id, is_active from users where id = $1',
    [userId],
    db,
  );
  if (!u || !u.is_active) return null;
  const ms = await q<{ organisation_id: string; name: string; role: OrgRole; is_personal: boolean }>(
    `select m.organisation_id, o.name, r.key as role, o.is_personal
       from memberships m join roles r on r.id = m.role_id join organisations o on o.id = m.organisation_id
      where m.user_id = $1 order by o.is_personal desc, o.name`,
    [userId],
    db,
  );
  return {
    userId: u.id,
    email: u.email,
    fullName: u.full_name,
    personalOrgId: u.organisation_id,
    memberships: ms.map((m) => ({ organisationId: m.organisation_id, organisationName: m.name, role: m.role, isPersonal: m.is_personal })),
  };
}

export async function actorFromToken(token: string | undefined): Promise<Actor | null> {
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return null;
  const row = await one<{ user_id: string }>(
    `select s.user_id from auth_sessions s join users u on u.id = s.user_id
      where s.token_hash = $1 and s.expires_at > now() and u.is_active = true limit 1`,
    [deriveTokenHash(token)],
  );
  return row ? loadActor(row.user_id) : null;
}

export function hasOrgRole(actor: Actor, organisationId: string, roles: OrgRole[]): boolean {
  return actor.memberships.some((m) => m.organisationId === organisationId && roles.includes(m.role));
}
