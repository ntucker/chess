/** Where the web site is served from (app.config.ts), with no slash at the end: empty at a domain's root. */
export const BASE_PATH = (process.env.EXPO_BASE_URL ?? '').replace(/\/$/, '');

/** The live web site, which Android's links lead to. */
export const LIVE_SITE = 'https://ntucker.github.io/chess';

/** A page's address with its search params, as the router takes it. */
export interface PageHref {
  readonly pathname: string;
  readonly params: Readonly<Record<string, string>>;
}

/**
 * The whole web address of `page`, to share: on the web, this build's own
 * (a pull request's preview has its own); on the phone, the live site's.
 */
export function siteUrl({ pathname, params }: PageHref) {
  return `${appSite()}${pathname}?${new URLSearchParams(params)}`;
}

/** Where the app's pages and the files beside them are: on the web, this build's own site; on the phone, the live one. */
export const appSite = () => (process.env.EXPO_OS === 'web' ? thisSite() : LIVE_SITE);

/** The web build's own site: its origin and base path. */
export const thisSite = () => `${window.location.origin}${BASE_PATH}`;
