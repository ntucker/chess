import type { Mood } from '@/game/ending';
import type { Color } from '@/game/replay';
import { onDomain } from '@/lesson/lesson';

/** Who played each side of a game played elsewhere, by colour, as far as the game says. */
export type Players = Partial<Readonly<Record<Color, string>>>;

/** How a game played elsewhere ended, as PGN writes it: White won, Black won, or a draw. */
export type PgnResult = '1-0' | '0-1' | '1/2-1/2';

/** `text` as a PGN result, if it is one ("*", an unfinished game's, isn't). */
export const pgnResult = (text?: string): PgnResult | undefined =>
  text === '1-0' || text === '0-1' || text === '1/2-1/2' ? text : undefined;

/** How a game that ended went for `side`, in the words of a game's ending (`Mood`). */
export function sideMood(result: PgnResult, side: Color): Mood {
  if (result === '1/2-1/2') return 'drawn';
  return result === (side === 'white' ? '1-0' : '0-1') ? 'won' : 'lost';
}

/** The sites whose game pages the review links to. */
export type GameSite = 'lichess' | 'chess.com';

/** A game's page on lichess or chess.com (`gameLink`). */
export interface GameLinkTarget {
  readonly url: string;
  readonly site: GameSite;
}

/** Each site's domain, which its subdomains share. */
const SITES: readonly (readonly [domain: string, site: GameSite])[] = [
  ['lichess.org', 'lichess'],
  ['chess.com', 'chess.com'],
];

/** `url` as a link to a game's page on lichess or chess.com, over https; nothing for any other address. */
export function gameLink(url = ''): GameLinkTarget | undefined {
  const page = parsedUrl(url);
  if (page?.protocol !== 'https:' || page.pathname === '/') return undefined;
  const site = SITES.find(([domain]) => onDomain(page, domain))?.[1];
  return site && { url, site };
}

/** `url` parsed, if it is one (`URL.canParse` may be missing from the phone's `URL`). */
function parsedUrl(url: string) {
  try {
    return new URL(url);
  } catch {
    return undefined;
  }
}
