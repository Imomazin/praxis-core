import { route, json, body } from '@/server/http';
import { previewBody } from '@/server/schemas';
import { assertSameOrigin, requireActor } from '@/server/actor';
import { previewRun } from '@/server/runs';

type Ctx = { params: Promise<{ id: string }> };
export const POST = route(async (req: Request, ctx: Ctx) => {
  assertSameOrigin(req);
  const actor = await requireActor();
  const { decisions } = await body(req, previewBody);
  return json(await previewRun(actor, (await ctx.params).id, decisions));
});
