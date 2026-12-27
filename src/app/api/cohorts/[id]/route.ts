import { route, json } from '@/server/http';
import { requireActor } from '@/server/actor';
import { cohortDetail } from '@/server/cohorts';

type Ctx = { params: Promise<{ id: string }> };
export const GET = route(async (_req: Request, ctx: Ctx) => json(await cohortDetail(await requireActor(), (await ctx.params).id)));
