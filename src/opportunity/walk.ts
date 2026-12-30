/**
 * What the finder's walk is made of: the positions it reaches, the answers
 * it reads about them, and the answers it asks for.
 */
import type { Chess } from 'chessops/chess';
import { parseUci } from 'chessops/util';

import { type MoveLoss, moveLoss, ROUNDING } from '@/analysis/quality';
import { type Analysis, type FinalAnalysis, isFinal } from '@/evaluation/evaluation';
import {
  afterMove,
  type Color,
  gameResult,
  parsePosition,
  parsePositionKey,
  positionKey,
  recordedMove,
} from '@/game/replay';
import { groupBy } from '@/group';
import { cached, remember } from '@/lesson/cache';
import { circlesFrom } from '@/lesson/circles';
import type { PositionKey, Uci } from '@/lesson/lesson';
import { LikeliestFirst } from '@/lesson/likeliestFirst';
import { reachable } from '@/lesson/reachable';
import { moveShare, playedOnce, thinBy } from '@/lesson/share';
import { maiaForBand, type MaiaRating, mistakesMade } from '@/maia/ratings';
import { gamesIn, type PlayedMove } from '@/profile/moves';
import type { PersonChoice } from '@/profile/person';

import { flowsInto } from './flows';
import type { Limits } from './limits';

/** Games per move in one position, in the band the host answers for; a move missing was not played. */
export type MoveCounts = Readonly<Record<Uci, number>>;

/**
 * A position's replies: each move's share of the games there (0 to 1; a move
 * missing was not played). Every key is a legal move there (`repliesFrom`
 * drops any that isn't).
 */
export interface Replies {
  readonly shares: Readonly<Record<Uci, number>>;
  /** The games that reach the position, where the source counts them (lichess); a move's share of them is the games that play it. */
  readonly games?: number;
  /**
   * How many games `shares` are of, where they are one person's (`CountedShare`).
   * Not `games`, whose few would say the positions after it are thin.
   */
  readonly ofGames?: number;
  /** `shares` are the estimate standing in for counts of too few games (`repliesAt`), not the run's source's. */
  readonly estimated?: true;
  /** The part of a mistake's share to count, where `shares` are Maia's, which don't know the mistakes (`mistakesMade` in src/maia/ratings.ts). */
  readonly mistakesMade?: number;
}

/**
 * The replies as the run's one source gives them (`Answers.replies`), and
 * whether too few games reach the position to judge it by them: lichess's
 * counts can be thin, Maia's never are. Where they are thin, Maia's
 * estimate stands in (`repliesAt`), so the walk never sees `thin`.
 */
export interface SourceReplies extends Replies {
  readonly thin: boolean;
}

/** A position the finder asks about: the line from the start that reaches it, and its key. */
export interface Spot {
  readonly line: readonly Uci[];
  readonly key: PositionKey;
}

/** Many players' replies: lichess's games in a rating band (`RATING_BANDS`), or Maia's estimate at a rating. */
export type LevelSource =
  | { readonly from: 'lichess'; readonly band: number }
  | { readonly from: 'maia'; readonly rating: MaiaRating };

/** One person's own games, those that count, and Maia's estimate at `rating`, their level, where they have none. */
interface PersonSource extends PersonChoice {
  readonly from: 'person';
  readonly rating: MaiaRating;
}

/** Where a run's replies come from, for the whole run: a score never mixes sources. */
export type ReplySource = LevelSource | PersonSource;

/** A position's replies asked for live, for a list to show (`rowShares`), and where they come from. */
export interface LiveShares extends Pick<Replies, 'shares'> {
  readonly source: ReplySource;
}

/**
 * The source that estimates `source`'s replies where too few games reach a
 * position (`Answers.estimate`): for lichess's counts, Maia's network for the
 * band (`maiaForBand`); for a person, Maia at their level; for Maia, itself,
 * which is never thin, so never asked.
 */
