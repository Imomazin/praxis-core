import { route, json, body } from '@/server/http';
import { examAnswersBody } from '@/server/schemas';
import { assertSameOrigin, requireActor } from '@/server/actor';
import { getExam, saveExamAnswers } from '@/server/exams';

type Ctx = { params: Promise<{ id: string }> };
/** Open or resume the participant's own board examination. Answer keys are returned only after marks are released. */
export const GET = route(async (_req: Request, ctx: Ctx) => json(await getExam(await requireActor(), (await ctx.params).id)));
/** Save answers without submitting. */
export const PUT = route(async (req: Request, ctx: Ctx) => {
  assertSameOrigin(req);
  return json(await saveExamAnswers(await requireActor(), (await ctx.params).id, (await body(req, examAnswersBody)).answers));
});
