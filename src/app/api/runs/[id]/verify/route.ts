import { route, json } from '@/server/http';
import { requireActor } from '@/server/actor';
import { verifyRun } from '@/server/runs';

type Ctx = { params: Promise<{ id: string }> };
export const GET = route(async (_req: Request, ctx: Ctx) => json(await verifyRun(await requireActor(), (await ctx.params).id)));
