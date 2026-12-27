/**
 * Route-handler helpers: uniform JSON errors, schema validation and no
 * leakage of internal error details to clients.
 */
import 'server-only';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { HttpError, badRequest } from './errors';
import { ServiceUnavailable } from './db';

export function json(data: unknown, init?: ResponseInit) {
  return NextResponse.json(data, { ...init, headers: { 'cache-control': 'no-store', ...(init?.headers ?? {}) } });
}

export function errorResponse(e: unknown) {
  if (e instanceof HttpError) return json({ error: { code: e.code, message: e.message, detail: e.detail } }, { status: e.status });
  if (e instanceof ServiceUnavailable) return json({ error: { code: 'unavailable', message: e.message } }, { status: 503 });
  console.error('[praxis] unhandled error', e);
  return json({ error: { code: 'internal', message: 'Something went wrong on our side. The error has been logged.' } }, { status: 500 });
}

export function route<A extends unknown[]>(fn: (...args: A) => Promise<Response>) {
  return async (...args: A): Promise<Response> => {
    try {
      return await fn(...args);
    } catch (e) {
      return errorResponse(e);
    }
  };
}

export async function body<T extends z.ZodType>(req: Request, schema: T): Promise<z.infer<T>> {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    throw badRequest('Request body must be JSON.');
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) throw badRequest('Request failed validation.', parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })));
  return parsed.data;
}
