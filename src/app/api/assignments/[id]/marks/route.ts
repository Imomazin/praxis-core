import { route, json, body } from '@/server/http';
import { markBody } from '@/server/schemas';
import { assertSameOrigin, requireActor } from '@/server/actor';
import { recordMark } from '@/server/marking';

type Ctx = { params: Promise<{ id: string }> };
/** Record a first, second or agreed mark. Marks are never edited. */
export const POST = route(async (req: Request, ctx: Ctx) => {
  assertSameOrigin(req);
  return json(await recordMark(await requireActor(), (await ctx.params).id, await body(req, markBody)), { status: 201 });
});
