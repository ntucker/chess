/**
 * The pieces a "?" row's trap needs (`trapParts`, docs/plans/trap-families.md
 * piece B), as its board preview shows them, for the marks and the row's
 * tooltip alike. Example: the Stafford's 8.Qf3? Qh2# under 7...Qh4 needs
 * White's king on g1 (the target), Black's g4 knight (a backer) and White's
 * f1 rook (a boxer).
 */
import type { Piece, Square } from 'chessops/types';
import { makeSquare, parseUci } from 'chessops/util';

import { colorName, parsePositionKey } from '@/game/replay';
import { NO_PARTS, type NeededPiece, type TrapParts, trapParts } from '@/opportunity/trapParts';

import type { GuideMove } from './opportunityGuide';
import { listed } from './select';
import type { GuideRowPreview } from './view';

/**
 * The parts of the trap `row` previews that stand where its board shows
 * them: none on a square one of the row's moves lands on, nor on a piece the
 * board shows elsewhere (a castling rook). None but on an answered mistake.
 * Kept per preview, since the board asks as the pointer moves.
 */
export function rowTrap(row: GuideRowPreview): RowTrap {
  let parts = rowTraps.get(row);
  if (!parts) rowTraps.set(row, (parts = readRowTrap(row)));
  return parts;
}

/** A trap's parts without its `aim`, whose squares the preview may not show. */
type RowTrap = Omit<TrapParts, 'aim'>;

const rowTraps = new WeakMap<GuideRowPreview, RowTrap>();

function readRowTrap({ at, led, reply, mistake, answer }: GuideRowPreview): RowTrap {
  if (!mistake || !reply || !answer) return NO_PARTS;
  const shown = parsePositionKey(at)!;
  const after = shown.clone();
  const landed = new Set<Square>();
  for (const uci of led ? [led, reply] : [reply]) {
    const move = parseUci(uci);
    if (!move || !after.isLegal(move)) return NO_PARTS;
    after.play(move);
    landed.add(move.to);
  }
  const stands = (square: Square) =>
    !landed.has(square) && samePiece(after.board.get(square), shown.board.get(square));
  const { targets, backers, boxers } = trapParts(after, answer);
  return {
    targets: targets.filter(stands),
    backers: backers.filter(stands),
    boxers: boxers.filter(({ square }) => stands(square)),
  };
}

const samePiece = (a: Piece | undefined, b: Piece | undefined) =>
  a?.role === b?.role && a?.color === b?.color;

/**
 * A "?" row's tooltip: that it is a mistake, and what may stand on the
 * squares its preview brackets (`rowTrap`'s boxers), for its `answer`.
 * Example: the Stafford's 10.d4? Qxh2# reads "A mistake. Qxh2# needs any
 * bishop, rook or queen of White's on f1."
 */
export function mistakeTip(row: GuideRowPreview, answer: GuideMove | undefined): string {
  // Only a check or mate needs pieces that keep the king in: skip the board
  // test for any other answer, which would otherwise run for every "?" row.
  if (!answer || !/[+#]$/.test(answer.san)) return 'A mistake';
  const { boxers } = rowTrap(row);
  return boxers.length
    ? `A mistake. ${answer.san} needs ${listed(boxers.map(standing))}.`
    : 'A mistake';
}

/** What may stand on `boxer`'s square: "a rook of White's on f1", "any bishop, rook or queen of White's on f1". */
function standing({ square, color, roles }: NeededPiece): string {
  const what = roles.length === 1 ? `a ${roles[0]}` : `any ${listed(roles, 'or')}`;
  return `${what} of ${colorName(color)}'s on ${makeSquare(square)}`;
}
