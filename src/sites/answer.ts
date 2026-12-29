import type { GameSite } from '@/game/origin';

/**
 * What a failed request to a chess site says, in one line: `missing` when the
 * site answers 404, and `unreachable` when the request gets no answer it can
 * read (by default, that the site could not be reached).
 */
export interface Failures {
  readonly missing: string;
  readonly unreachable?: string;
}

/** A site's refusal, or no answer at all (`status` undefined), said in one line. */
export class SiteFailure extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
  }
}

/**
 * Whether `error` is a site's answer without what was asked (a 404, or a
 * failure of its own), so asking it for something else may still work: not
 * a request it asked to wait on, nor one that got no answer.
 */
export const answeredWithout = (error: unknown) =>
  error instanceof SiteFailure && error.status !== undefined && error.status !== 429;

/**
 * How long a site has to answer, body and all, before its request is given up
 * as unreachable. A browser can wait minutes on a connection that never opens
 * or goes quiet. On Android, REQUESTS in app.config.ts fails such a
 * connection too, but only once it falls silent: this limit is the one that
 * caps a whole game fetch on both. It covers the body, so it leaves room for a
 * slow phone connection that is still bringing a big chess.com month.
 */
const ANSWER_LIMIT = 30 * 1000;

/**
 * Names the app to a site, as Android would name only its HTTP library,
 * okhttp, and lichess answers 404 to okhttp asking for a player's games. A
 * browser names itself.
 */
const APP: Record<string, string> =
  process.env.EXPO_OS === 'web' ? {} : { 'User-Agent': 'OpeningNight' };

/**
 * The answer `site` gives at `url`, as text, or a `SiteFailure` saying in one
 * line why there is none.
 *
 * ```ts
 * const pgn = await siteAnswer('lichess', url, { missing: 'No lichess player by that name.' });
 * ```
 */
export async function siteAnswer(
  site: GameSite,
  url: string,
  { missing, unreachable = `${site} could not be reached.` }: Failures,
  headers?: Record<string, string>,
) {
  const throwUnreachable = (): never => {
    throw new SiteFailure(unreachable);
  };
  const signal = AbortSignal.timeout(ANSWER_LIMIT);
  const response = await fetch(url, {
    headers: { ...APP, ...headers },
    signal,
  }).catch(throwUnreachable);
  if (!response.ok) {
    throw new SiteFailure(refusal(site, response.status, missing), response.status);
  }
  const text = await response.text().catch(throwUnreachable);
  // Android ends a body the limit cuts off as if it were whole.
  return signal.aborted ? throwUnreachable() : text;
}

/** How long a site that answers 429 asks to wait. */
export const RETRY_AFTER_MS = 60_000;

/** Why `site` answered `status`. */
function refusal(site: GameSite, status: number, missing: string) {
  if (status === 404) return missing;
  if (status === 429) return `${site} asked to wait a minute. Try again then.`;
  return `${site} answered ${status}.`;
}
