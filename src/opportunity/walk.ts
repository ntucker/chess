/**
 * What the finder's walk is made of: the positions it reaches, the answers
 * it reads about them, and the answers it asks for.
 */
import type { Chess } from 'chessops/chess';
import { parseUci } from 'chessops/util';

import { type MoveLoss, moveLoss } from '@/analysis/quality';
import { type Analysis, type FinalAnalysis, isFinal } from '@/evaluation/evaluation';
import {
  type Color,
  gameResult,
  parsePosition,
  parsePositionKey,
  positionKey,
  recordedMove,
} from '@/game/replay';
import type { PositionKey, Uci } from '@/lesson/lesson';
import type { MaiaRating } from '@/maia/ratings';
import { moveShare } from '@/lesson/share';

import type { Limits } from './limits';

/** Games per move in one position, in the band the host answers for; a move missing was not played. */
export type MoveCounts = Readonly<Record<Uci, number>>;

/**
 * A position's replies as the run's one source gives them: each move's share
 * of the games there (0 to 1; a move missing was not played), and whether too
 * few games reach the position to judge it. The walk ends at a thin position.
 * Every key is a legal move there (`repliesFrom` drops any that isn't).
 */
export interface Replies {
  readonly shares: Readonly<Record<Uci, number>>;
  readonly thin: boolean;
  /** The games that reach the position, where the source counts them (lichess); a move's share of them bounds the games after it. */
  readonly games?: number;
}

/** A position the finder asks about: the line from the start that reaches it, and its key. */
export interface Spot {
  readonly line: readonly Uci[];
  readonly key: PositionKey;
}

/**
 * Where a run's replies come from, for the whole run (a score never mixes
 * sources): lichess's games in a rating band (`RATING_BANDS`), or Maia's
 * estimate at a rating.
 */
export type ReplySource =
  | { readonly from: 'lichess'; readonly band: number }
  | { readonly from: 'maia'; readonly rating: MaiaRating };

/** What the host knows so far. Each lookup is undefined until the host has the answer. */
export interface Answers {
  /** The replies played at the position (one source and band for the whole run). */
  replies(spot: Spot): Replies | undefined;
  /** Stockfish's analysis of the position: the deepest the host has, final or not. */
  analysis(spot: Spot): Analysis | undefined;
  /**
   * A lesson's moves here, chosen and ordered by the guide's rule (`guideOrder`
   * in src/lesson/mistakes.ts: the opponent's most played first, the
   * learner's in the file's order), where the host has some. The finder
   * follows them for the punishing side, and Act III plays the first for the
   * erring side; elsewhere they come from Stockfish or the replies.
   */
  guideMoves?(spot: Spot): readonly Uci[] | undefined;
}

/**
 * An answer the finder needs: a position's replies, a sketch (a search that
 * reached `SKETCH_DEPTH`, `src/evaluation/evaluation.ts`) or a full search (a final analysis).
 */
export interface Request {
  readonly kind: 'replies' | 'sketch' | 'full';
  readonly spot: Spot;
}

/** A position the walk reached, and the share of games that reach it by the move order the walk took (finds report `reachOf`). */
export interface Node extends Spot {
  readonly pos: Chess;
  readonly reach: number;
}

/** The requests a run makes, each once: `ask` adds one unless it was asked already. */
export function requestLog() {
  const requests: Request[] = [];
  const asked = new Set<string>();
  const ask = (kind: Request['kind'], spot: Spot) => {
    const id = `${kind} ${spot.key}`;
    if (asked.has(id)) return;
    asked.add(id);
    requests.push({ kind, spot: { line: spot.line, key: spot.key } });
  };
  return { requests, ask };
}

/** What every step of the walk reads, and how it asks for a missing answer. */
export interface Context {
  /** The side looking for opportunities: the one that punishes. */
  readonly side: Color;
  readonly answers: Answers;
  readonly limits: Limits;
  readonly ask: (kind: Request['kind'], spot: Spot) => void;
}

