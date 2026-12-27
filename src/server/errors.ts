/** Errors that map to HTTP responses. Messages are safe to show to users. */
export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
    public code = 'error',
    public detail?: unknown,
  ) {
    super(message);
  }
}
export const badRequest = (m: string, detail?: unknown) => new HttpError(400, m, 'bad_request', detail);
export const unauthorised = (m = 'Please sign in.') => new HttpError(401, m, 'unauthorised');
export const forbidden = (m = 'You do not have access to this.') => new HttpError(403, m, 'forbidden');
export const notFound = (m = 'Not found.') => new HttpError(404, m, 'not_found');
export const conflict = (m: string, detail?: unknown) => new HttpError(409, m, 'conflict', detail);
export const tooMany = (m: string) => new HttpError(429, m, 'rate_limited');
