/** Browser-side API client with structured errors and retry-safe submission. */
export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public code?: string,
    public detail?: unknown,
  ) {
    super(message);
  }
}

export async function api<T>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const { json, headers, ...rest } = init;
  let res: Response;
  try {
    res = await fetch(path, {
      ...rest,
      headers: { ...(json !== undefined ? { 'content-type': 'application/json' } : {}), ...(headers ?? {}) },
      body: json !== undefined ? JSON.stringify(json) : rest.body,
      credentials: 'same-origin',
    });
  } catch {
    throw new ApiError(0, 'Could not reach PRAXIS. Check your connection; nothing was lost, and you can try again.');
  }
  const text = await res.text();
  let data: { error?: { message?: string; code?: string; detail?: unknown } } | null = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    if (!res.ok) throw new ApiError(res.status, `The server returned an unexpected response (${res.status}). Please try again.`);
  }
  if (!res.ok) {
    const e = data?.error;
    throw new ApiError(res.status, e?.message ?? `Request failed (${res.status}).`, e?.code, e?.detail);
  }
  return data as T;
}

/** Stable per-attempt key so a retried submission is applied at most once. */
export function newIdempotencyKey(runId: string, period: number): string {
  const rand = typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return `${runId.slice(0, 8)}-p${period}-${rand}`;
}
