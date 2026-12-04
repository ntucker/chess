/**
 * The opportunity finder: where a real opponent is likely to play a bad move.
 * An opportunity is taught in three acts: the setup (the line to a position
 * where the erring side moves), the cue (its mistake, and the replies that
 * punish it) and the payoff (play on until the win is obvious).
 *
 * `findOpportunities` is a pure function of the answers the host has so far,
 * like the review's `nextSearch`: it returns the finds those answers confirm
 * and the answers still missing, most useful first. The host gets one or more
 * of them and asks again; there is no queue to keep in step. The import script
 * answers from lichess and Node Stockfish, the app from its store.
 */
import { judgement, MISTAKE_LOSS, moveLoss } from '@/analysis/quality';
import {
  type Analysis,
  type FinalAnalysis,
  forSide,
  isFinal,
  scoreFor,
  sketchOnly,
} from '@/evaluation/evaluation';
import type { Color } from '@/game/replay';
import type { PositionKey, Uci } from '@/lesson/lesson';

import { gainIfKnown } from './gain';
import { type Limits, LIMITS } from './limits';
import { type Disagreement, payoff } from './payoff';
import {
  type Answers,
  append,
  type Context,
  legalChild,
  type Node,
  punishingLoss,
  type Replies,
  repliesAt,
  type Reply,
  type Request,
  requestLog,
  Walk,
} from './walk';

/** A confirmed opportunity. Everything here is derived from the answers. */
export interface Find {
  /** Act I: the moves from the start to the position where the erring side moves. */
  readonly line: readonly Uci[];
  /** The erring side's mistake. */
  readonly mistake: Uci;
  /** The punishing replies the cue accepts (`acceptedReplies`), best first. */
  readonly replies: readonly Uci[];
  /** Act III: the moves after the best reply (`payoff`). */
  readonly payoff: readonly Uci[];
  /** Where the guide and Stockfish differ for the punishing side in Act III (`Payoff`), indexing `payoff`. */
  readonly disagreements: readonly Disagreement[];
  /** The punishing side's expected score (0 to 1) where Act III ends. */
  readonly end: number;
  /** Whether the cue's best reply alone keeps the learner clearly better, against best defence. */
  readonly holds: boolean;
  /** The share of games set up to play into the cue: at a position one move from it (`reachOf`). */
  readonly reach: number;
  /**
   * Whether the guide's moves alone lead the punishing side here. Only such
   * a find goes into a lesson; the rest are evidence for a later finder that
   * opens anywhere.
   */
  readonly onGuide: boolean;
  /** The guide's move at the cue where the cue doesn't accept it (`acceptedReplies`): a person looks at it. */
  readonly guideReply?: Uci;
  /** Of the games `reach` counts, the share that play into the cue. */
  readonly share: number;
  /** The expected score (0 to 1) the mistake gives away, from full searches: the mistake gate, carried into the lesson's mark; not ranked. */
  readonly cost: number;
  /** The share of games at the cue that play an accepted reply (Maia's, where few games reach it); absent where the cue is thin and nothing estimates it. */
  readonly found?: number;
  /** What knowing the cue is worth per game at it (`gainIfKnown`). */
  readonly gain: number;
  /** Set where the gain is an estimate: the cue is thin and nothing estimates it, or its measured replies cover under half. */
  readonly estimate?: true;
  /** `reach` × `share` × `gain` (`findScore`): the expected score knowing the opportunity is worth per game. */
  readonly score: number;
}

/** A find before the walk is done: what depends on every move order that reaches it comes last. */
type Confirmed = Omit<Find, 'reach' | 'onGuide' | 'score'>;

export interface FinderInput {
  /** Where the line starts, as a FEN. */
  readonly start: string;
  /** The moves from `start` to where the finder opens. */
  readonly line: readonly Uci[];
  /** The side looking for opportunities: the one that punishes. */
  readonly side: Color;
  readonly answers: Answers;
  readonly limits?: Partial<Limits>;
}