export const estimateSource = (source: ReplySource): Extract<LevelSource, { from: 'maia' }> =>
  source.from === 'maia'
    ? source
    : {
        from: 'maia',
        rating: source.from === 'lichess' ? maiaForBand(source.band) : source.rating,
      };

/** What the host knows so far. Each lookup is undefined until the host has the answer. */
export interface Answers {
  /** The replies played at the position (one source and band for the whole run). */
  replies(spot: Spot): SourceReplies | undefined;
  /**
   * The replies from `estimateSource`: Maia's, at the rating nearest the
   * run's band, standing in where too few games reach a position to judge it
   * (`repliesAt`).
   */
  estimate(spot: Spot): Replies | undefined;
  /**
   * Stockfish's analysis of the position: the deepest the host has, final or
   * not. With `ranks`, of a search that ranks at least that many moves: one
   * of its own where the host's usual search ranks fewer.
   */
  analysis(spot: Spot, ranks?: number): Analysis | undefined;
  /**
   * Patricia's analysis of the position, ranking `ranks` moves: the deepest
   * the host has. A host without Patricia (Node's) has none, and the walk
   * then asks for none.
   */
  patricia?(spot: Spot, ranks: number): Analysis | undefined;
  /**
   * Stockfish's analysis of the position's piece sacrifices alone, ranking
   * the best `ranks`: the deepest the host has. No line where there are none
   * (`sacrificesOnly`). A walk asks a host without it for none.
   */
  sacrifices?(spot: Spot, ranks: number): Analysis | undefined;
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
 * An answer the finder needs: a position's replies, Stockfish's sketch (a
 * search that reached `SKETCH_DEPTH`, `src/evaluation/evaluation.ts`) or full
 * search (a final analysis), Patricia's final analysis, or Stockfish's of
 * the sacrifices alone; a search ranking at least `ranks` moves where it says
 * (`Answers.analysis`).
 */
export interface Request {
  readonly kind: 'replies' | 'estimate' | 'sketch' | 'full' | 'patricia' | 'sacrifices';
  readonly spot: Spot;
  readonly ranks?: number;
}

/** Whether a request of `kind` asks for replies (the counts or Maia's estimate), not a search. */
export const isRepliesRequest = (kind: Request['kind']): kind is 'replies' | 'estimate' =>
  kind === 'replies' || kind === 'estimate';

/** A position the walk reached, and the share of games that reach it by the move order the walk took (finds report `reachOf`). */
export interface Node extends Spot {
  /** Shared by every walk that comes here (`playedFrom`), so clone it to play on it (`afterMove`). */
  readonly pos: Chess;
  readonly reach: number;
}

/** The requests a run makes, each once: `ask` adds one unless it was asked already. */
export function requestLog() {
  const requests: Request[] = [];
  const asked = new Set<string>();
  const ask = (kind: Request['kind'], spot: Spot, ranks?: number) => {
    const request = { kind, spot: { line: spot.line, key: spot.key }, ...(ranks && { ranks }) };
    const id = requestId(request);
    if (asked.has(id)) return;
    asked.add(id);
    requests.push(request);
  };
  return { requests, ask };
}

/** What tells one request from another: its kind, position and ranks. */
export const requestId = ({ kind, spot, ranks }: Request) =>
  [kind, spot.key, ...(ranks ? [ranks] : [])].join(' ');

/** What every step of the walk reads, and how it asks for a missing answer. */
export interface Context {
  /** The side looking for opportunities: the one that punishes. */
  readonly side: Color;
  readonly answers: Answers;
  readonly limits: Limits;
  readonly ask: (kind: Request['kind'], spot: Spot, ranks?: number) => void;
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
function child(node: Node, uci: Uci, reach: number): Node | undefined {
  const after = positionAfter(node.pos, uci);
  return after && { ...after, line: [...node.line, uci], reach };
}

type Position = Pick<Node, 'pos' | 'key'>;

/**
 * The positions played on from each position, which no walk changes: a walk
 * plays the same moves again at every step that reads them, a set-up
 * estimate walks twice (`estimateSetups`), and a host walks again after every
 * answer, from the same `lastOpening`. They go when that does.
 */
const playedFrom = new WeakMap<Chess, Map<string, Position | undefined>>();

const positionAfter = (from: Chess, uci: Uci) =>
  cached(playedFrom, from, uci, (): Position | undefined => {
    const move = parseUci(uci);
    if (!move || !from.isLegal(move)) return undefined;
    const pos = afterMove(from, move);
    return { pos, key: positionKey(pos) };
  });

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
 * seen once, so a repetition inside its few moves is no result here; a
 * set-up's line ends there all the same (`linesFrom`).
 */
export const resultAt = (node: Node) => gameResult(node.pos, 1);

/** The node `line` reaches from the FEN `start`, with reach 1; undefined if a move isn't legal. */
export function walkTo(start: string, line: readonly Uci[]): Node | undefined {
  const pos = parsePosition(start);
  let node: Node | undefined = pos && { pos, key: positionKey(pos), line: [], reach: 1 };
  for (const uci of line) node = node && child(node, uci, 1);
  return node;
}

/** The last opening asked for, kept so that the next walk from it finds the positions played from it (`playedFrom`). */
const lastOpening = new Map<string, Node>();

/** Where a finder opens: the node `line` reaches from `start` (`walkTo`), which must be legal. */
export function openingAt(start: string, line: readonly Uci[]): Node {
  const from = `${start} ${line.join(' ')}`;
  return remember(lastOpening, from, 1, () => {
    const opening = walkTo(start, line);
    if (!opening) throw new Error(`The start line isn't legal: ${from}`);
    return opening;
  });
}

/**
 * The erring side's replies at `node`, `bound` the most games a way in brings
 * there (`Walk.gamesAt`), if known: the counts, unless too few games reach it
 * to judge by them (`thinBy`: by `bound` without asking, else by their own
 * total). There Maia's estimate stands in (`Answers.estimate`), keeping the
 * games as the bound below, so the positions after it ask Maia alone.
 * Undefined while an answer is missing, which it asks for.
 */
export function repliesAt(
  node: Spot,
  bound: number | undefined,
  { answers, ask }: Pick<Context, 'answers' | 'ask'>,
): Replies | undefined {
  let counted: SourceReplies | undefined;
  if (!thinBy(bound)) {
    counted = answers.replies(node);
    if (!counted) {
      ask('replies', node);
      return undefined;
    }
    if (!counted.thin) return counted;
  }
  const estimate = answers.estimate(node);
  if (!estimate) ask('estimate', node);
  return estimate && { ...estimate, games: counted?.games ?? bound, estimated: true };
}

/** One move the walk took: between which positions, and its share of the games where it is played (1 for a chosen move). */
export interface Move {
  readonly from: PositionKey;
  readonly to: PositionKey;
  readonly share: number;
  /** Whether a move order through it stays on the guide: the guide's punishing-side move, or any erring-side reply. */
  readonly guided: boolean;
  /** The punishing side's move: chosen, not a share of games, so its position takes its most reached move, not their sum. */
  readonly chosen: boolean;
  /** `share` is of one person's games (`Replies.ofGames`), and they played it in one of them, so they may not repeat it (`playedOnce`). */
  readonly once?: boolean;
}

/** A reply of the erring side's that the walk can follow (`Walk.replies`): its share of the games, and its node. */
export interface Reply {
  readonly uci: Uci;
  readonly share: number;
  readonly next: Node;
  /** The games that play it: its share of the games the position's count holds. */
  readonly games?: number;
  /** A person played it once (`Move.once`). */
  readonly once?: boolean;
}

/**
 * The walk both finders take from `start` after `line`, the most useful
 * position first (`priority`; the most reached by default). The finder picks
 * the punishing side's moves (`play`) and which of the erring side's replies
 * to follow (`follow`); the walk keeps the rest. It skips a position walked
 * already, one past the ply cap (`maxPlies` after `line`), one where the
 * game is over and one the walk no longer holds (`holds`), offers
 * no reply that ends the game (nothing is left to punish), and goes on from
 * a reply only at the reach floor or over. Where a position is thin, it
 * walks on by Maia's estimate (`repliesAt`): thin by its own count, or,
 * without asking the host, by the counts along the way (`gamesAt`): the most
 * games any way in the walk has found plays into it. That is an estimate,
 * not a limit: other move orders can bring more games, and a position walked
 * as thin is walked again when another way in shows enough. It records each
 * move it takes once (`moves`), for `reachOf`.
 */
export class Walk implements Iterable<Node> {
  readonly opening: Node;
  private readonly frontier: LikeliestFirst<Node>;
  private readonly lastPly: number;
  private readonly visited = new Map<PositionKey, Node>();
  /** The most games any way in found so far plays into each position; none at the opening. */
  private readonly games = new Map<PositionKey, number>();
  /** Every move taken, each once, by where it goes from and to. */
  private readonly taken = new Map<string, Move>();
  /** Every position the moves taken lead to from the opening, the opening too. */
  private reachedKeys: Set<PositionKey>;
  /** The node walked that each node was reached from, and on which of its walks (`holds`). */
  private readonly cameFrom = new WeakMap<Node, { from: Node; nth: number }>();
  /**
   * The nodes that came to a position already walked, walked instead if a
   * lift forgets the node walked there; one per transposition the walk met.
   */
  private readonly waiting = new Map<PositionKey, Node[]>();
  /** How many times each node was walked: a lift walks it again. */
  private readonly timesWalked = new WeakMap<Node, number>();

