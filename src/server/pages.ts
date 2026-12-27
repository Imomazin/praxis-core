/**
 * Helpers for server-rendered pages: sign-in redirects and mapping domain
 * errors to Next.js not-found / error boundaries without leaking detail.
 */
import 'server-only';
import { notFound, redirect } from 'next/navigation';
import { currentActor } from './actor';
import { HttpError } from './errors';
import { ServiceUnavailable, databaseConfigured } from './db';
import type { Actor } from './auth';

export async function pageActor(next: string): Promise<Actor> {
  const a = await currentActor();
  if (!a) redirect(`/sign-in?next=${encodeURIComponent(next)}`);
  return a;
}

export class PageUnavailable extends Error {}

/** Run a data loader for a page; 404/403 become not-found, 401 a sign-in redirect. */
export async function load<T>(next: string, fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof HttpError) {
      if (e.status === 401) redirect(`/sign-in?next=${encodeURIComponent(next)}`);
      if (e.status === 404 || e.status === 403) notFound();
    }
    if (e instanceof ServiceUnavailable) throw new PageUnavailable('The database is not available right now.');
    throw e;
  }
}

export { databaseConfigured };
