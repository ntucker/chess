import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

import { siteAnswer, SiteFailure } from './answer';

const ADDRESS = 'https://lichess.org/api/games/user/erik';
const FAILURES = { missing: 'No lichess player by that name.' };

/** Waits until `signal` aborts, then fails with its reason. */
const untilAborted = (signal: AbortSignal | null | undefined) =>
  new Promise<never>((_, reject) => {
    const fail = () => reject(signal?.reason as Error);
    if (signal?.aborted) fail();
    else signal?.addEventListener('abort', fail);
  });

/**
 * The time limit's signal, which the test ends (`timeUp`) rather than waiting
 * out, and the limit it was given.
 */
let limit: AbortController;
let timeout: jest.SpiedFunction<typeof AbortSignal.timeout>;
const timeUp = () => limit.abort(new DOMException('signal timed out', 'TimeoutError'));

beforeEach(() => {
  limit = new AbortController();
  timeout = jest.spyOn(AbortSignal, 'timeout').mockImplementation(() => limit.signal);
});
afterEach(() => {
  jest.restoreAllMocks();
});

/** An answer of `status`, whose body `text` reads. */
const answer = (status: number, text: () => Promise<string>) =>
  ({ ok: status < 400, status, text }) as Response;

/** A site that answers `status` with `body` at once. */
function answers(status: number, body = '') {
  globalThis.fetch = async () => answer(status, async () => body);
}

describe('siteAnswer', () => {
  it("is the site's answer as text", async () => {
    answers(200, '1. e4 e5');
    await expect(siteAnswer('lichess', ADDRESS, FAILURES)).resolves.toBe('1. e4 e5');
  });

  it('names the app, which lichess refuses an unnamed Android request without', async () => {
    let sent: HeadersInit | undefined;
    globalThis.fetch = async (_url, init) => {
      sent = init?.headers;
      return answer(200, async () => '');
    };
    await siteAnswer('lichess', ADDRESS, FAILURES, { Accept: 'application/x-chess-pgn' });
    expect(sent).toEqual({ 'User-Agent': 'OpeningNight', Accept: 'application/x-chess-pgn' });
  });

  it('says a 404 is missing, and keeps the status', async () => {
    answers(404);
    const failure = siteAnswer('lichess', ADDRESS, FAILURES);
    await expect(failure).rejects.toEqual(new SiteFailure(FAILURES.missing));
    await expect(failure).rejects.toHaveProperty('status', 404);
  });

  it('says a request that fails before any answer is unreachable', async () => {
    globalThis.fetch = async () => {
      throw new TypeError('Network request failed');
    };
    await expect(siteAnswer('lichess', ADDRESS, FAILURES)).rejects.toEqual(
      new SiteFailure('lichess could not be reached.'),
    );
  });

  it('gives up a connection that never completes once the time limit is up', async () => {
    globalThis.fetch = async (_url, init) => untilAborted(init?.signal);
    const failure = siteAnswer('lichess', ADDRESS, FAILURES);
    timeUp();
    await expect(failure).rejects.toEqual(new SiteFailure('lichess could not be reached.'));
    await expect(failure).rejects.toHaveProperty('status', undefined);
    expect(timeout).toHaveBeenCalledWith(30_000);
  });

  it('gives up an answer whose body stops coming, with the failure the site names', async () => {
    globalThis.fetch = async (_url, init) => answer(200, () => untilAborted(init?.signal));
    const failure = siteAnswer('chess.com', ADDRESS, { ...FAILURES, unreachable: 'Not there.' });
    timeUp();
    await expect(failure).rejects.toEqual(new SiteFailure('Not there.'));
  });

  it('gives up an answer the time limit cuts off, though its body ends as if whole', async () => {
    globalThis.fetch = async () =>
      answer(200, async () => {
        timeUp();
        return '1. e4';
      });
    await expect(siteAnswer('lichess', ADDRESS, FAILURES)).rejects.toEqual(
      new SiteFailure('lichess could not be reached.'),
    );
  });
});
