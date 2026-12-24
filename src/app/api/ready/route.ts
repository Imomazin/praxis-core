import { route, json } from '@/server/http';
import { health } from '@/server/health';

export const dynamic = 'force-dynamic';

/** Release gate: unlike liveness, returns 503 until institutional prerequisites are met. */
export const GET = route(async () => {
  const h = await health();
  return json(h, { status: h.ready ? 200 : 503 });
});