  constructor(
    start: string,
    line: readonly Uci[],
    private readonly context: Context,
    priority: (node: Node) => number = (node) => node.reach,
  ) {
    this.opening = openingAt(start, line);
    this.reachedKeys = new Set([this.opening.key]);
    this.lastPly = line.length + context.limits.maxPlies;
    this.frontier = new LikeliestFirst(priority);
    this.frontier.push(this.opening);
  }

  *[Symbol.iterator](): Iterator<Node> {
    for (let node = this.frontier.pop(); node; node = this.frontier.pop()) {
      if (node.line.length > this.lastPly || resultAt(node) || !this.holds(node)) continue;
      if (this.visited.has(node.key)) {
        append(this.waiting, node.key, node);
        continue;
      }
      this.visited.set(node.key, node);
      this.timesWalked.set(node, (this.timesWalked.get(node) ?? 0) + 1);
      yield node;
    }
  }

  /** The most games any way in found so far plays into `key`; undefined before the walk meets counts. */
  gamesAt(key: PositionKey) {
    return this.games.get(key);
  }

  /**
   * Whether the moves taken lead to `key` from the opening: a lift
   * (`raiseGames`) forgets the moves taken from the lifted position, and
   * with them every position only they led to.
   */
  reached(key: PositionKey) {
    return this.reachedKeys.has(key);
  }

