/**
 * A game beside the guides it goes through: whether each move is one a guide
 * plays, and where the game first stopped following it. Example: in a
 * Caro-Kann Advance game, 3...Bf5 is the guide's book move, 4.a3 isn't
 * among its replies, so it leaves the guide there. Pure, like the rest of
 * the review.
 */
import type { BookLabels } from '@/analysis/quality';
import { type Color, keyTurn, moverAt, opposite } from '@/game/replay';
import { type GameGuides, guidesAlong, type GuideSource, homeLesson } from '@/lesson/guides';
import { playsAsBook, type PositionKey, type Uci } from '@/lesson/lesson';
import {
  firstGuidePly,
  goesThrough,
  guidePath,
  type GuidePath,
  homeAt,
  type LessonIndex,
  namedPath,
} from '@/lesson/openings';
import { entryWithMoves, guideMoveAt } from '@/lesson/select';

/**
 * The guides that judge `line`, the `game` itself or one the learner tries
 * beside it: those it goes through, as the side of the lesson the address
 * `named`, else as the `learner`, or as the other side where only that has
 * any. A named lesson the game doesn't lead to judges them all.
 */
export function judgingGuides<Id extends string>(
  index: LessonIndex<Id>,
  learner: Color,
  named: Id | undefined,
  game: readonly Uci[],
  line = game,
): GuidePath<Id> {
  if (named === undefined) {
    const own = guidePath(index, learner, line);
    const others = guidePath(index, opposite(learner), line);
    return firstGuidePly(own) === undefined && firstGuidePly(others) !== undefined ? others : own;
  }
  const { side } = index[named];
  const path = guidePath(index, side, line);
  return goesThrough(guidePath(index, side, game), named) ? path : namedPath(path, named);
}

/**
 * Where a move stands against the guides at its position: one of their moves, or on
 * the way into a guide (`in`); none of those
 * in a position a guide covers (`left`); or played where no guide has
 * moves (`out`). Where a guide recommends a move for the guides' side, their
 * moves are the book moves; elsewhere, the moves they list.
 */
export type GuideStep = 'in' | 'left' | 'out';

/**
 * Where the game first stopped following the guide: the move that `left`
 * it, by its ply; or the move after which the guide `ended`, its line
 * having no moves further; or nowhere, as every move of the game `followed`
 * the guide.
 */
export type Departure =
  { readonly kind: 'left' | 'ended'; readonly ply: number } | { readonly kind: 'followed' };

/** A game against the guide: each move's `GuideStep` and where the game stopped following it. */
export interface Theory {
  /** `steps[n]` for the move from `plies[n]`. */
  readonly steps: readonly GuideStep[];
  /** `recommending[n]`: the guides that recommend a move for the side to play at `plies[n]`. */
  readonly recommending: readonly (readonly GuideSource[])[];
  readonly departure: Departure;
}

/**
 * The game `moves`, played from the starting position, against the `guides`
 * it goes through, each move against those at its position, or undefined
 * where the first have no moves when the game gets to them, so there is nothing
 * to compare with. The moves before the first guide leave none: 1.d4 e6 2.e4
 * is the French. Nor does one that leads from a guide into the next, unless a guide it was
 * played in recommends another: 3.Bc4 leaves the Vienna's 3.f4, whichever
 * lesson has the position after it.
 */
export function gameTheory(guides: GameGuides, moves: readonly Uci[]): Theory | undefined {
  const { path } = guides;
  const from = path.named === undefined ? firstGuidePly(path) : 0;
  if (from === undefined) return undefined;
  const keys = path.steps.map(({ key }) => key);
  // A named lesson the game doesn't lead to judges it alone.
  const named = path.named === undefined ? undefined : homeLesson(guides, 0);
  const judges = named ? keys.map(() => [named]) : guidesAlong(guides, moves.length);
  if (from < moves.length && !judges[from].some((guide) => entryWithMoves(guide, keys[from])))
    return undefined;
  const recommending = moves.map((_, n) =>
    n >= from && keyTurn(keys[n]) === path.side
      ? judges[n].filter(({ positions }) => positions[keys[n]]?.moves.some(playsAsBook))
      : [],
  );
  const leadsOn = (n: number) => !recommending[n].length && homeAt(path, n) !== homeAt(path, n + 1);
  const steps = moves.map((uci, n) =>
    n < from || leadsOn(n) ? 'in' : guideStep(judges[n], keys[n], uci, !!recommending[n].length),
  );
  const stopped = steps.findIndex((step) => step !== 'in');
  const departure: Departure =
    stopped === -1
      ? { kind: 'followed' }
      : { kind: steps[stopped] === 'left' ? 'left' : 'ended', ply: stopped };
  return { steps, recommending, departure };
}

/** Where `uci`, played at `key`, stands among `guides`: where one `recommends` a move, it must be one. */
function guideStep(
  guides: readonly GuideSource[],
  key: PositionKey,
  uci: Uci,
  recommends: boolean,
): GuideStep {
  if (!guides.some((guide) => entryWithMoves(guide, key))) return 'out';
  const played = guideMoveAt(guides, key, uci);
  const followed = !!played && (!recommends || playsAsBook(played.move));
  return followed ? 'in' : 'left';
}

/**
 * The ply of `learner`'s first move that left the guides where one they `studied` recommends
 * a move, the moment to retry with that guide's move; undefined while they
 * follow them, or where the guides are the other side's lessons, which
 * recommend no move of theirs. A move the review counts as book (`book`, another opening's
 * first move) picks that opening rather than leaving.
 */
export function learnerLeft(
  { steps, recommending }: Theory,
  learner: Color,
  book: BookLabels,
  studied: (guide: GuideSource) => boolean,
): number | undefined {
  const ply = steps.findIndex(
    (step, n) =>
      step === 'left' && moverAt(n) === learner && !book[n] && recommending[n].some(studied),
  );
  return ply === -1 ? undefined : ply;
}
