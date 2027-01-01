import { type Chess, normalizeMove } from 'chessops/chess';
import { type NormalMove, ROLES } from 'chessops/types';
import { makeUci, opposite, parseUci } from 'chessops/util';

import type { Evaluation } from '@/evaluation/evaluation';
import { legalMoves, playLine, recordedMove } from '@/game/replay';
import type { Uci } from '@/lesson/lesson';

import type { MaiaRating } from './ratings';
import { INPUT_PLANES, type RunNetwork, softmax } from './network';
import { policySlot } from './policy';

const HISTORY = 8;

/** A position of a game, as the ones after it are read. */
export interface Seen {
  readonly pos: Chess;
  /** Whether this position occurred earlier in the game. */
  readonly repeated: boolean;
}

/**
 * The position after `line` (UCI moves from the starting position) and the
 * network's input for it.
 */
export function prepareInput(line: readonly string[]): { pos: Chess; planes: Float32Array } {
  const history = positionsOf(line);
  if (history.length <= line.length) throw new Error(`Illegal move ${line[history.length - 1]}`);
  return { pos: history[history.length - 1].pos, planes: encodeInput(history) };
}

/** The positions of `line`, the first included, up to its first illegal move: what `encodeInput` reads, up to any of them. */
export const positionsOf = (line: readonly string[]): readonly Seen[] =>
  Array.from(playLine(line), ({ pos, repetitions }) => ({
    pos: pos.clone(),
    repeated: repetitions > 1,
  }));

/** What Maia expects of people in a position. */
export interface Expectation {
  /** How often they play each legal move (`moveShares`). */
  readonly shares: Readonly<Record<Uci, number>>;
  /** What the position is like, to compare it with others (`NetworkOutput`). Only fingerprints of one network compare. */
  readonly fingerprint: Float32Array;
}

/** What a network makes of a position. */
export interface PositionReading extends Expectation {
  /** The move it finds likeliest (`bestMove`); none where the game is over. */
  readonly move?: string;
  /** How the position stands (`evaluation`), from a network with a value head. */
  readonly evaluation?: Evaluation;
}

/** What the network `run` makes of the position after `line` (UCI moves from the starting position). */
export function readPosition(run: RunNetwork, line: readonly string[]): PositionReading {
  const { pos, planes } = prepareInput(line);
  const { policy, fingerprint, wdl } = run(planes);
  return {
    move: bestMove(pos, policy),
    shares: moveShares(pos, policy),
    fingerprint,
    evaluation: wdl && evaluation(pos, wdl),
  };
}

/** A legal move and where its score sits in the network's policy output (`policySlot`). */
interface SlottedMove {
  readonly move: NormalMove;
  readonly slot: number;
}

/** Each legal move in `pos` with its policy slot, castling as the king taking its rook (`e1h1`). */
function* legalSlots(pos: Chess): Generator<SlottedMove> {
  for (const move of legalMoves(pos)) {
    const slot = policySlot(move, pos.turn === 'black');
    if (slot !== undefined) yield { move, slot };
  }
}

/**
 * The legal move in `pos` that the network's `policy` output rates highest,
 * in UCI with castling as the king taking its rook (`e1h1`). Like Maia on
 * lichess and maiachess.com, this plays the move the network thinks a person
 * of its rating most likely plays, without searching. None where the game is
 * over.
 */
export function bestMove(pos: Chess, policy: Float32Array): string | undefined {
  let best: SlottedMove | undefined;
  for (const slotted of legalSlots(pos)) {
    if (!best || policy[slotted.slot] > policy[best.slot]) best = slotted;
  }
  return best && makeUci(best.move);
}

/**
 * How often Maia expects people of its rating to play each legal move in
 * `pos`, adding up to 1: a softmax over the legal moves' scores in the
 * network's `policy` output (the scores themselves are not shares). Each move
 * is keyed as lesson lines and the game record write it (`recordedMove`), so
 * a castle is the king's two-square move. The finder reads them where no
 * lichess counts are at hand.
 */
