import { route, json, body } from '@/server/http';
import { teamsBody } from '@/server/schemas';
import { assertSameOrigin, requireActor } from '@/server/actor';
import { createTeams } from '@/server/cohorts';

type Ctx = { params: Promise<{ id: string }> };
export const POST = route(async (req: Request, ctx: Ctx) => {
  assertSameOrigin(req);
  const actor = await requireActor();
  return json({ teams: await createTeams(actor, (await ctx.params).id, await body(req, teamsBody)) }, { status: 201 });
});
