import { route, json, body } from '@/server/http';
import { rubricBody } from '@/server/schemas';
import { assertSameOrigin, requireActor } from '@/server/actor';
import { setRubric } from '@/server/marking';

type Ctx = { params: Promise<{ id: string }> };
/** Set or clear the assignment's marking rubric (administrators, before the first mark). */
export const PUT = route(async (req: Request, ctx: Ctx) => {
  assertSameOrigin(req);
  return json(await setRubric(await requireActor(), (await ctx.params).id, (await body(req, rubricBody)).rubric));
});
