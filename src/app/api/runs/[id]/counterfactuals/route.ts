import { route, json, body } from '@/server/http';
import { counterfactualBody } from '@/server/schemas';
import { assertSameOrigin, requireActor } from '@/server/actor';
import { counterfactual } from '@/server/runs';

type Ctx = { params: Promise<{ id: string }> };
export const POST = route(async (req: Request, ctx: Ctx) => {
  assertSameOrigin(req);
  const actor = await requireActor();
  const input = await body(req, counterfactualBody);
  return json(await counterfactual(actor, (await ctx.params).id, input), { status: 201 });
});