/**
 * What the punishing side's `uci` at `node` gives away beside the best move
 * of `final`, its final analysis, and the evaluation that judges it
 * (`moveLoss`): undefined where it can't be judged, `'pending'` while a move
 * `final` doesn't list awaits its own full search.
 */
export function punishingLoss(
  node: Node,
  final: FinalAnalysis,
  uci: Uci,
  { side, answers, ask }: Context,
): MoveLoss | undefined | 'pending' {
  const listed = final.lines.some((line) => line.uci === uci);
  const next = listed ? undefined : child(node, uci, 0);
  const analysis = next && answers.analysis(next);
  if (next && !isFinal(analysis)) {
    ask('full', next);
    return 'pending';
  }
  return moveLoss(final, analysis, uci, side);
}

/**
 * The node `uci` leads to from `node`, with `reach`; undefined if it isn't
 * legal. Not `playMove` (`replay.ts`), which also writes the move's SAN that
 * the walk never reads.
 */
export function child(node: Node, uci: Uci, reach: number): Node | undefined {
  const move = parseUci(uci);
  if (!move || !node.pos.isLegal(move)) return undefined;
  const pos = node.pos.clone();
  pos.play(move);
  return { pos, key: positionKey(pos), line: [...node.line, uci], reach };
}

/**
 * The node a move the finder has chosen to play leads to. Every source of one
 * promises a legal move (the lesson checker for the guide's, Stockfish, and
 * `repliesFrom` for the explorer's), so this throws where it isn't legal,
 * since the data that gave it is broken.
 */
export function legalChild(node: Node, uci: Uci, reach: number): Node {
  const next = child(node, uci, reach);
  if (!next) throw illegalMoveError(node, uci);
  return next;
}

/** The error for a trusted move that isn't legal at `node`. */
export const illegalMoveError = (node: Spot, uci: Uci) =>
  new Error(`Move ${uci} is illegal in ${node.key}`);

/**
 * The game's result at `node`, if it is over: `gameResult`, since chessops'
 * `isEnd` misses the fifty-move rule. The finder counts each position as
 * seen once, so a repetition inside its few moves doesn't end a line.
 */
export const resultAt = (node: Node) => gameResult(node.pos, 1);

/** The node `line` reaches from the FEN `start`, with reach 1; undefined if a move isn't legal. */
export function walkTo(start: string, line: readonly Uci[]): Node | undefined {
  const pos = parsePosition(start);
  let node: Node | undefined = pos && { pos, key: positionKey(pos), line: [], reach: 1 };
  for (const uci of line) node = node && child(node, uci, 1);
  return node;
}

/**
 * Lichess's `counts` at the position `key` as replies: each move's share
 * (`moveShare`: over `total`, the games reaching the position, where the
 * explorer gave it, else over the listed moves' games), and thin when fewer
 * than `minGames` games reach it. A key that is no move there (lichess's own
 * notation for a move `recordedMove` rejects, kept by
 * `scripts/import-study/popularity.ts`) counts toward the listed games but
 * gets no share.
 */
export function repliesFrom(
  key: PositionKey,
  counts: MoveCounts,
  minGames: number,
  total?: number,
): Replies {
  const pos = parsePositionKey(key);
  if (!pos) throw new Error(`Not a position key: ${key}`);
  const listed = Object.values(counts).reduce((sum, games) => sum + games, 0);
  return {
    shares: Object.fromEntries(
      Object.entries(counts)
        .filter(([uci]) => recordedMove(pos, uci) !== undefined)
        .map(([uci, games]) => [uci, moveShare(games, listed, total) ?? 0]),
    ),
    thin: (total ?? listed) < minGames,
    games: total ?? listed,
  };
}

/**
 * Maia's shares at a position (`moveShares` in src/maia/maia.ts) as replies:
 * an estimate of how people of its rating play, which is never thin, so a
 * Maia run's walk ends only at the reach floor and the ply cap.
 */
export const maiaReplies = (shares: Readonly<Record<Uci, number>>): Replies => ({
  shares,
  thin: false,
});
