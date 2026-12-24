/**
 * Request-scoped identity for route handlers and server components.
 */
import 'server-only';
import { cookies, headers } from 'next/headers';
import { actorFromToken, SESSION_COOKIE, type Actor } from './auth';
import { databaseConfigured } from './db';
import { forbidden, unauthorised } from './errors';

export async function currentActor(): Promise<Actor | null> {
  // Read the request cookie first so every page that shows identity renders per request,
  // whether or not a database was configured at build time.
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!databaseConfigured() || !token) return null;
  try {
    return await actorFromToken(token);
  } catch (e) {
    console.error('[praxis] session lookup failed', e);
    return null;
  }
}

export async function requireActor(): Promise<Actor> {
  const a = await currentActor();
  if (!a) throw unauthorised();
  return a;
}

export async function setSessionCookie(token: string, expiresAt: Date) {
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    expires: expiresAt,
  });
}

export async function clearSessionCookie() {
  (await cookies()).delete(SESSION_COOKIE);
}

export async function clientMeta(): Promise<{ ip?: string; userAgent?: string }> {
  const h = await headers();
  return { ip: h.get('x-forwarded-for')?.split(',')[0]?.trim() || undefined, userAgent: h.get('user-agent') ?? undefined };
}

/**
 * Defence in depth against cross-site request forgery for state-changing
 * requests (the session cookie is also SameSite=Lax): the Origin header, when
 * present, must match the host serving the request.
 */
export function assertSameOrigin(req: Request) {
  const origin = req.headers.get('origin');
  if (!origin) return;
  const host = req.headers.get('x-forwarded-host') ?? req.headers.get('host');
  try {
    if (new URL(origin).host !== host) throw forbidden('Cross-site request refused.');
  } catch (e) {
    if (e instanceof Error && 'status' in e) throw e;
    throw forbidden('Cross-site request refused.');
  }
}
