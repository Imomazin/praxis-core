import { route, json, body } from '@/server/http';
import { loginBody } from '@/server/schemas';
import { authenticate, createAuthSession, loadActor } from '@/server/auth';
import { assertSameOrigin, clientMeta, setSessionCookie } from '@/server/actor';

import { assertInstitutionalReady } from '@/server/health';

export const POST = route(async (req: Request) => {
  assertSameOrigin(req);
  await assertInstitutionalReady();
  const { email, password } = await body(req, loginBody);
  const meta = await clientMeta();
  const userId = await authenticate(email, password, meta);
  const { token, expiresAt } = await createAuthSession(userId, meta);
  await setSessionCookie(token, expiresAt);
  return json({ user: await loadActor(userId) });
});
