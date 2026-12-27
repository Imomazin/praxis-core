import { route } from '@/server/http';
import { requireActor } from '@/server/actor';
import { exportReleasedMarksCsv } from '@/server/marking';

type Ctx = { params: Promise<{ id: string }> };
/** Released marks, one row per person (markers only, after release). */
export const GET = route(async (_req: Request, ctx: Ctx) => {
  const { csv, filename } = await exportReleasedMarksCsv(await requireActor(), (await ctx.params).id);
  return new Response(csv, {
    headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="${filename}"`, 'cache-control': 'no-store' },
  });
});
