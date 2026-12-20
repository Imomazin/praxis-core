import { route, json } from '@/server/http';
import { CATALOGUE } from '@/engine/registry';

/** Public scenario catalogue (metadata only; configurations stay server-side). */
export const GET = route(async () => json({ scenarios: CATALOGUE.map((e) => ({ ...e.meta, lab: e.lab })) }));
