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
 * plan for the box has it. Other text names the first game whose link it
 * holds, as apps share one ("My game on lichess: https://…"), else it is read
 * as a PGN; but text that opens as a PGN does (a tag pair or a move number) is
 * read as one first, since its tags and comments hold links of their own, and
 * names its link only when it holds no game.
 *
 * ```ts
 * readInput('lichess.org/q7ZvsdUFabcd#12'); // { kind: 'lichess', id: 'q7ZvsdUF' }
 * ```
 */
export function readInput(text: string): ImportInput | undefined {
  const trimmed = text.trim();
  if (USERNAME.test(trimmed)) return { kind: 'username', name: trimmed };
  if (PGN_START.test(trimmed)) return pgnInput(trimmed) ?? linkAmong(trimmed);
  return linkAmong(trimmed) ?? pgnInput(trimmed);
}

/** The game `text` writes out as a PGN. */
function pgnInput(text: string): ImportInput | undefined {
  const game = gameFromPgn(text);
  return game && { kind: 'pgn', game };
}

/** The game a lichess or chess.com game page's address names. */
function linkedGame(text: string): ImportInput | undefined {
  const lichess = lichessGamePage(text);
  if (lichess) return { kind: 'lichess', ...lichess };
  const chesscom = chesscomGamePage(text);
  return chesscom && { kind: 'chesscom', ...chesscom };
}

/** The first game page's address among other words, less the marks a sentence puts around it. */
function linkAmong(text: string): ImportInput | undefined {
  for (const word of text.split(/\s+/)) {
    const linked = linkedGame(word.replace(AROUND_LINK, ''));
    if (linked) return linked;
  }
  return undefined;
}

/** How a PGN opens: a tag pair (`[Site "https://lichess.org/…"]`) or the first move's number. */
const PGN_START = /^(\[\w+\s+"|\d+\.)/;

/** Brackets, quotes and a sentence's end around a link. */
const AROUND_LINK = /^[("'<[]+|[)"'>\].,;:!?]+$/g;

/**
 * A username as lichess and chess.com allow them: letters, digits, `_` and
 * `-`, 2 to 30, not starting or ending with a mark.
 */
export const USERNAME = /^[A-Za-z0-9][A-Za-z0-9_-]{0,28}[A-Za-z0-9]$/;

/** Whether some username may have `typed` in it, as one being typed does: "z", "_". */
export const partOfUsername = (typed: string) => /^[A-Za-z0-9_-]{0,30}$/.test(typed.trim());

/** Whether someone the app lists may have `typed` in their name, "Ned (bullet)" say, or some username may. */
export const partOfName = (typed: string) => /^[\p{L}\d ()_-]*$/u.test(typed);

/** Whether `typed` may stay in a box for a username: one the sites allow, or blank. */
export const blankOrUsername = (typed: string) => {
  const name = typed.trim();
  return !name || USERNAME.test(name);
};
