import { route, json } from '@/server/http';
import { assertSameOrigin, requireActor } from '@/server/actor';
import { closeRound } from '@/server/markets';

type Ctx = { params: Promise<{ id: string }> };
/** Facilitator: clear the current shared-market round, submitting saved drafts for teams that have not committed. */
export const POST = route(async (req: Request, ctx: Ctx) => {
  assertSameOrigin(req);
  return json(await closeRound(await requireActor(), (await ctx.params).id));
});
