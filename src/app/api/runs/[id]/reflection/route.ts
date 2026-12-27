import { route, json, body } from '@/server/http';
import { reflectionBody } from '@/server/schemas';
import { assertSameOrigin, requireActor } from '@/server/actor';
import { getReflection, saveReflection } from '@/server/portfolio';

type Ctx = { params: Promise<{ id: string }> };
/** The participant's own contribution record and reflection (team runs). */
export const GET = route(async (_req: Request, ctx: Ctx) => json(await getReflection(await requireActor(), (await ctx.params).id)));
/** Save the reflection without submitting. */
export const PUT = route(async (req: Request, ctx: Ctx) => {
  assertSameOrigin(req);
  return json(await saveReflection(await requireActor(), (await ctx.params).id, await body(req, reflectionBody)));
});
