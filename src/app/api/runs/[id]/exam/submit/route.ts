import { route, json, body } from '@/server/http';
import { examAnswersBody } from '@/server/schemas';
import { assertSameOrigin, requireActor } from '@/server/actor';
import { submitExam } from '@/server/exams';

type Ctx = { params: Promise<{ id: string }> };
/** Submit the examination. Final: the attempt cannot change afterwards. */
export const POST = route(async (req: Request, ctx: Ctx) => {
  assertSameOrigin(req);
  return json(await submitExam(await requireActor(), (await ctx.params).id, (await body(req, examAnswersBody)).answers));
});
