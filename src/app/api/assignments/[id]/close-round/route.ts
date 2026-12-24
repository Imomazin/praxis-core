import { route, json, body } from '@/server/http';
import { assertSameOrigin, requireActor } from '@/server/actor';
import { closeRound } from '@/server/markets';
import { z } from 'zod';

type Ctx = { params: Promise<{ id: string }> };
/** Facilitator: clear the current shared-market round, submitting saved drafts for teams that have not committed. */
export const POST = route(async (req: Request, ctx: Ctx) => {
  assertSameOrigin(req);
  const actor = await requireActor();
  const input = await body(req, z.object({ period: z.number().int().min(1).max(200) }));
  return json(await closeRound(actor, (await ctx.params).id, input.period));
});
