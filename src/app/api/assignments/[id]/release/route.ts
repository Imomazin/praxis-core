import { route, json } from '@/server/http';
import { assertSameOrigin, requireActor } from '@/server/actor';
import { releaseMarks } from '@/server/marking';

type Ctx = { params: Promise<{ id: string }> };
/** Academic approval: release the agreed marks to participants (organisation administrators only). */
export const POST = route(async (req: Request, ctx: Ctx) => {
  assertSameOrigin(req);
  return json(await releaseMarks(await requireActor(), (await ctx.params).id));
});
