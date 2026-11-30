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
 * The answer `site` gives at `url`, or a `SiteFailure` saying in one line why
 * there is none.
 *
 * ```ts
 * const response = await siteAnswer('lichess', url, { missing: 'No lichess player by that name.' });
 * ```
 */
export async function siteAnswer(
  site: GameSite,
  url: string,
  { missing, unreachable = `${site} could not be reached.` }: Failures,
  init?: RequestInit,
) {
  const response = await fetch(url, init).catch(() => {
    throw new SiteFailure(unreachable);
  });
  if (!response.ok) {
    throw new SiteFailure(refusal(site, response.status, missing), response.status);
  }
  return response;
}

/** Why `site` answered `status`. */
function refusal(site: GameSite, status: number, missing: string) {
  if (status === 404) return missing;
  if (status === 429) return `${site} asked to wait a minute. Try again then.`;
  return `${site} answered ${status}.`;
}
