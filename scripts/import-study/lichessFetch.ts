/** How the importer asks lichess (its explorer and its study downloads) for anything. */

/** What the importer calls itself to lichess. */
const USER_AGENT = 'opening-lesson-importer';
/** The waits before asking again after a request fails: about two minutes in all. */
const RETRY_MS = [5_000, 10_000, 20_000, 40_000, 60_000];
/** lichess asks for a full minute's pause after a 429. */
const RATE_LIMIT_WAIT_MS = 60_000;
/** Statuses that say lichess's server failed, not the request: asked again like a network failure. */
const SERVER_FAILURES = new Set([500, 502, 503, 504]);

/**
 * `get` as the importer asks lichess with it: naming itself, as lichess asks
 * API clients to, and asking again after the network or lichess's server
 * fails (`RETRY_MS`) or lichess answers 429 (at least a minute later), since
 * one failure would otherwise stop an import hours long. Once the retries are
 * spent it answers with the last response, or throws the last network failure.
 */
export const lichessFetch =
  (
    get: typeof fetch = fetch,
    sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)),
  ): typeof fetch =>
  async (url, init) => {
    const headers = new Headers(init?.headers);
    headers.set('User-Agent', USER_AGENT);
    for (let failed = 0; ; failed++) {
      // Undefined once the retries are spent: the failure stands.
      let wait: number | undefined = RETRY_MS[failed];
      let failure: string;
      try {
        const response = await get(url, { ...init, headers });
        const limited = response.status === 429;
        if (!(limited || SERVER_FAILURES.has(response.status)) || wait === undefined) {
          return response;
        }
        if (limited) wait = Math.max(wait, RATE_LIMIT_WAIT_MS);
        await response.body?.cancel();
        failure = `answered ${response.status}`;
      } catch (error) {
        if (!isNetworkFailure(error) || wait === undefined) throw error;
        failure = `failed (${String(error)})`;
      }
      console.log(`lichess ${failure} for ${String(url)}; asking again in ${wait / 1000} s`);
      await sleep(wait);
    }
  };

/** Whether `error` is how Node's fetch fails when the network does (its cause names why), not a bad request. */
const isNetworkFailure = (error: unknown) =>
  error instanceof TypeError && error.message === 'fetch failed';
