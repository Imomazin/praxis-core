import { route, json, body } from '@/server/http';
import { createRunBody } from '@/server/schemas';
import { assertSameOrigin, clientMeta, requireActor } from '@/server/actor';
import { createRun, listRuns } from '@/server/runs';

import { assertInstitutionalReady } from '@/server/health';

export const GET = route(async () => json({ runs: await listRuns(await requireActor()) }));

export const POST = route(async (req: Request) => {
  assertSameOrigin(req);
  await assertInstitutionalReady();
  const actor = await requireActor();
  const input = await body(req, createRunBody);
  const r = await createRun(actor, input, await clientMeta());
  return json(r, { status: r.existing ? 200 : 201 });
});