/** A position where the walk ended because it is thin, and the share of games that reach it. */
export type ThinEnd = Pick<Node, 'line' | 'key' | 'reach'>;

export interface FinderResult {
  /** Finds on the guide, best first (`byScore`), each leaving the learner clearly better where Act III ends. */
  readonly finds: readonly Find[];
  /** Finds on the guide where Act III ends short of clearly better (`keepScore`), best first. */
  readonly dropped: readonly Find[];
  /** Finds off the guide, kept or not, best first: evidence only, never written into a lesson. */
  readonly offGuide: readonly Find[];
  /** Where the walk ended thin, most reached first. */
  readonly thin: readonly ThinEnd[];
  /** The answers still missing, most useful first. Empty once the walk is done. */
  readonly requests: readonly Request[];
}

/**
 * The opportunities the answers so far confirm, and the answers still
 * missing. The walk goes from where the finder opens, most reached position
 * first. Where the erring side moves, every reply over the share floor is
 * screened with a sketch; one at or over the mistake limit is confirmed with
 * full searches of the positions before and after it, and becomes a find once
 * its cue's replies and its payoff are known. Other replies go on, as does the
 * punishing side's move (its own moves, else Stockfish's best). A mistake
 * whose punishment nearly everyone finds (gain under `minGain`) is no find,
 * and the walk goes on past it. The walk (`Walk`) stops where the game is
 * over, at thin positions, below the reach floor and past the ply cap; a
 * position reached again is not walked again, though its reach counts every
 * way in (`reachOf`), and a cue several mistakes lead to is one find.
 */
export function findOpportunities({
  start,
  line,
  side,
  answers,
  limits: given,
}: FinderInput): FinderResult {
  const limits = { ...LIMITS, ...given };
  const { requests, ask } = requestLog();
  const context: Context = { side, answers, limits, ask };

  const walk = new Walk(start, line, context);
  const finds = new Map<PositionKey, { confirmed: Confirmed; from: PositionKey; next: Node }[]>();
  for (const node of walk) {
    if (node.pos.turn === side) {
      const { ucis, guided } = punishingMoves(node, context);
      for (const uci of ucis) walk.play(node, uci, guided);
      continue;
    }
    const replies = walk.replies(node);
    if (!replies || replies === 'thin') continue;
    for (const { reply, confirmed } of erringSteps(node, replies, context)) {
      walk.follow(node, reply, !!confirmed);
      if (confirmed) append(finds, reply.next.key, { confirmed, from: node.key, next: reply.next });
    }
  }
  // The walk plays from positions up to `maxPlies` past the opening, so a cue can be a move further.
  const reach = walk.reachOf();
  const cueReach = walk.reachOf(limits.maxPlies + 1);
  const setUps = new Map<PositionKey, PositionKey[]>();
  for (const { from, to, chosen } of walk.moves) if (!chosen) append(setUps, to, from);
  const sorted = [...finds]
    // Only the mistakes the walk still holds: a lift may have forgotten the rest (`Walk.holds`).
    .flatMap(([cue, all]) => {
      const ways = all.filter(({ next }) => walk.holds(next));
      return ways.length ? [[cue, ways] as const] : [];
    })
    .map(([cue, ways]): Find => {
      // On the guide if the guide's moves alone lead to one of its mistakes.
      const onGuide = ways.some(({ from }) => reach(from, true) > 0);
      const games = (keys: PositionKey | readonly PositionKey[]) => reach(keys, onGuide);
      // A cue several mistakes lead to is one find, shown by the one most games play.
      const played = ({ confirmed, from }: (typeof ways)[number]) => games(from) * confirmed.share;
      const { confirmed } = ways.reduce((most, way) => (played(way) > played(most) ? way : most));
      // Every way counts: the games set up to play into the cue, and of those, the share that do.
      const setUp = games(setUps.get(cue)!);
      const share = cueReach(cue, onGuide) / setUp;
      return {
        ...confirmed,
        reach: setUp,
        share,
        onGuide,
        score: findScore(setUp, share, confirmed.gain),
      };
    })
    .sort(byScore);
  const thin = walk.thin
    .map(({ line, key }) => ({ line, key, reach: reach(key, false) }))
    .sort((a, b) => b.reach - a.reach);
  const kept = (find: Find) => keeps(find, limits);
  const guided = sorted.filter((find) => find.onGuide);
  return {
    finds: guided.filter(kept),
    dropped: guided.filter((find) => !kept(find)),
    offGuide: sorted.filter((find) => !find.onGuide),
    thin,
    requests,
  };
}

