/**
 * The report's second key (`yarn families`, decision 1's alternative in
 * docs/plans/trap-families.md): a mistake grouped by what its trap wins and
 * our set-up's pieces aimed at it before the mistake, like "N c6 ← BQ".
 */
import { attacks, between, kingAttacks } from 'chessops/attacks';
import type { Chess } from 'chessops/chess';
import { SquareSet } from 'chessops/squareSet';
import type { NormalMove, Role, Square } from 'chessops/types';
import { makeSquare, parseUci } from 'chessops/util';

import { pieceWorth } from '@/game/material';
import { type Color, opposite, playMove, readPositionKey, withTurn } from '@/game/replay';
import type { Uci } from '@/lesson/lesson';
import type { GuideLine, GuideLines } from '@/lesson/opportunityGuide';
import { roleLetter, type SetupLines, type TrapMember } from '@/opportunity/families';
import { exchangeGain } from '@/review/exchange';

/**
 * `member`'s group by our set-up's pieces (this module's comment), or undefined
 * where its line on `tree` wins nothing.
 */
export function partsKey(tree: SetupLines, member: TrapMember): string | undefined {
  const before = readPositionKey(tree.setup)!;
  for (const uci of member.moves.slice(0, -1)) playMove(before, uci);
  const mistake = parseUci(member.moves.at(-1)!);
  if (!mistake || !('from' in mistake)) return undefined;
  const us = opposite(before.turn);
  const won = wins(tree, member);
  if (!won) return undefined;
  // A king is named where the line mates it: our pieces before the mistake are
  // judged by whether they bear on that net, not on where the king stood then.
  const at = won.role === 'king' ? won.square : squareBefore(before, mistake, won);
  const zone = won.role === 'king' ? kingAttacks(at).with(at) : SquareSet.fromSquare(at);
  // Not a piece of ours that stood on `at`: it has left or been taken by the time the king is mated there.
  const ours = before.board[us].diff(before.board.pawn).diff(before.board.king).without(at);
  const aimed = [...ours].filter((from) => aims(before, from, zone, at));
  if (!aimed.length) return undefined;
  const roles = aimed
    .map((from) => roleLetter(before.board.get(from)!.role))
    .sort()
    .join('');
  return `${roleLetter(won.role)} ${makeSquare(at)} ← ${roles}`;
}

/** Where the piece `won` stood before `mistake` at `before`: where it came from, if the mistake moved it. */
const squareBefore = (before: Chess, mistake: NormalMove, won: Won) =>
  won.square === mistake.to && before.board.get(mistake.from)?.role === won.role
    ? mistake.from
    : won.square;

/** Whether our piece on `from` in `pos` bears on `zone`: attacks it, through one piece, or attacks a guard of `target`. */
function aims(pos: Chess, from: Square, zone: SquareSet, target: Square): boolean {
  const piece = pos.board.get(from)!;
  const occupied = pos.board.occupied;
  const hits = attacks(piece, from, occupied);
  if (hits.intersects(zone)) return true;
  const slider = piece.role === 'bishop' || piece.role === 'rook' || piece.role === 'queen';
  const through =
    slider &&
    [...zone].some(
      (square) =>
        attacks(piece, from, SquareSet.empty()).has(square) &&
        between(from, square).intersect(occupied).size() === 1,
    );
  if (through) return true;
  const theirs = pos.board[opposite(piece.color)];
  return [...theirs.intersect(hits)].some(
    (guard) => guard !== target && attacks(pos.board.get(guard)!, guard, occupied).has(target),
  );
}

/** A piece of theirs a trap wins, by its square after the mistake; their king by where it is mated. */
export interface Won {
  readonly role: Role;
  readonly square: Square;
}

/**
 * What `member`'s answer line on `tree` wins, following the opponent's
 * likeliest reply each turn: their king where it mates, else the most
 * valuable piece of theirs our moves take, else what we would win next
 * where the line stops (`threatened`).
 */
export function wins(tree: SetupLines, member: TrapMember): Won | undefined {
  const pos = readPositionKey(tree.setup)!;
  // The moves alternate their reply and our answer, the mistake last.
  let reply: GuideLine | undefined;
  for (const [n, uci] of member.moves.entries()) {
    playMove(pos, uci);
    if (n % 2 === 0) reply = (n ? reply?.then : tree.lines)?.find((line) => line.uci === uci);
  }
  const us = pos.turn;
  const king = (): Won => ({ role: 'king', square: pos.board.kingOf(opposite(us))! });
  // Keyed by the square each of their pieces stands on now, the square it stood on after the
  // mistake: a piece taken after it moved is named by where the trap found it.
  const origin = new Map<Square, Square>(
    [...pos.board[opposite(us)]].map((square) => [square, square]),
  );
  let best: Won | undefined;
  while (reply?.answer) {
    const answer = parseUci(reply.answer);
    if (!answer || !('from' in answer)) break;
    const enPassant = pos.epSquare === answer.to && pos.board.get(answer.from)?.role === 'pawn';
    const taken = playMove(pos, reply.answer)?.captured;
    if (taken) {
      // The taken piece's square: the landing square, or the pawn behind it en passant.
      const at = enPassant ? answer.to + (us === 'white' ? -8 : 8) : answer.to;
      if (!best || pieceWorth(taken) > pieceWorth(best.role))
        best = { role: taken, square: origin.get(at) ?? at };
      origin.delete(at);
    }
    if (pos.isCheckmate() || reply.end === 'mate') return king();
    // Their likeliest reply next, where the line goes on.
    reply = likeliest(reply.then);
    if (!reply || !followed(pos, reply.uci, origin)) break;
  }
  return best ?? threatened(pos, us, origin);
}

/**
 * Plays their move `uci` at `pos`, if legal, moving each piece it moves in
 * `origin` (`wins`): both of a castle's, the pawn a promotion replaces.
 */
function followed(pos: Chess, uci: Uci, origin: Map<Square, Square>): boolean {
  const theirs = pos.board[pos.turn];
  const roles = new Map([...theirs].map((square) => [square, pos.board.get(square)!.role]));
  if (!playMove(pos, uci)) return false;
  const now = pos.board[opposite(pos.turn)];
  const left = [...theirs.diff(now)];
  for (const to of now.diff(theirs)) {
    const from = left.find((square) => roles.get(square) === pos.board.get(to)!.role) ?? left[0];
    origin.set(to, origin.get(from) ?? from);
  }
  for (const from of left) origin.delete(from);
  return true;
}

/** The most played of `lines`, the first of those as played. */
const likeliest = (lines: GuideLines | undefined) =>
  lines?.reduce<GuideLine | undefined>(
    (most, line) => (!most || (line.share ?? 0) > (most.share ?? 0) ? line : most),
    undefined,
  );

/**
 * The most valuable piece of theirs that `us` would win next at `pos`, where
 * a line ends with a threat rather than a capture (a pin, a fork), by its
 * square after the mistake (`origin`).
 */
function threatened(pos: Chess, us: Color, origin: ReadonlyMap<Square, Square>): Won | undefined {
  const ours = withTurn(pos, us);
  const won = [...pos.board[opposite(us)].diff(pos.board.king)]
    .filter((square) => exchangeGain(ours, square) > 0)
    .map((square) => ({ role: pos.board.get(square)!.role, square: origin.get(square) ?? square }));
  return won.sort((a, b) => pieceWorth(b.role) - pieceWorth(a.role))[0];
}
