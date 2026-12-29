/**
 * The lines from a set-up, played on to where each ends, and how they end
 * together: what its payoff is read from (`SetupEnds`).
 */
import { listedLoss, ROUNDING } from '@/analysis/quality';
import {
  type Analysis,
  bestScore,
  forSide,
  resultEvaluation,
  scoreFor,
} from '@/evaluation/evaluation';
import type { Color } from '@/game/replay';
import type { PositionKey, SetupEnds, Uci } from '@/lesson/lesson';
import { type CountedShare, playedOnce, thinBy } from '@/lesson/share';

import { GUIDE_MARGIN } from './limits';
import { obviouslyWon } from './payoff';
import type { MistakesAt } from './setupMistakes';
import type { SetupContext } from './setupSearches';
import { type Answers, legalChild, type Node, type Replies, repliesAt, resultAt } from './walk';

/**
 * Where a walked line ends: the punishing side mates or has a forced mate
 * (`mate`), has another concrete advantage (`won`, `obviouslyWon`), or the
 * game ends another way (`over`), each with its score for the punishing
 * side; or the line stays open (`open`): out of moves (`Limits.setupMoves`),
 * rarer than `Limits.lineFloor`, back at a position it went through, or with
 * no move to walk. The payoff counts an open line at the set-up's best-play
 * score less the punishing side's move costs on it. A line whose answers are
 * still missing is `pending`: only `measureSetup`'s lines have one, until its
 * set-up is measured.
 */
export type LineEnd =
  | { readonly kind: 'mate' | 'won' | 'over'; readonly score: number }
  | { readonly kind: 'open' }
  | { readonly kind: 'pending' };

/** The erring side to move on a walked line: each of its replies the walk plays, most played first, or where the line ends. */
export type TheirTurn = { readonly end: LineEnd } | { readonly replies: readonly LineReply[] };

/** A reply of the erring side's on a walked line, and the line after it. */
export interface LineReply extends CountedShare {
  readonly uci: Uci;
  /** Its share of the band's games here, or a person's (`ofGames`), or Maia's estimate where too few reach the position (`repliesAt`). */
  readonly share: number;
  /** `share` is an estimate standing in for the source's counts (`Replies.estimated`). */
  readonly estimated?: true;
  /**
   * Its weight in the payoff, of the replies walked here: its share, and on
   * the best reply the games of every reply under `Limits.shareFloor` too.
   */
  readonly weight: number;
  /** What it gives away, where it is a mistake as a set-up's are judged (`SetupMistake`). */
  readonly cost?: number;
  readonly then: OurTurn;
}

/**
 * The punishing side to move on a walked line: the move the walk plays, with
 * what it gives away beside the best, or where the line ends; where it ends
 * in a concrete advantage, with the move that takes it: Stockfish's best,
 * never one picked by how often our side plays it.
 */
export type OurTurn =
  | { readonly end: LineEnd; readonly uci?: Uci }
  | { readonly uci: Uci; readonly cost: number; readonly then: TheirTurn };

/** The lines from a set-up as far as the answers go (`pending` where they stop), and how they end once every answer is in. */
interface PlayedLines {
  readonly lines: TheirTurn;
  readonly ends?: SetupEnds;
  /** `ends.won` rests on a move a person played once (`Outcome.once`). With `ends` only. */
  readonly wonOnce?: true;
}

/** How far a line from a set-up is played. */
interface Played {
  readonly node: Node;
  /** How many of the punishing side's moves are left before an unconverted line ends. */
  readonly left: number;
  /** The line's chance from the set-up. */
  readonly chance: number;
  /** A bound on the games reaching `node`. */
  readonly games: number | undefined;
  /** The positions the line went through that can come again: those since its last capture or pawn move, which no move takes back. */
  readonly passed: readonly PositionKey[];
}

/** `line` one move on, by `uci`, with what the move changes. */
function playOn(
  line: Played,
  uci: Uci,
  change: Partial<Pick<Played, 'left' | 'chance' | 'games'>>,
): Played {
  const node = legalChild(line.node, uci, 0);
  const passed = node.pos.halfmoves ? [...line.passed, line.node.key] : [];
  return { ...line, ...change, node, passed };
}

