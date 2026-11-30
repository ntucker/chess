import { lichessGamePage } from '@/game/origin';
import type { Color } from '@/game/replay';

import { gameFromPgn, type ImportedGame } from './game';

/** What the import box holds: a lichess game's link, a player's name, or a game written out. */
export type ImportInput =
  | { readonly kind: 'lichess'; readonly id: string; readonly side?: Color }
  | { readonly kind: 'username'; readonly name: string }
  | { readonly kind: 'pgn'; readonly game: ImportedGame };

/**
 * What `text` asks the importer for, or nothing. A lichess link names its
 * game, and the side its address ends in (`lichess.org/q7ZvsdUF/black`); a
 * single word is a player's name, even one that is also a move (`e4`), as the
 * plan for the box has it; anything else is read as a PGN.
 *
 * ```ts
 * readInput('lichess.org/q7ZvsdUFabcd#12'); // { kind: 'lichess', id: 'q7ZvsdUF' }
 * ```
 */
export function readInput(text: string): ImportInput | undefined {
  const trimmed = text.trim();
  if (USERNAME.test(trimmed)) return { kind: 'username', name: trimmed };
  const link = lichessGamePage(trimmed);
  if (link) return { kind: 'lichess', ...link };
  const game = gameFromPgn(trimmed);
  return game && { kind: 'pgn', game };
}

/** A lichess username, as lichess allows them: letters, digits, `_` and `-`, 2 to 30, not starting or ending with a mark. */
const USERNAME = /^[A-Za-z0-9][A-Za-z0-9_-]{0,28}[A-Za-z0-9]$/;
