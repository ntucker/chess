/** How the importer asks lichess (its explorer and its study downloads) for anything. */

import { RETRY_AFTER_MS } from '@/lichess/explorer';

/** What the importer calls itself to lichess. */
const USER_AGENT = 'opening-lesson-importer';
/** The waits before asking again after the network or lichess's server fails a request: about two minutes in all. */
const RETRY_MS = [5_000, 10_000, 20_000, 40_000, 60_000];
/** Statuses that say lichess's server failed, not the request: asked again like a network failure. */
const SERVER_FAILURES = new Set([500, 502, 503, 504]);

interface Options {
  readonly fetch?: typeof fetch;
  readonly sleep?: (ms: number) => Promise<void>;
  /** Answer with a 429 rather than ask again: for a caller that pauses every request on one itself (`pacedExplorer`). */
  readonly answer429?: boolean;
}

/**
 * `fetch` as the importer asks lichess with it: naming itself, as lichess asks
 * API clients to, and asking again after the network or lichess's server
 * fails (`RETRY_MS`) or lichess answers 429 (`RETRY_AFTER_MS` later), since one
 * failure would otherwise stop an import hours long. Once `RETRY_MS.length`
 * retries are spent it answers with the last response, or throws the last
 * network failure.
 */
export const lichessFetch =
  ({
    // Looked up when it asks, as in `pacedExplorer`, so a fetch set after this module loads is the one used.
    fetch: get = (url, init) => fetch(url, init),
    sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    answer429 = false,
  }: Options = {}): typeof fetch =>
  async (url, init) => {
    const headers = new Headers(init?.headers);
    headers.set('User-Agent', USER_AGENT);
    for (let retries = 0; ; retries++) {
      const spent = retries === RETRY_MS.length;
      let wait: number;
      let failure: string;
      try {
        const response = await get(url, { ...init, headers });
        const limited = response.status === 429;
        const retried = limited ? !answer429 : SERVER_FAILURES.has(response.status);
        if (spent || !retried) {
          if (limited) console.log(`lichess answered 429 for ${String(url)}`);
          return response;
        }
        await response.body?.cancel();
        wait = limited ? RETRY_AFTER_MS : RETRY_MS[retries];
        failure = `answered ${response.status}`;
      } catch (error) {
        if (spent || !isNetworkFailure(error)) throw error;
        wait = RETRY_MS[retries];
        failure = `failed (${String(error)})`;
      }
      console.log(`lichess ${failure} for ${String(url)}; asking again in ${wait / 1000} s`);
      await sleep(wait);
    }
  };

/** Whether `error` is how Node's fetch fails when the network does (its cause names why), not a bad request. */
const isNetworkFailure = (error: unknown) =>
  error instanceof TypeError && error.message === 'fetch failed';
