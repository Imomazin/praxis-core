import { route, json, body } from '@/server/http';
import { registerBody } from '@/server/schemas';
import { registerUser, createAuthSession, loadActor } from '@/server/auth';
import { assertSameOrigin, clientMeta, setSessionCookie } from '@/server/actor';

import { assertInstitutionalReady } from '@/server/health';

export const POST = route(async (req: Request) => {
  assertSameOrigin(req);
  await assertInstitutionalReady();
  const input = await body(req, registerBody);
  const meta = await clientMeta();
  const { userId } = await registerUser(input, meta);
  const { token, expiresAt } = await createAuthSession(userId, meta);
  await setSessionCookie(token, expiresAt);
  return json({ user: await loadActor(userId) }, { status: 201 });
});