/**
 * Whether `line` is back at a position it went through, and so ends open: the
 * erring side, who answered there already, would answer the same again, so a
 * check repeated is no new chance. `gamesFrom` (./walk.ts) keeps the same rule
 * on a finished walk; these lines find their positions as the answers arrive.
 */
const cameBack = ({ node, passed }: Played) => passed.includes(node.key);

/**
 * Plays the lines from a set-up (`node`, with `games` a bound on the games
 * reaching it), judging the erring side's replies by `mistakesAt`, and asks
 * for the answers they lack. Each position's outcome is worked out once a
 * run, and every set-up whose lines pass through it reads that, so
 * transpositions and nested set-ups share the work: make one for a run.
 */
export function linesFrom(
  context: SetupContext,
  mistakesAt: MistakesAt,
): (node: Node, games: number | undefined) => PlayedLines {
  const { side, answers, limits, sketch } = context;
  const outcomes = new Map<string, Walked<OurTurn>>();
  /**
   * The punishing side to move. It plays its best move (and the guide's):
   * measured on the London's 6.Qa4 and the Stafford, a worse candidate never
   * won the comparison past the entering move. Kept per position, moves left,
   * thinness, chance and positions passed, so set-ups share it where their
   * lines meet; the chance is exact, since a line's cut at `lineFloor` depends
   * on it and a set-up must not get a result another computed at a different
   * chance.
   */
  const ours = (line: Played): Walked<OurTurn> => {
    if (cameBack(line)) return OPEN;
    const { node, left, chance, games, passed } = line;
    const id = [node.key, left, thinBy(games), chance, ...[...passed].sort()].join(' ');
    let known = outcomes.get(id);
    if (!known) outcomes.set(id, (known = outcomeOf(line)));
    return known;
  };
  const outcomeOf = (line: Played): Walked<OurTurn> => {
    const { node, left, chance } = line;
    const over = ended(node, side);
    if (over) return over;
    const analysis = sketch(node);
    if (!analysis) return PENDING;
    const here = bestScore(analysis, side);
    const kind = concreteEnd(node, analysis, context);
    if (kind) return leaf({ kind, score: here }, analysis.lines[0].uci);
    if (left === 0 || chance < limits.lineFloor) return OPEN;
    const guideMoves = answers.guideMoves?.(node) ?? [];
    const tried = triedMoves(analysis, guideMoves).map((uci) => ({
      uci,
      // What it gives away beside the best: `analysis` lists every move tried.
      cost: listedLoss(analysis, uci, side)!.loss,
      after: theirs(playOn(line, uci, { left: left - 1 })),
    }));
    if (!tried.length) return OPEN;
    // The move is settled once every tried move's lines are measured, or where only one is tried.
    if (tried.some(({ after }) => !after.outcome)) {
      if (tried.length > 1) return PENDING;
      const [{ uci, cost, after }] = tried;
      return { turn: { uci, cost, then: after.turn } };
    }
    // A move's costs count on its unconverted lines only.
    const worth = ({ after: { outcome }, cost }: (typeof tried)[number]) =>
      valueAt(outcome!, here) - outcome!.open * cost;
    const best = tried.reduce((most, move) => (worth(move) > worth(most) ? move : most));
    // The guide's move stays unless another does `GUIDE_MARGIN` better.
    const guide = tried.find(({ uci }) => uci === guideMoves[0]);
    const { after, uci, cost } = guide && worth(best) - worth(guide) < GUIDE_MARGIN ? guide : best;
    return { outcome: scaled(after.outcome!, 1, cost), turn: { uci, cost, then: after.turn } };
  };
  const theirs = (line: Played): Walked<TheirTurn> => {
    if (cameBack(line)) return OPEN;
    const { node, chance, games } = line;
    const over = ended(node, side);
    if (over) return over;
    const erring = erringMoves(node, games, context);
    if (!erring) return PENDING;
    const { moves, replies } = erring;
    if (!moves.length) return OPEN;
    // Judged as a set-up's mistakes are, so the payoff waits on their full searches too.
    const mistakes = mistakesAt(node, games);
    // Every reply is walked even before its mistakes are judged, so a round asks for all it can.
    const repliesWalked = moves.map(([uci, weight, bound]) => {
      const after = ours(playOn(line, uci, { chance: chance * weight, games: bound }));
      const cost = mistakes?.find((mistake) => mistake.uci === uci)?.cost;
      const reply: LineReply = {
        uci,
        share: replies.shares[uci] ?? 0,
        ...(replies.ofGames && { ofGames: replies.ofGames }),
        ...(replies.estimated && { estimated: true }),
        weight,
        ...(cost !== undefined && { cost }),
        then: after.turn,
      };
      return { reply, outcome: after.outcome && afterReply(after.outcome, reply) };
    });
    if (!mistakes) return PENDING;
    const knownOutcomes = repliesWalked.flatMap(({ outcome }) => outcome ?? []);
    return {
      ...(knownOutcomes.length === repliesWalked.length && { outcome: sum(knownOutcomes) }),
      turn: {
        replies: repliesWalked.map(({ reply }) => reply).sort((a, b) => b.share - a.share),
      },
    };
  };
  return (node, games) => {
    const { outcome, turn } = theirs({
      node,
      left: limits.setupMoves,
      chance: 1,
      games,
      passed: [],
    });
    return {
      lines: turn,
      ...(outcome && { ends: endsOf(outcome) }),
      ...(outcome?.once && { wonOnce: true }),
    };
  };
}