  /**
   * Whether the walk still reaches `node` the way it came: from the node
   * walked before it, on its latest walk, by a move still taken, and that
   * node held too. A lift forgets the rest (`reached`) and walks the lifted
   * position again by its counts.
   */
  holds(node: Node): boolean {
    return (
      node === this.opening ||
      this.enteredFrom(node, (from) => this.walkedAt(from) && this.holds(from))
    );
  }

  /** Every move taken, each once, in the order taken. */
  get moves(): readonly Move[] {
    return [...this.taken.values()];
  }

  /** `reachOf` over the moves taken, within `plies` of the opening: each position's reach, on the guide or off it. */
  reachOf(plies = this.context.limits.maxPlies) {
    return reachOf(this.opening.key, this.moves, plies);
  }

  /**
   * Plays the punishing side's `uci` at `node` and walks on from it, `guided`
   * where it is the guide's move (`Move.guided`). The position it returns is
   * walked only while the walk `holds` it.
   */
  play(node: Node, uci: Uci, guided: boolean): Node {
    const next = legalChild(node, uci, node.reach);
    this.take(node, next, { share: 1, guided, chosen: true }, this.gamesAt(node.key), true);
    return next;
  }

  /**
   * The erring side's replies at `node` the walk can follow: those over the
   * share floor, most played first (`repliesAt`); undefined while its
   * replies are asked for.
   */
  replies(node: Node): readonly Reply[] | undefined {
    const played = repliesAt(node, this.games.get(node.key), this.context);
    if (!played) return undefined;
    return Object.entries(played.shares)
      .filter(([, share]) => share >= this.context.limits.shareFloor)
      .sort(([, a], [, b]) => b - a)
      .flatMap(([uci, share]) => {
        const next = legalChild(node, uci, node.reach * share);
        const games = played.games && played.games * share;
        const once = playedOnce({ share, ofGames: played.ofGames });
        return resultAt(next) ? [] : [{ uci, share, next, games, once }];
      });
  }

