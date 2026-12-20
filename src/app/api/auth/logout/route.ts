import { cookies } from 'next/headers';
import { route, json } from '@/server/http';
import { destroyAuthSession, SESSION_COOKIE } from '@/server/auth';
import { assertSameOrigin, clearSessionCookie } from '@/server/actor';

export const POST = route(async (req: Request) => {
  assertSameOrigin(req);
  await destroyAuthSession((await cookies()).get(SESSION_COOKIE)?.value);
  await clearSessionCookie();
  return json({ ok: true });
});
