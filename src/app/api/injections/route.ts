import { route, json, body } from '@/server/http';
import { injectionBody } from '@/server/schemas';
import { assertSameOrigin, requireActor } from '@/server/actor';
import { injectEvent } from '@/server/cohorts';

export const POST = route(async (req: Request) => {
  assertSameOrigin(req);
  const actor = await requireActor();
  return json(await injectEvent(actor, await body(req, injectionBody)), { status: 201 });
});
