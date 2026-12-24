import { FULL_CATALOGUE } from '@/server/catalogue';
import { route, json } from '@/server/http';


/** Public scenario catalogue (metadata only; configurations and facilitator notes stay server-side). */
export const GET = route(async () => json({ scenarios: FULL_CATALOGUE.map(({ meta: { instructorNotes: _n, ...meta }, lab }) => ({ ...meta, lab })) }));
