import { route, json, body } from '@/server/http';
import { submitBody } from '@/server/schemas';
import { assertSameOrigin, clientMeta, requireActor } from '@/server/actor';
import { submitPeriod } from '@/server/runs';
import { badRequest } from '@/server/errors';

type Ctx = { params: Promise<{ id: string }> };

/**
 * Commit the decisions for the next period. Idempotent: send the same
 * Idempotency-Key (header or body) when retrying; a repeat returns the
 * current state instead of advancing twice.
 */
export const POST = route(async (req: Request, ctx: Ctx) => {
  assertSameOrigin(req);
  const actor = await requireActor();
  const input = await body(req, submitBody);
  const key = req.headers.get('idempotency-key') ?? input.idempotencyKey;
  if (!key || key.length < 8 || key.length > 100) throw badRequest('An Idempotency-Key of 8–100 characters is required.');
  const out = await submitPeriod(actor, (await ctx.params).id, { ...input, idempotencyKey: key }, await clientMeta());
  return json(out, { status: out.replayed ? 200 : 201 });
});
