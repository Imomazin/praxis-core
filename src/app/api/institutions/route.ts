import { route, json, body } from '@/server/http';
import { institutionBody } from '@/server/schemas';
import { assertSameOrigin, requireActor } from '@/server/actor';
import { createInstitution } from '@/server/cohorts';

export const POST = route(async (req: Request) => {
  assertSameOrigin(req);
  const actor = await requireActor();
  return json(await createInstitution(actor, await body(req, institutionBody)), { status: 201 });
});
