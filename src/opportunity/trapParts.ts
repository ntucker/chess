/**
 * The pieces a trap needs (docs/plans/trap-families.md, piece B), found by
 * testing each square of a board where the trap's answer works: take the
 * piece away, or put another there, and ask whether the answer still does
 * what it did. Example: after 10.c3? in the Stafford, ...Qh2# needs White's
 * rook on f1 (an empty f1 frees the king) and Black's knight on g4 (it
 * guards h2). Derived from the board, nothing stored.
 */
import { attacks } from 'chessops/attacks';
import { Chess } from 'chessops/chess';
import type { Color, NormalMove, Role, Square } from 'chessops/types';
import { opposite, parseUci } from 'chessops/util';

import { afterMove, legalMoves, withTurn } from '@/game/replay';
import { exchangeGain, winsMaterial } from '@/review/exchange';
import type { Uci } from '@/lesson/lesson';

/**
 * What the answer does, which a changed board must still let it do:
 * - `mate`: it mates.
 * - `wins`: it takes the piece on `takes` and keeps more than it gives back.
 * - `hits`: it checks (`check`), or leaves `targets`, the pieces of theirs
 *   it can win next that it couldn't win before, or that the moved piece attacks.
 */
export type Aim =
  | { readonly kind: 'mate' }
  | { readonly kind: 'wins'; readonly takes: Square }
  | { readonly kind: 'hits'; readonly check: boolean; readonly targets: readonly Square[] };

/** The roles a piece may have on its square: a pawn never stands on a back rank. */
const ROLES: readonly Role[] = ['pawn', 'knight', 'bishop', 'rook', 'queen'];

/** A piece of theirs a trap needs where it stands: what else may stand there and still let it work. */
export interface NeededPiece {
  readonly square: Square;
  readonly color: Color;
  /** The roles of `color` that keep the trap working on that square, its own included. */
  readonly roles: readonly Role[];
}

/**
 * The parts of a trap on one board, the board where its answer is played:
 * - `targets`: what it aims at, other than the answer's landing square:
 *   the king it checks or mates, or the pieces its `hits` leave to win.
 * - `backers`: the punishing side's pieces it doesn't work without.
 * - `boxers`: the other side's pieces a king trap doesn't work without,
 *   which keep the king in, with what may stand there instead.
 * Empty where nothing tests the answer (`Aim`): a quiet move that wins nothing next.
 */
export interface TrapParts {
  /** What the answer does; none where nothing tests it. */
  readonly aim?: Aim;
  readonly targets: readonly Square[];
  readonly backers: readonly Square[];
  readonly boxers: readonly NeededPiece[];
}

export const NO_PARTS: TrapParts = { targets: [], backers: [], boxers: [] };

/** The parts of the trap `answer`, legal in `position`, sets (`TrapParts`). */
export function trapParts(position: Chess, answer: Uci): TrapParts {
  const move = parseUci(answer);
  if (!move || !('from' in move) || !position.isLegal(move)) return NO_PARTS;
  const aim = aimOf(position, move);
  if (!aim) return NO_PARTS;
  const us = position.turn;
  const them = opposite(us);
  const king = position.board.kingOf(them);
  const kingTrap = aim.kind === 'mate' || (aim.kind === 'hits' && aim.check);
  const targets = [
    ...(kingTrap && king !== undefined ? [king] : []),
    ...(aim.kind === 'hits' ? aim.targets : []),
  ];
  const backers: Square[] = [];
  const boxers: NeededPiece[] = [];
  for (const square of position.board.occupied) {
    const piece = position.board.get(square)!;
    if (piece.role === 'king' || square === move.from || square === move.to) continue;
    if (targets.includes(square)) continue;
    // Only a king trap needs a piece of theirs.
    if (piece.color === them && !kingTrap) continue;
    if (stillWorks(changed(position, square), move, aim) !== false) continue;
    if (piece.color === us) backers.push(square);
    else
      boxers.push({
        square,
        color: them,
        roles: ROLES.filter(
          (role) =>
            role === piece.role ||
            stillWorks(changed(position, square, { role, color: them }), move, aim) === true,
        ),
      });
  }
  return { aim, targets, backers, boxers };
}

/** What `move`, legal in `position`, does (`Aim`), where a changed board can test it. */
function aimOf(position: Chess, move: NormalMove): Aim | undefined {
  const after = afterMove(position, move);
  if (after.isCheckmate()) return { kind: 'mate' };
  if (winsMaterial(position, move)) return { kind: 'wins', takes: takenSquare(position, move) };
  const theirs = after.board[opposite(position.turn)].diff(after.board.king);
  const targets = [...theirs].filter(hits(position, move, after));
  const check = after.isCheck();
  return check || targets.length ? { kind: 'hits', check, targets } : undefined;
}

/** Where the piece `move`, a capture legal in `position`, takes stands: behind its landing square en passant. */
const takenSquare = (position: Chess, move: NormalMove): Square =>
  position.board.occupied.has(move.to) ? move.to : move.to + (position.turn === 'white' ? -8 : 8);

/**
 * Whether `move` still does what `aim` says on `position`, a changed board:
 * undefined where the change leaves no legal position to ask.
 */
function stillWorks(position: Chess | undefined, move: NormalMove, aim: Aim): boolean | undefined {
  if (!position) return undefined;
  if (!position.isLegal(move)) return false;
  switch (aim.kind) {
    case 'mate':
      return afterMove(position, move).isCheckmate();
    case 'wins':
      return winsMaterial(position, move);
    case 'hits': {
      const after = afterMove(position, move);
      if (aim.check && !after.isCheck()) return false;
      // `trapParts` never changes a target's square, so each still holds the piece it held.
      // No targets: skip `hits`, which builds the boards after each answer to a check.
      return !aim.targets.length || aim.targets.every(hits(position, move, after));
    }
  }
}

/**
 * Whether `move` leaves the mover able to win the piece of theirs on a
 * square: one it couldn't win before, or that the moved piece attacks. After
 * a check they answer it first, so it is won only if every answer leaves it
 * to win: else the check would keep them from taking back. Example: 1.Bb5+
 * doesn't win a knight on h5 that the g6 pawn guards, though the queen hits it.
 */
function hits(position: Chess, move: NormalMove, after: Chess): (square: Square) => boolean {
  // The boards where the mover then plays: after each answer to a check, else as if they passed.
  const boards = after.isCheck()
    ? legalMoves(after).map((answer) => afterMove(after, answer))
    : [withTurn(after, position.turn)];
  const attacked = attacks(after.board.get(move.to)!, move.to, after.board.occupied);
  return (square) =>
    boards.every((board) => exchangeGain(board, square) > 0) &&
    (exchangeGain(position, square) === 0 || attacked.has(square));
}

/** `position` with `square` emptied, or holding `piece`: undefined where that isn't a legal position. */
function changed(
  position: Chess,
  square: Square,
  piece?: { readonly role: Role; readonly color: Color },
): Chess | undefined {
  // `toSetup` hands over a copy of the board.
  const setup = position.toSetup();
  setup.board.take(square);
  if (piece) setup.board.set(square, piece);
  return Chess.fromSetup(setup).unwrap(
    (pos) => pos,
    () => undefined,
  );
}
