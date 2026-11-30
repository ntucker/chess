import { type ChesscomGameId, chesscomGamePage, lichessGamePage } from '@/game/origin';
import type { Color } from '@/game/replay';

import { gameFromPgn, type ImportedGame } from './game';

/** What the import box holds: a lichess or chess.com game's link, a player's name, or a game written out. */
export type ImportInput =
  | { readonly kind: 'lichess'; readonly id: string; readonly side?: Color }
  | ({ readonly kind: 'chesscom' } & ChesscomGameId)
  | { readonly kind: 'username'; readonly name: string }
  | { readonly kind: 'pgn'; readonly game: ImportedGame };

/**
 * What `text` asks the importer for, or nothing. A lichess link names its
 * game, and the side its address ends in (`lichess.org/q7ZvsdUF/black`); a
 * chess.com link names its game and whether it was live or daily; a
 * single word is a player's name, even one that is also a move (`e4`), as the
 * plan for the box has it; anything else is read as a PGN, and failing that,
 * as text around a game's link, the way apps share one ("My game on lichess:
 * https://…"), so a PGN's own links (its Site tag) never stand in for it.
 *
 * ```ts
 * readInput('lichess.org/q7ZvsdUFabcd#12'); // { kind: 'lichess', id: 'q7ZvsdUF' }
 * ```
 */
export function readInput(text: string): ImportInput | undefined {
  const trimmed = text.trim();
  if (USERNAME.test(trimmed)) return { kind: 'username', name: trimmed };
  const link = gameLink(trimmed);
  if (link) return link;
  const game = gameFromPgn(trimmed);
  if (game) return { kind: 'pgn', game };
  for (const word of trimmed.split(/\s+/)) {
    const linked = gameLink(word);
    if (linked) return linked;
  }
  return undefined;
}

/** The game a lichess or chess.com game page's link names. */
function gameLink(text: string): ImportInput | undefined {
  const lichess = lichessGamePage(text);
  if (lichess) return { kind: 'lichess', ...lichess };
  const chesscom = chesscomGamePage(text);
  return chesscom && { kind: 'chesscom', ...chesscom };
}

/**
 * A username as lichess and chess.com allow them: letters, digits, `_` and
 * `-`, 2 to 30, not starting or ending with a mark.
 */
export const USERNAME = /^[A-Za-z0-9][A-Za-z0-9_-]{0,28}[A-Za-z0-9]$/;