/**
 * The erring side's moves at `node` and their weights, each with a bound on
 * the games after it: each over the share floor, the rest of the games on
 * its best move. The replies are the counts, or Maia's estimate where too
 * few games reach `node` (`repliesAt`, which `games` bounds).
 */
function erringMoves(
  node: Node,
  games: number | undefined,
  context: SetupContext,
):
  | {
      readonly moves: readonly (readonly [Uci, number, number | undefined])[];
      readonly replies: Replies;
    }
  | undefined {
  const replies = repliesAt(node, games, context);
  const analysis = context.sketch(node);
  if (!replies || !analysis) return undefined;
  const best = analysis.lines[0]?.uci;
  const kept = Object.entries(replies.shares).filter(
    ([, share]) => share >= context.limits.shareFloor,
  );
  const after = (share: number) => replies.games && replies.games * share;
  const rest = 1 - kept.reduce((total, [, share]) => total + share, 0);
  const weighted: [Uci, number, number | undefined][] = kept.map(([uci, share]) => [
    uci,
    share,
    after(share),
  ]);
  if (best && rest > 0) {
    const at = weighted.findIndex(([uci]) => uci === best);
    const played = replies.shares[best] ?? 0;
    if (at < 0) weighted.push([best, rest, after(played)]);
    else weighted[at] = [best, weighted[at][1] + rest, weighted[at][2]];
  }
  const total = weighted.reduce((sum, [, share]) => sum + share, 0);
  return {
    moves: weighted.map(([uci, share, bound]) => [uci, share / total, bound] as const),
    replies,
  };
}

/** Where the game ends at `node`: mate where the punishing side gave it. */
function ended(node: Node, side: Color) {
  const result = resultAt(node);
  if (!result) return undefined;
  const score = scoreFor(resultEvaluation(result), side);
  return leaf({ kind: result.winner === side ? 'mate' : 'over', score });
}

/** How the line ends at `node` if the punishing side has a concrete advantage: a forced mate on sight, else `obviouslyWon`. */
const concreteEnd = (node: Node, analysis: Analysis, context: SetupContext) =>
  forSide(analysis.lines[0].evaluation.mate ?? 0, context.side) > 0
    ? ('mate' as const)
    : obviouslyWon(node, analysis, context)
      ? ('won' as const)
      : undefined;

