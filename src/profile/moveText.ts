/**
 * Moves as short text, one character each, for the device to keep whole games
 * of (`profileText`): browsers count what an app keeps in characters, and in
 * UCI a move takes four or five. A move is a number, of its two squares and
 * what it promotes to, and that number's character. The first characters are
 * passed over, as JSON would write some of those longer.
 */
import { makeUci, parseUci } from 'chessops/util';
import type { Role } from 'chessops/types';

import type { Uci } from '@/lesson/lesson';

const FIRST = 0x100;
const SQUARES = 64;
const PROMOTIONS: readonly (Role | undefined)[] = [undefined, 'queen', 'knight', 'rook', 'bishop'];
/** One past the last move: far below the halves of a pair (0xD800), which no text keeps alone. */
const END = FIRST + PROMOTIONS.length * SQUARES * SQUARES;

/** `moves`, each from one square to another, as text. */
export const movesText = (moves: readonly Uci[]) => moves.map(moveCharacter).join('');

function moveCharacter(uci: Uci): string {
  const move = parseUci(uci);
  if (!move || !('from' in move)) throw new Error(`${uci} is no move from a square`);
  const { from, to, promotion } = move;
  const squares = from * SQUARES + to;
  return String.fromCharCode(FIRST + PROMOTIONS.indexOf(promotion) * SQUARES * SQUARES + squares);
}

/** The moves `text` keeps (`movesText`), or undefined where it is damaged. */
export function parseMovesText(text: string): Uci[] | undefined {
  const codes = Array.from({ length: text.length }, (_, n) => text.charCodeAt(n));
  if (codes.some((code) => code < FIRST || code >= END)) return undefined;
  return codes.map((code) => {
    const squares = (code - FIRST) % (SQUARES * SQUARES);
    const promotion = PROMOTIONS[Math.floor((code - FIRST) / (SQUARES * SQUARES))];
    return makeUci({ from: Math.floor(squares / SQUARES), to: squares % SQUARES, promotion });
  });
}
