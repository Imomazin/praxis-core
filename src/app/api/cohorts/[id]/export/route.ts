import { route } from '@/server/http';
import { requireActor } from '@/server/actor';
import { exportCohortCsv } from '@/server/cohorts';

type Ctx = { params: Promise<{ id: string }> };
export const GET = route(async (_req: Request, ctx: Ctx) => {
  const csv = await exportCohortCsv(await requireActor(), (await ctx.params).id);
  return new Response(csv, {
    headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename="praxis-cohort-export.csv"', 'cache-control': 'no-store' },
  });
});
