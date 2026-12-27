import { route, json, body } from '@/server/http';
import { teamMemberBody } from '@/server/schemas';
import { assertSameOrigin, requireActor } from '@/server/actor';
import { assignTeam } from '@/server/cohorts';

type Ctx = { params: Promise<{ id: string }> };
export const PUT = route(async (req: Request, ctx: Ctx) => {
  assertSameOrigin(req);
  const actor = await requireActor();
  return json(await assignTeam(actor, (await ctx.params).id, await body(req, teamMemberBody)));
});
