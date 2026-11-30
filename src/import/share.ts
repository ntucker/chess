/** What another app shares to the import page (the web app's `share_target`), as the page's address carries it. */
export interface Shared {
  readonly q?: string;
  readonly url?: string;
  readonly text?: string;
}

/**
 * What the import box takes from what was shared: the box's own `q`, else
 * the shared link, else the first link in the shared text (an app often
 * shares "a game on lichess: https://…"), else the text itself, which may be
 * a PGN.
 *
 * ```ts
 * sharedText({ text: 'My game https://lichess.org/q7ZvsdUF' }); // 'https://lichess.org/q7ZvsdUF'
 * ```
 */
export function sharedText({ q, url, text }: Shared): string | undefined {
  return q || url || text?.match(LINK)?.[0] || text || undefined;
}

/** A web address inside other text. */
const LINK = /https?:\/\/\S+/i;
