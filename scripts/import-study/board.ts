/** The facts about a position the model reads, shared by the comments it converts and the moves it explains. */
import { createHash } from 'node:crypto';

import type { Chess } from 'chessops/chess';
import { makeFen } from 'chessops/fen';
import { makeSan } from 'chessops/san';
import { SquareSet } from 'chessops/squareSet';
import { COLORS, ROLES, type Color } from 'chessops/types';
import { makeSquare, roleToChar } from 'chessops/util';

/** The board before and after a move, as the model reads it. */
export interface BoardFields {
  readonly fenBefore: string;
  readonly fenAfter: string;
  readonly piecesAfter: Readonly<Record<Color, string>>;
  /** Every legal move after the move, in SAN. */
  readonly legalAfter: readonly string[];
}

/** `BoardFields` for the move from `before` to `after`. */
export function boardFields(before: Chess, after: Chess): BoardFields {
  return {
    fenBefore: makeFen(before.toSetup()),
    fenAfter: makeFen(after.toSetup()),
    piecesAfter: pieces(after),
    legalAfter: legalMoves(after),
  };
}

export const hash = (text: string) => createHash('sha256').update(text).digest('hex').slice(0, 16);

/** Each side's pieces by square, like `Ke1 Qd1 Pe4`. */
function pieces(pos: Chess): Record<Color, string> {
  const list = (color: Color) =>
    ROLES.toReversed()
      .flatMap((role) =>
        [...pos.board.pieces(color, role)].map(
          (sq) => `${roleToChar(role).toUpperCase()}${makeSquare(sq)}`,
        ),
      )
      .join(' ');
  return Object.fromEntries(COLORS.map((color) => [color, list(color)])) as Record<Color, string>;
}

/** Every legal move in `pos`, in SAN. */
function legalMoves(pos: Chess): string[] {
  const sans = new Set<string>();
  for (const [from, dests] of pos.allDests()) {
    for (const to of dests) {
      const promotes = pos.board.pawn.has(from) && SquareSet.backranks().has(to);
      sans.add(makeSan(pos, { from, to, ...(promotes && { promotion: 'queen' as const }) }));
    }
  }
  return [...sans];
}