  /** Takes the erring side's `reply` at `node`, and walks on from it unless it `ends` the line (a find). */
  follow(node: Node, reply: Reply, ends = false) {
    const { next, share, games, once } = reply;
    const walkOn = !ends && next.reach >= this.context.limits.reachFloor;
    this.take(node, next, { share, once, guided: true, chosen: false }, games, walkOn);
  }

  /**
   * Records the move from `node` to `next` with its `games`, and walks on
   * from `next` if `walkOn`. Does nothing when `node` is no longer the node
   * walked at its position: an earlier move of the finder's at `node` can
   * lift a position that `node` was reached through, and forget it.
   */
  private take(
    node: Node,
    next: Node,
    move: Omit<Move, 'from' | 'to'>,
    games: number | undefined,
    walkOn: boolean,
  ) {
    if (!this.walkedAt(node)) return;
    this.record({ from: node.key, to: next.key, ...move });
    this.cameFrom.set(next, { from: node, nth: this.timesWalked.get(node)! });
    this.raiseGames(next.key, games);
    if (walkOn) this.frontier.push(next);
  }

  /** Whether `node` is the node walked at its position. */
  private walkedAt(node: Node) {
    return this.visited.get(node.key) === node;
  }

  private record(move: Move) {
    const id = moveId(move.from, move.to);
    if (this.taken.has(id)) return;
    this.taken.set(id, move);
    this.reachedKeys.add(move.to);
  }

  /** Raises `key`'s games to `games` (`gamesAt`); a position walked while thin is walked again once that lifts it. */
  private raiseGames(key: PositionKey, games: number | undefined) {
    if (games === undefined) return;
    const wasThin = thinBy(this.games.get(key));
    this.games.set(key, Math.max(this.games.get(key) ?? 0, games));
    const walked = this.visited.get(key);
    if (walked && wasThin && !thinBy(this.games.get(key))) {
      this.forgetMovesFrom(key);
      this.visited.delete(key);
      this.frontier.push(walked);
    }
  }

  /**
   * Forgets the moves taken from `key`, every position they alone led to
   * from the opening, and the moves taken from those positions. Then
   * forgets every node walked that the walk no longer holds (`holds`), and
   * walks instead the nodes waiting at its position.
   */
  private forgetMovesFrom(key: PositionKey) {
    for (const [id, move] of this.taken) if (move.from === key) this.taken.delete(id);
    const children = new Map<PositionKey, PositionKey[]>();
    for (const move of this.taken.values()) append(children, move.from, move.to);
    this.reachedKeys = reachable(this.opening.key, children);
    for (const [id, move] of this.taken) if (!this.reached(move.from)) this.taken.delete(id);
    for (const { key } of this.lapsed()) {
      this.visited.delete(key);
      for (const node of this.waiting.get(key) ?? []) this.frontier.push(node);
      this.waiting.delete(key);
    }
  }

