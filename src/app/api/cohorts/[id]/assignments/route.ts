import { route, json, body } from '@/server/http';
import { assignmentBody } from '@/server/schemas';
import { assertSameOrigin, requireActor } from '@/server/actor';
import { createAssignment } from '@/server/cohorts';

type Ctx = { params: Promise<{ id: string }> };
export const POST = route(async (req: Request, ctx: Ctx) => {
  assertSameOrigin(req);
  const actor = await requireActor();
  return json(await createAssignment(actor, (await ctx.params).id, await body(req, assignmentBody)), { status: 201 });
});