/**
 * The punishing side's moves at `node`, and whether the guide gave them: the
 * guide's, else Stockfish's best; none until known.
 */
function punishingMoves(
  node: Node,
  { answers, ask }: Context,
): { ucis: readonly Uci[]; guided: boolean } {
  const guide = answers.guideMoves?.(node);
  if (guide?.length) return { ucis: guide, guided: true };
  const analysis = sketchOnly(answers.analysis(node));
  if (!analysis) {
    ask('sketch', node);
    return { ucis: [], guided: false };
  }
  const best = analysis.lines[0]?.uci;
  return { ucis: best ? [best] : [], guided: false };
}

/** A reply where the erring side moves, and the find it makes once confirmed (else the walk goes on from it). */
interface ErringStep {
  readonly reply: Reply;
  readonly confirmed?: Confirmed;
}

/**
 * The erring side's `replies` at `node` (`Walk.replies`) that are judged:
 * each a find once confirmed, or a reply to walk on from. A reply still being
 * judged is neither.
 */
function erringSteps(node: Node, replies: readonly Reply[], context: Context): ErringStep[] {
  const { answers, limits, ask } = context;
  const before = sketchOnly(answers.analysis(node));
  if (!before) {
    ask('sketch', node);
    return [];
  }
  return replies.flatMap((reply): ErringStep[] => {
    const { uci, share, next: cue } = reply;
    const after = sketchOnly(answers.analysis(cue));
    if (!after) {
      ask('sketch', cue);
      return [];
    }
    const screened = moveLoss(before, after, uci, node.pos.turn);
    if (!screened || screened.loss < MISTAKE_LOSS) return [{ reply }];
    const confirmed = confirm({ node, before }, { cue, after }, share, context);
    if (confirmed === 'pending') return [];
    // A mistake not worth knowing is no find: the walk goes on past it.
    if (!confirmed || !worthKnowing(confirmed, limits)) return [{ reply }];
    return [{ reply, confirmed }];
  });
}

/**
 * Whether knowing the punishment is worth a find: its gain reaches
 * `minGain`, or the gain is only an estimate (a thin cue, or too few of its
 * replies measured), which isn't enough to rule it out.
 */
const worthKnowing = ({ gain, estimate }: Confirmed, { minGain }: Limits) =>
  estimate || gain >= minGain;

/**
 * The find the mistake into `cue` makes once full searches confirm it:
 * undefined if they don't, `'pending'` while an answer is missing.
 */
function confirm(
  { node, before }: { node: Node; before: Analysis },
  { cue, after }: { cue: Node; after: Analysis },
  share: number,
  context: Context,
): Confirmed | undefined | 'pending' {
  const { side, answers, limits, ask } = context;
  if (!isFinal(before)) ask('full', node);
  if (!isFinal(after)) ask('full', cue);
  if (!isFinal(before) || !isFinal(after)) return 'pending';
  const mistake = cue.line.at(-1)!;
  const cost = moveLoss(before, after, mistake, node.pos.turn)!.loss;
  if (cost < MISTAKE_LOSS) return undefined;
  const replies = acceptedReplies(before, after, side);
  const played = repliesAt(cue, undefined, context);
  const best = legalChild(cue, replies[0], 0);
  const rest = payoff(best, { before, cue: after }, context);
  const known = played && cueGain(cue, after, played, context);
  if (!played || !rest || !known) return 'pending';
  const found = played.thin
    ? undefined
    : replies.reduce((sum, uci) => sum + (played.shares[uci] ?? 0), 0);
  const { gain, estimate } = known;
  const guideReply = answers.guideMoves?.(cue)?.[0];
  return {
    line: node.line,
    mistake,
    replies,
    payoff: rest.moves,
    disagreements: rest.disagreements,
    end: rest.end,
    holds: scoreFor(after.lines[0].evaluation, side) >= limits.keepScore,
    ...(guideReply !== undefined && !replies.includes(guideReply) && { guideReply }),
    share,
    cost,
    ...(found !== undefined && { found }),
    gain,
    ...(estimate && { estimate: true as const }),
  };
}

