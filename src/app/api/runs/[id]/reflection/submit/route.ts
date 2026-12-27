import { route, json } from '@/server/http';
import { assertSameOrigin, requireActor } from '@/server/actor';
import { submitReflection } from '@/server/portfolio';

type Ctx = { params: Promise<{ id: string }> };
/** Submit the reflection. Final: it cannot change afterwards. */
export const POST = route(async (req: Request, ctx: Ctx) => {
  assertSameOrigin(req);
  return json(await submitReflection(await requireActor(), (await ctx.params).id));
});
