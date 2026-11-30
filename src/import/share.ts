import { readInput } from './input';

/** What another app shares to the import page (the web app's `share_target`), as the page's address carries it. */
export interface Shared {
  readonly q?: string;
  readonly url?: string;
  readonly text?: string;
}

/**
 * What the import box takes from what was shared: the box's own `q`, else
 * the shared link, else shared text that is a game's PGN (whose tags hold
 * links of their own), else the first link in the shared text (an app often
 * shares "a game on lichess: https://…"), else the text itself.
 *
 * ```ts
 * sharedText({ text: 'My game https://lichess.org/q7ZvsdUF' }); // 'https://lichess.org/q7ZvsdUF'
 * ```
 */
export function sharedText({ q, url, text }: Shared): string | undefined {
  if (q || url) return q || url;
  if (!text) return undefined;
  return readInput(text)?.kind === 'pgn' ? text : (text.match(LINK)?.[0] ?? text);
}

/** A web address inside other text. */
const LINK = /https?:\/\/\S+/i;