/** The punishing side's moves the payoff walk tries past the entering move: Stockfish's best, and the guide's moves it lists. */
const triedMoves = (analysis: Analysis, guide: readonly Uci[]): Uci[] =>
  analysis.lines.flatMap(({ uci }, rank) =>
    uci && (rank === 0 || guide.includes(uci)) ? [uci] : [],
  );

/**
 * A move that punishes the mistake that led to `cue`, of those the payoff
 * walk tries there (`triedMoves`): the guide's first, else Stockfish's best.
 * Undefined until `cue` is searched, which the walk does for every mistake
 * of a set-up it measures.
 */
export function punishingReply(answers: Answers, cue: Node): Uci | undefined {
  const analysis = answers.analysis(cue);
  if (!analysis) return undefined;
  const guide = answers.guideMoves?.(cue) ?? [];
  const tried = triedMoves(analysis, guide);
  return guide.find((uci) => tried.includes(uci)) ?? tried[0];
}

/**
 * How the lines below a position end, under the punishing side's best
 * candidates: the share of lines that reach a concrete advantage
 * (`concreteShare`) and their summed share × score (`concrete`), the share of
 * lines that don't, and those lines' summed share × what the punishing side's
 * own moves gave away on them. It doesn't depend on the board, so set-ups
 * share it.
 */
interface Outcome {
  readonly concrete: number;
  readonly concreteShare: number;
  /** Every line in `concreteShare` goes through one move that a person played in one of their games. */
  readonly once?: true;
  readonly open: number;
  readonly cost: number;
}

/** `o`, the outcome from a set-up, as the means its payoff reads (`SetupEnds`). */
const endsOf = (o: Outcome): SetupEnds => ({
  won: o.concreteShare,
  score: o.concreteShare ? o.concrete / o.concreteShare : 0,
  cost: o.open ? o.cost / o.open : 0,
});

/** The outcome's expected score where an unconverted line counts at `base` less its costs. */
const valueAt = (o: Outcome, base: number) => o.concrete + o.open * base - o.cost;

const scaled = (o: Outcome, by: number, cost = 0): Outcome => ({
  ...o,
  concrete: o.concrete * by,
  open: o.open * by,
  cost: (o.cost + o.open * cost) * by,
  concreteShare: o.concreteShare * by,
});

/** `o`, the outcome after `reply`, as its part of the position's before it. */
function afterReply(o: Outcome, reply: LineReply): Outcome {
  const part = scaled(o, reply.weight);
  // The best reply's weight may hold other replies' games too, which say it isn't once.
  const own = reply.weight - reply.share < ROUNDING;
  return playedOnce(reply) && own ? { ...part, once: true } : part;
}

function sum(outcomes: readonly Outcome[]): Outcome {
  const winning = outcomes.filter((o) => o.concreteShare);
  return {
    concrete: outcomes.reduce((total, o) => total + o.concrete, 0),
    open: outcomes.reduce((total, o) => total + o.open, 0),
    cost: outcomes.reduce((total, o) => total + o.cost, 0),
    concreteShare: outcomes.reduce((total, o) => total + o.concreteShare, 0),
    // Two replies are two games.
    ...(winning.length === 1 && winning[0].once && { once: true }),
  };
}

/**
 * An outcome and the walked lines it sums. While answers below are missing
 * it has no outcome, and its lines stop where they are (`pending`).
 */
interface Walked<Turn> {
  readonly outcome?: Outcome;
  readonly turn: Turn;
}

/** A line that ends at `end`, its outcome read from it; `uci` takes a concrete advantage there. */
const leaf = (
  end: Exclude<LineEnd, { kind: 'pending' }>,
  uci?: Uci,
): Walked<{ end: LineEnd; uci?: Uci }> => ({
  outcome:
    end.kind === 'open'
      ? { concrete: 0, concreteShare: 0, open: 1, cost: 0 }
      : { concrete: end.score, concreteShare: 1, open: 0, cost: 0 },
  turn: { end, ...(uci && { uci }) },
});
const OPEN = leaf({ kind: 'open' });
/** A line whose answers are still missing: no outcome yet. */
const PENDING: Walked<{ end: LineEnd }> = { turn: { end: { kind: 'pending' } } };
