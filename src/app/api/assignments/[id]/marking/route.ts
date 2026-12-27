import { route, json, body } from '@/server/http';
import { markingPolicyBody } from '@/server/schemas';
import { assertSameOrigin, requireActor } from '@/server/actor';
import { markingSheet, setMarkingPolicy } from '@/server/marking';

type Ctx = { params: Promise<{ id: string }> };
/** Marking sheet for an assignment (markers only). */
export const GET = route(async (_req: Request, ctx: Ctx) => json(await markingSheet(await requireActor(), (await ctx.params).id)));
/** Marking policy: second marking and the moderation threshold. */
export const PUT = route(async (req: Request, ctx: Ctx) => {
  assertSameOrigin(req);
  return json(await setMarkingPolicy(await requireActor(), (await ctx.params).id, await body(req, markingPolicyBody)));
});
