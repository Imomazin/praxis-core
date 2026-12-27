import { route, json } from '@/server/http';
import { health } from '@/server/health';

export const dynamic = 'force-dynamic';

/** Liveness plus an honest database status. Reveals no configuration values. */
export const GET = route(async () => {
  const h = await health();
  return json(h, { status: h.database === 'unreachable' ? 503 : 200 });
});