export function moveShares(pos: Chess, policy: Float32Array): Record<Uci, number> {
  const legal = [...legalSlots(pos)];
  const shares = softmax(Float32Array.from(legal, ({ slot }) => policy[slot]));
  // Every slot is a legal move, which always has a recorded form.
  return Object.fromEntries(
    legal.map(({ move }, i) => [recordedMove(pos, makeUci(move))!, shares[i]]),
  );
}

/** The policy slots of the legal moves in `pos`, that of `played` (as the game records it) first. */
export function slotsPlayedFirst(pos: Chess, played: Uci): readonly number[] {
  // A recorded move is never a drop, and always legal.
  const move = normalizeMove(pos, parseUci(played)!) as NormalMove;
  const first = policySlot(move, pos.turn === 'black')!;
  const slots = Array.from(legalSlots(pos), ({ slot }) => slot);
  return [first, ...slots.filter((slot) => slot !== first)];
}

/**
 * The network that judges positions for the evaluation bar. Of Maia's
 * networks, 1900's value head comes closest to Stockfish's evaluations, and
 * only it ships with one (VALUE_RATINGS in scripts/convert-maia.mjs).
 */
export const JUDGE_RATING: MaiaRating = 1900;

/**
 * How `pos` stands, from the network's output `wdl`: the side to move's
 * chances to win, draw and lose. Maia learned them from games between people
 * of its rating, so they say how such players tend to score from here. Pawns
 * come from the expected score the way Leela Chess Zero converts it
 * (`90 * tan(1.5637541897 * q)` centipawns, where q runs from -1 to 1).
 */
export function evaluation(pos: Chess, wdl: Float32Array): Evaluation {
  const [win, , loss] = wdl;
  const q = pos.turn === 'white' ? win - loss : loss - win;
  return { score: (1 + q) / 2, pawns: 0.9 * Math.tan(1.5637541897 * q) };
}

/**
 * The network's input for the last position of `history`: 112 planes of 64 squares, as lc0 encodes them for
 * "classical" networks like Maia. Everything is seen from the side to move,
 * so for Black the board is mirrored top to bottom.
 *
 * - Planes 0-103: the last 8 positions, newest first, 13 planes each: the
 *   side to move's pawns, knights, bishops, rooks, queens and king, then the
 *   opponent's, then whether the position is a repetition. Positions before
 *   the game began are left empty.
 * - 104-107: whether the side to move can castle queenside, kingside, then
 *   the same for the opponent.
 * - 108: whether Black is to move. 109: moves since a capture or pawn move.
 *   110: zeros. 111: ones.
 */
export function encodeInput(history: readonly Seen[]): Float32Array {
  const planes = new Float32Array(INPUT_PLANES * 64);
  const current = history[history.length - 1].pos;
  const us = current.turn;
  const them = opposite(us);
  const mirror = us === 'black' ? 56 : 0;
  const fill = (plane: number, value = 1) => planes.fill(value, plane * 64, plane * 64 + 64);

  for (let i = 0; i < HISTORY && i < history.length; i++) {
    const { pos, repeated } = history[history.length - 1 - i];
    const base = i * 13;
    ROLES.forEach((role, r) => {
      for (const square of pos.board.pieces(us, role)) {
        planes[(base + r) * 64 + (square ^ mirror)] = 1;
      }
      for (const square of pos.board.pieces(them, role)) {
        planes[(base + 6 + r) * 64 + (square ^ mirror)] = 1;
      }
    });
    if (repeated) fill(base + 12);
  }

  const rooks = current.castles.rook;
  if (rooks[us].a !== undefined) fill(104);
  if (rooks[us].h !== undefined) fill(105);
  if (rooks[them].a !== undefined) fill(106);
  if (rooks[them].h !== undefined) fill(107);
  if (us === 'black') fill(108);
  fill(109, current.halfmoves);
  fill(111);
  return planes;
}
