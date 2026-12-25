/**
 * The pieces a trap needs (`trapParts`, docs/plans/trap-families.md piece
 * B), as the board shows them, for the marks and a "?" row's tooltip alike.
 * Example: the Stafford's 8.Qf3? Qh2# under 7...Qh4 needs White's king on g1
 * (the target), Black's g4 knight (a backer) and White's f1 rook (a boxer).
 */
import type { Chess } from 'chessops/chess';
import type { Piece, Square } from 'chessops/types';
import { makeSquare, parseUci } from 'chessops/util';

import { colorName, parsePositionKey, positionKey } from '@/game/replay';
import { NO_PARTS, type NeededPiece, type TrapParts, trapParts } from '@/opportunity/trapParts';
import { listed } from '@/words';

import { remember } from './cache';
import type { PositionKey, Uci } from './lesson';
import type { GuideMove } from './opportunityGuide';
import type { OpportunityPreview } from './view';

/**
 * A trap the board marks: `answer`, the move that punishes a mistake, on
 * `board`, the position right after the mistake. Example: the Stafford
 * after 8.Qf3?, with ...Qxh2#.
 */
export interface MarkedTrap {
  readonly board: PositionKey;
  readonly answer: Uci;
}

/** A trap's parts without its `aim`, whose squares the board may not show. */
export type ShownParts = Omit<TrapParts, 'aim'>;

/**
 * The parts of `trap` that stand where the board `shown` shows them: the
 * same piece on the same square as on the trap's own board. Example:
 * holding ...Qxh2 slides the queen to h2, and the king, the g4 knight and
 * the f1 rook still stand.
 */
export const shownTrap = (trap: MarkedTrap, shown: PositionKey): ShownParts =>
  remember(shownTraps, `${trap.board}|${trap.answer}|${shown}`, KEPT_TRAPS, () => {
    const { after, parts } = boardTrap(trap);
    const at = shown === trap.board ? after : parsePositionKey(shown);
    return after && at ? standing(parts, after, at) : NO_PARTS;
  });

/**
 * `trap`'s board and the parts its answer needs there, kept for the boards
 * the pointer moves between, since the board asks as it moves and the parts
 * test every square.
 */
const boardTrap = ({ board, answer }: MarkedTrap) =>
  remember(boardTraps, `${board}|${answer}`, KEPT_TRAPS, () => {
    const after = parsePositionKey(board);
    return { after, parts: after ? trapParts(after, answer) : NO_PARTS };
  });

/** How many traps `boardTrap` and `shownTrap` keep: plenty for a pointer's sweep across a list. */
const KEPT_TRAPS = 64;
const boardTraps = new Map<string, { after?: Chess; parts: TrapParts }>();
const shownTraps = new Map<string, ShownParts>();

/** `parts` of the board `after` that stand on `at` as they do there, and on no square in `landed`. */
function standing(
  { targets, backers, boxers }: TrapParts,
  after: Chess,
  at: Chess,
  landed: readonly Square[] = [],
): ShownParts {
  const stands = (square: Square) =>
    !landed.includes(square) && samePiece(after.board.get(square), at.board.get(square));
  return {
    targets: targets.filter(stands),
    backers: backers.filter(stands),
    boxers: boxers.filter(({ square }) => stands(square)),
  };
}

/**
 * The parts of the trap `row` previews that stand where its board shows
 * them (`shownTrap`): none on a square one of the row's moves lands on, nor
 * on a piece the board shows elsewhere (a castling rook). A guide row's trap
 * is its answered mistake; a set-up's, its mistake and the reply that
 * punishes it. None elsewhere.
 */
export function rowTrap(row: OpportunityPreview): ShownParts {
  let parts = rowTraps.get(row);
  if (!parts) rowTraps.set(row, (parts = readRowTrap(row)));
  return parts;
}

/** `rowTrap` per preview object: the board asks on each render while a row is pointed at, and its tooltip asks too. */
const rowTraps = new WeakMap<OpportunityPreview, ShownParts>();

function readRowTrap(row: OpportunityPreview): ShownParts {
  const trap = rowMoves(row);
  if (!trap) return NO_PARTS;
  const at = parsePositionKey(row.at)!;
  const after = at.clone();
  const landed: Square[] = [];
  for (const uci of trap.moves) {
    const move = parseUci(uci);
    if (!move || !after.isLegal(move)) return NO_PARTS;
    after.play(move);
    landed.push(move.to);
  }
  // Through `boardTrap`'s cache, which the same trap's board marks share.
  const { parts } = boardTrap({ board: positionKey(after), answer: trap.answer });
  return standing(parts, after, at, landed);
}

/** The moves from `row`'s board to its mistake, and the answer that punishes it; none without one. */
function rowMoves(row: OpportunityPreview): { moves: Uci[]; answer: Uci } | undefined {
  if (row.kind === 'setup')
    return row.mistake && row.reply ? { moves: [row.mistake], answer: row.reply } : undefined;
  const { led, reply, mistake, answer } = row;
  if (!mistake || !reply || !answer) return undefined;
  return { moves: led ? [led, reply] : [reply], answer };
}

const samePiece = (a: Piece | undefined, b: Piece | undefined) =>
  a?.role === b?.role && a?.color === b?.color;

/**
 * A "?" row's tooltip: that it is a mistake, and what may stand on the
 * squares its preview brackets (`rowTrap`'s boxers), for its `answer`.
 * Example: the Stafford's 10.d4? Qxh2# reads "A mistake. Qxh2# needs any
 * bishop, rook or queen of White's on f1."
 */
export function mistakeTip(row: OpportunityPreview, answer: GuideMove | undefined): string {
  // Only a check or mate needs pieces that keep the king in: skip the board
  // test for any other answer, which would otherwise run for every "?" row.
  if (!answer || !/[+#]$/.test(answer.san)) return 'A mistake';
  const { boxers } = rowTrap(row);
  return boxers.length
    ? `A mistake. ${answer.san} needs ${listed(boxers.map(mayStand))}.`
    : 'A mistake';
}

/** What may stand on `boxer`'s square: "a rook of White's on f1", "any bishop, rook or queen of White's on f1". */
function mayStand({ square, color, roles }: NeededPiece): string {
  const what = roles.length === 1 ? `a ${roles[0]}` : `any ${listed(roles, 'or')}`;
  return `${what} of ${colorName(color)}'s on ${makeSquare(square)}`;
}
