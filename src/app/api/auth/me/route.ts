import { route, json } from '@/server/http';
import { currentActor } from '@/server/actor';

export const GET = route(async () => json({ user: await currentActor() }));
