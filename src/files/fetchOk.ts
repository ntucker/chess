/** A server answered `url` with an error `status`. */
export class HttpError extends Error {
  constructor(
    readonly url: string,
    readonly status: number,
  ) {
    super(`${url}: HTTP ${status}`);
    this.name = 'HttpError';
  }
}

/**
 * Asks the server again, whatever an earlier answer said of how long it lasts. Browsers go by
 * `cache`; Android's `fetch` ignores that and keeps answers too, but goes by the header.
 */
export const FRESH: RequestInit = {
  cache: 'no-cache',
  headers: { 'Cache-Control': 'no-cache' },
};

/**
 * Fetches `url`, rejecting with an HttpError when the server answers with an
 * error status, as well as when the request fails. Uses only the DOM, so
 * workers and web views can use it too. To ask past a cache, pass `FRESH`.
 */
export async function fetchOk(url: string, init?: RequestInit): Promise<Response> {
  const response = await fetch(url, init);
  if (!response.ok) throw new HttpError(url, response.status);
  return response;
}
