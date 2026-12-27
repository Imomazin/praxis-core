import { route, json, body } from '@/server/http';
import { joinBody } from '@/server/schemas';
import { assertSameOrigin, requireActor } from '@/server/actor';
import { joinCohort } from '@/server/cohorts';

export const POST = route(async (req: Request) => {
  assertSameOrigin(req);
  const actor = await requireActor();
  return json(await joinCohort(actor, await body(req, joinBody)));
});