  /** The nodes walked that the walk no longer holds: `holds` for each, parents first, in one pass. */
  private lapsed(): Set<Node> {
    // Only walked nodes count as held parents, the opening too: `holds` needs the parent `walkedAt`.
    const held = new Set<Node>();
    const lapsed = new Set<Node>();
    // A node's parent is a ply shorter, so by line length every parent comes before its children.
    const byPly = [...this.visited.values()].sort((a, b) => a.line.length - b.line.length);
    for (const node of byPly) {
      const holds = node === this.opening || this.enteredFrom(node, (from) => held.has(from));
      if (holds) held.add(node);
      else lapsed.add(node);
    }
    return lapsed;
  }

  /** Whether `node` came from a node `isHeld` accepts, on that node's latest walk, by a move still taken. */
  private enteredFrom(node: Node, isHeld: (from: Node) => boolean) {
    const came = this.cameFrom.get(node);
    return (
      came !== undefined &&
      isHeld(came.from) &&
      this.timesWalked.get(came.from) === came.nth &&
      this.taken.has(moveId(came.from.key, node.key))
    );
  }
}

function moveId(from: PositionKey, to: PositionKey) {
  return `${from} ${to}`;
}

/**
 * The explorer's answer at `key` as replies: each move's share of `total`,
 * the games reaching the position (`moveShare`), and whether those are too
 * few to judge by (`thinBy`). A key of `counts` that is no move there
 * (lichess's own notation for a move `recordedMove` rejects, kept by
 * `scripts/import-study/popularity.ts`) gets no share.
 */
export function repliesFrom(
  key: PositionKey,
  { counts, total }: { readonly counts: MoveCounts; readonly total: number },
): SourceReplies {
  const pos = parsePositionKey(key);
  if (!pos) throw new Error(`Not a position key: ${key}`);
  return {
    shares: Object.fromEntries(
      Object.entries(counts)
        .filter(([uci]) => recordedMove(pos, uci) !== undefined)
        .map(([uci, games]) => [uci, moveShare(games, total, total) ?? 0]),
    ),
    thin: thinBy(total),
    games: total,
  };
}

/**
 * Maia's shares at a position (`moveShares` in src/maia/maia.ts) as replies:
 * an estimate of how people of `rating` play, which is never thin, so a
 * Maia run's walk ends only at the reach floor and the ply cap.
 */
export const maiaReplies = (
  shares: Readonly<Record<Uci, number>>,
  rating: MaiaRating,
): SourceReplies => ({
  shares,
  mistakesMade: mistakesMade(rating),
  thin: false,
});

/**
 * The moves a person `played` at a position as replies: thin where they have no
 * game there, and only there, since one is enough to go by.
 */
export function personReplies(played: readonly PlayedMove[]): SourceReplies {
  const total = gamesIn(played);
  return {
    shares: Object.fromEntries(played.map(({ uci, games }) => [uci, games / total])),
    ofGames: total,
    thin: !total,
  };
}

/**
 * Each walked position's reach: the share of games that get there within
 * `plies` moves when the punishing side steers toward it. Every move order
 * counts: erring-side replies add up, weighted by share, so the games of two
 * move orders that meet (a transposition) add up, while the punishing side
 * plays whichever of its moves gets there most, so two book moves that meet
 * again count their games once. A game counts where it first gets there, so
 * the start stays 1 and each game counts once, going round no circle twice
 * (`gamesFrom`). With `onGuide`, only guided moves count (`Move.guided`).
 * Given several positions, the share of games that get to any of them,
 * steering toward any. Reach stays derived: nothing stores it. `once` tells
 * whether a reach rests on a single game of the person the moves count: every
 * way there goes through a move they played once (`Move.once`).
 */
export function reachOf(start: PositionKey, moves: readonly Move[], plies: number) {
  // Each laid out the first time it is asked for, since the set-up walk asks only for every move.
  let all: ReturnType<typeof reachIn> | undefined;
  let guided: ReturnType<typeof reachIn> | undefined;
  const layOut = (played: readonly Move[]) => reachIn(gamesFrom(start, played, plies));
  const inGames = (onGuide: boolean) =>
    onGuide ? (guided ??= layOut(moves.filter((move) => move.guided))) : (all ??= layOut(moves));
  return {
    reach: (keys: Targets, onGuide: boolean) => inGames(onGuide)(keys).reach,
    once: (keys: Targets, onGuide: boolean) => inGames(onGuide)(keys).once,
  };
}

/** One position whose reach is asked for, or several, reached when any is. */
export type Targets = PositionKey | readonly PositionKey[];

/**
 * `reachOf` over all the moves of games already laid out: `places` are all of
 * `gamesFrom`'s, in its order, so the first is the start. Gives the reach of
 * `keys`, and whether it rests on one game, each worked out the first time it
 * is asked for.
 */
export function reachIn(places: readonly Place[]) {
  const start = places[0].at;
  // Most walks count no person's games, so most look for no single one.
  const counted = places.some(({ steps }) => steps.some(({ move }) => move.once));
  const measure = (targets: ReadonlySet<PositionKey>) => {
    // A game that reaches a target is counted there, so the start counts whole where it is one.
    if (targets.has(start)) return { reach: 1, once: false };
    const { chanceAt, worth } = steeredChances(places, ({ to }) => targets.has(to));
    const into = counted
      ? flowsInto(places[0], worth, ({ to }) => targets.has(to) || undefined).get(true)
      : undefined;
    return { reach: chanceAt(places[0]), once: !!into?.once.length };
  };
  const known = new Map<string, ReturnType<typeof measure>>();
  return (keys: Targets) => {
    const targets = typeof keys === 'string' ? [keys] : keys;
    const id = targets.join(' ');
    let reached = known.get(id);
    if (!reached) known.set(id, (reached = measure(new Set(targets))));
    return reached;
  };
}

/** What `steeredChances` works out. */
export interface SteeredChances<M extends Move> {
  readonly chanceAt: (place: Place<M>) => number;
  readonly worth: (step: Step<M>) => number;
}

/**
 * How often games from each of `places` (`gamesFrom`) go on to play a move that
 * `counts` when the punishing side steers toward one, each game counted at
 * the first it plays: dynamic programming, a place's chance from those its
 * moves lead to, so read from the last place back, each chance is complete
 * before a move into it reads it. Each move is read once per place it is
 * played at, so the work grows with the places, not with the move orders.
 * `worth` gives a step's chance once its move is played, the move's own share
 * left out.
 */
export function steeredChances<M extends Move>(
  places: readonly Place<M>[],
  counts: (move: M) => boolean,
): SteeredChances<M> {
  const chances = new Map<Place<M>, number>();
  const chanceAt = (place: Place<M>) => chances.get(place) ?? 0;
  const worth = ({ move, to }: Step<M>) => (counts(move) ? 1 : chanceAt(to));
  for (let i = places.length - 1; i >= 0; i--) {
    let chance = 0;
    for (const step of places[i].steps) {
      const through = worth(step) * step.move.share;
      chance = step.move.chosen ? Math.max(chance, through) : chance + through;
    }
    if (chance) chances.set(places[i], chance);
  }
  return { chanceAt, worth };
}

/**
 * The moves games play most often from the start of `places` (`gamesFrom`) to
 * `target`, the punishing side's counting as always played; of ways as often
 * played, a shortest. None where no game gets there. Read from the last place
 * back, as `steeredChances` is.
 */
export function likeliestWay<M extends Move>(
  places: readonly Place<M>[],
  target: PositionKey,
): readonly M[] | undefined {
  const ways = new Map<Place<M>, { odds: number; length: number; step: Step<M> }>();
  for (let i = places.length - 1; i >= 0; i--) {
    for (const step of places[i].steps) {
      const { move, to } = step;
      const rest = move.to === target ? { odds: 1, length: 0 } : ways.get(to);
      if (!rest || !move.share) continue;
      const odds = move.share * rest.odds;
      const length = rest.length + 1;
      const best = ways.get(places[i]);
      const more = odds - (best?.odds ?? 0);
      if (!best || more > ROUNDING || (more > -ROUNDING && length < best.length))
        ways.set(places[i], { odds, length, step });
    }
  }
  const moves: M[] = [];
  for (let way = ways.get(places[0]); way; way = ways.get(way.step.to)) {
    moves.push(way.step.move);
    if (way.step.move.to === target) return moves;
  }
  return undefined;
}

/**
 * Where a game can be after some number of moves (`gamesFrom`), and the moves
 * it goes on with. One position can be several places, so tell places apart by
 * themselves, never by `at`.
 */
export interface Place<M extends Move = Move> {
  readonly at: PositionKey;
  readonly steps: readonly Step<M>[];
}

/** A move games play at a place, and the place it leads to. */
export interface Step<M extends Move = Move> {
  readonly move: M;
  readonly to: Place<M>;
}

/**
 * The places games from `start` can be within `plies` moves, the start's first
 * and each before those its moves lead to. A position reached after several
 * numbers of moves is a place at each, so a move order that goes round part
 * of a circle still counts where it leads somewhere new. A move back to a
 * position the game went through is left out, and the games that play it go
 * nowhere: the opponent, who answered there already, would answer the same
 * again, and the learner had the same moves to choose from, so another lap (a
 * check repeated, say) is no new chance. The places grow with the ways round a
 * circle, so this is for the small circles of openings: a lesson's have four
 * to six positions.
 */
export function gamesFrom<M extends Move>(
  start: PositionKey,
  moves: readonly M[],
  plies: number,
): readonly Place<M>[] {
  const played = groupBy(moves, ({ from }) => from);
  const circles = circlesFrom(start, (key) => played.get(key)?.map(({ to }) => to) ?? []);
  /**
   * A place its moves are added to. `before` is the positions of its circle that
   * games went through on the way: only those can come again, so games that
   * differ in the rest of their way are at one place.
   */
  interface Open extends Place<M> {
    readonly steps: Step<M>[];
    readonly before: readonly PositionKey[];
  }
  /** `before` where games at a place go on to `to`. */
  const beforeNext = ({ at, before }: Open, to: PositionKey) => {
    const circle = circles.get(to);
    return circle && circle === circles.get(at) ? [...before, at].sort() : NOWHERE;
  };

  const places: Open[] = [{ at: start, before: NOWHERE, steps: [] }];
  let level = [...places];
  for (let ply = 0; ply < plies && level.length; ply++) {
    const next = new Map<string, Open>();
    for (const place of level) {
      for (const move of played.get(place.at) ?? []) {
        if (place.before.includes(move.to)) continue;
        const before = beforeNext(place, move.to);
        const id = before.length ? [move.to, ...before].join('|') : move.to;
        let to = next.get(id);
        if (!to) {
          to = { at: move.to, before, steps: [] };
          next.set(id, to);
          places.push(to);
        }
        place.steps.push({ move, to });
      }
    }
    level = [...next.values()];
  }
  return places;
}
const NOWHERE: readonly PositionKey[] = [];

/** Adds `value` to `map`'s list at `key`, starting the list where there is none. */
export function append<K, V>(map: Map<K, V[]>, key: K, value: V) {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}