/**
 * What knowing the cue is worth where its band plays `played` there
 * (`gainIfKnown`), from `after`, the cue's final analysis, and whether that
 * is an estimate (Rules); undefined while a reply awaits its full search.
 * The importer calls it again for each band's replies at a find's cue.
 */
export function cueGain(
  cue: Node,
  after: FinalAnalysis,
  played: Replies,
  context: Context,
): { readonly gain: number; readonly estimate: boolean } | undefined {
  const losses = replyLosses(cue, after, played.shares, context);
  if (!losses) return undefined;
  const { gain, covered } = gainIfKnown(played.shares, losses);
  return { gain, estimate: played.thin || covered < context.limits.estimateCoverage };
}

/**
 * Each reply the band plays at the cue over the share floor, with what it
 * gives away beside the best (`moveLoss`); undefined while a reply the cue's
 * analysis doesn't list awaits its full search.
 */
function replyLosses(
  cue: Node,
  after: FinalAnalysis,
  shares: Readonly<Record<Uci, number>>,
  context: Context,
): Record<Uci, number> | undefined {
  const losses: Record<Uci, number> = {};
  let pending = false;
  for (const [uci, share] of Object.entries(shares)) {
    if (share < context.limits.shareFloor) continue;
    const judged = punishingLoss(cue, after, uci, context);
    if (judged === 'pending') pending = true;
    else if (judged) losses[uci] = judged.loss;
  }
  return pending ? undefined : losses;
}

/**
 * The replies the cue accepts, from its final analysis `after`: the moves it
 * lists that label best or good and still gain at least the mistake limit
 * beside `before`, the final analysis of the position before the mistake.
 * The best one always counts, so a cue has one even when the two searches
 * disagree a little.
 */
export function acceptedReplies(before: FinalAnalysis, after: FinalAnalysis, side: Color): Uci[] {
  const base = forSide(before.lines[0].evaluation.score, side);
  return after.lines.flatMap(({ uci, evaluation }, rank) => {
    if (!uci) return [];
    const quality = judgement(after, undefined, uci, side)?.quality;
    const good = quality === 'best' || quality === 'good';
    const kept = forSide(evaluation.score, side) - base >= MISTAKE_LOSS;
    return rank === 0 || (good && kept) ? [uci] : [];
  });
}

/**
 * A find's score: the share of games set up for its trap (by every move
 * order) × the share of those that walk into it × its gain in the band, what
 * knowing it is worth per game, as an expected score (0 to 1). The lesson's
 * list ranks by it too.
 */
export const findScore = (reach: number, share: number, gain: number) => reach * share * gain;

/**
 * Best first: the higher score (the unscored last), on a tie the more
 * reached, then by the moves `through` the mistake, so the order is stable.
 * The finder and the lesson's list rank alike.
 */
export const rankBy =
  <T extends { readonly score?: number; readonly reach?: number }>(
    through: (item: T) => readonly Uci[],
  ) =>
  (a: T, b: T) =>
    (b.score ?? -1) - (a.score ?? -1) ||
    (b.reach ?? -1) - (a.reach ?? -1) ||
    through(a).join(' ').localeCompare(through(b).join(' '));

export const byScore = rankBy<Find>(({ line, mistake }) => [...line, mistake]);

/** Whether `find` leaves the punishing side clearly better where Act III ends: a find worth keeping. */
export const keeps = (find: Find, limits: Pick<Limits, 'keepScore'> = LIMITS) =>
  find.end >= limits.keepScore;
