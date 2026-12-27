import { route, json, body } from '@/server/http';
import { draftBody } from '@/server/schemas';
import { assertSameOrigin, requireActor } from '@/server/actor';
import { saveDraft } from '@/server/runs';

type Ctx = { params: Promise<{ id: string }> };
export const PUT = route(async (req: Request, ctx: Ctx) => {
  assertSameOrigin(req);
  const actor = await requireActor();
  const input = await body(req, draftBody);
  return json(await saveDraft(actor, (await ctx.params).id, input));
});
