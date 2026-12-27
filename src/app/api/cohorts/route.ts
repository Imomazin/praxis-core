import { route, json, body } from '@/server/http';
import { cohortBody } from '@/server/schemas';
import { assertSameOrigin, requireActor } from '@/server/actor';
import { createCohort, listCohorts } from '@/server/cohorts';

export const GET = route(async () => json(await listCohorts(await requireActor())));
export const POST = route(async (req: Request) => {
  assertSameOrigin(req);
  const actor = await requireActor();
  return json(await createCohort(actor, await body(req, cohortBody)), { status: 201 });
});
