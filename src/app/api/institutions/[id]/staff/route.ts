import { route, json, body } from '@/server/http';
import { assertSameOrigin, requireActor } from '@/server/actor';
import { changeWorkspaceStaff } from '@/server/staff';
import { z } from 'zod';

type Ctx = { params: Promise<{ id: string }> };
const staffBody = z.object({ userId: z.string().uuid(), email: z.string().trim().email().max(254), action: z.enum(['grant', 'revoke']) });
export const POST = route(async (req: Request, ctx: Ctx) => {
  assertSameOrigin(req);
  const actor = await requireActor();
  const id = z.string().uuid().safeParse((await ctx.params).id);
  if (!id.success) return json({ error: { message: 'Workspace not found.' } }, { status: 404 });
  return json(await changeWorkspaceStaff(actor, id.data, await body(req, staffBody)));
});
