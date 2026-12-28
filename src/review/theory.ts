/**
 * A game beside the lesson's guide: whether each move is one the guide
 * plays, and where the game first stopped following it. Example: in a
 * Caro-Kann Advance game, 3...Bf5 is the guide's book move, 4.a3 isn't
 * among its replies, so it leaves the guide there. Pure, like the rest of
 * the review.
 */
import type { BookLabels } from '@/analysis/quality';
import { type Color, keyTurn, moverAt } from '@/game/replay';
import type { LessonStretch } from '@/lesson/guides';
import { type Lesson, playsAsBook, type PositionKey, type Uci } from '@/lesson/lesson';
import {
  guideAt,
  guidesOf,
  guidesOfEither,
  type GuideStretch,
  type LessonIndex,
} from '@/lesson/openings';
import { entryWithMoves, guideMove } from '@/lesson/select';

/**
 * The guides that judge `line`, the `game` itself or one the learner tries
 * beside it: those it goes through, as the side of the lesson the address
 * `named`, else as the `learner`, else as the other side. A named lesson the
 * game doesn't lead to judges them all.
 */
export function judgingGuides<Id extends string>(
  index: LessonIndex<Id>,
  learner: Color,
  named: Id | undefined,
  game: readonly Uci[],
  line = game,
): readonly GuideStretch<Id>[] {
  if (named === undefined) return guidesOfEither(index, learner, line);
  const { side } = index[named];
  const leadsThere = guidesOf(index, side, game).some(({ id }) => id === named);
  return leadsThere ? guidesOf(index, side, line) : [{ id: named, ply: 0 }];
}

/**
 * Where a move stands against the guide: one of the guide's moves, or on the
 * way into a guide (`in`), not one of them in a position the guide covers
 * (`left`), or played where the guide has no moves (`out`). Where the guide recommends a move for the
 * lesson's side, its moves are the book moves; elsewhere, the moves it lists.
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
  /** `recommends[n]`: whether the guide recommends a move for the side to play at `plies[n]`. */
  readonly recommends: readonly boolean[];
  readonly departure: Departure;
}

/**
 * The game `moves`, played from the starting position, against the `guides`
 * it goes through, each move against the one it was played in, or undefined
 * where the first has no moves when the game gets to it, so there is nothing
 * to compare with. The moves before the first guide leave none: 1.d4 e6 2.e4
 * is the French. Nor does one that leads from a guide into the next, unless
 * the guide it was played in recommends another: 3.Bc4 leaves the Vienna's
 * 3.f4, whichever lesson has the position after it. `keys` are the game's
 * positions' keys (`lineKeys`).
 */
export function gameTheory(
  guides: readonly LessonStretch[],
  moves: readonly Uci[],
  keys: readonly PositionKey[],
): Theory | undefined {
  const from = guides[0]?.ply;
  if (from === undefined) return undefined;
  const lessonAt = (n: number) => guideAt(guides, n)?.lesson;
  const recommends = moves.map((_, n) => recommended(lessonAt(n), keys[n]));
  if (from < moves.length && !entryWithMoves(guides[0].lesson, keys[from])) return undefined;
  const leadsOn = (n: number) => !recommends[n] && guides.some(({ ply }) => ply === n + 1);
  const steps = moves.map((uci, n) =>
    n < from || leadsOn(n) ? 'in' : guideStep(lessonAt(n), keys[n], uci, recommends[n]),
  );
  const first = steps.findIndex((step) => step !== 'in');
  const departure: Departure =
    first === -1
      ? { kind: 'followed' }
      : { kind: steps[first] === 'left' ? 'left' : 'ended', ply: first };
  return { steps, recommends, departure };
}

/** Whether the guide recommends a move at `key`: the lesson's side to move, with a book move. */
const recommended = (lesson: Lesson | undefined, key: PositionKey) =>
  keyTurn(key) === lesson?.side && !!entryWithMoves(lesson, key)?.moves.some(playsAsBook);

/** Where `uci`, played at `key`, stands: where the guide `recommends` a move, it must be one. */
function guideStep(
  lesson: Lesson | undefined,
  key: PositionKey,
  uci: Uci,
  recommends: boolean,
): GuideStep {
  if (!lesson || !entryWithMoves(lesson, key)) return 'out';
  const move = guideMove(lesson, key, uci);
  const followed = !!move && (!recommends || playsAsBook(move));
  return followed ? 'in' : 'left';
}

/**
 * The ply of `learner`'s first move that left the guide where it recommends
 * a move, the moment to retry with the guide's move; undefined while they
 * follow it, or where the guide is the other side's lesson, which
 * recommends no move of theirs, or one they never `studied`, by the ply of
 * the move. A move the review counts as book (`book`, another opening's
 * first move) picks that opening rather than leaving.
 */
export function learnerLeft(
  { steps, recommends }: Theory,
  learner: Color,
  book: BookLabels,
  studied: (ply: number) => boolean,
): number | undefined {
  const ply = steps.findIndex(
    (step, n) =>
      step === 'left' && moverAt(n) === learner && recommends[n] && !book[n] && studied(n),
  );
  return ply === -1 ? undefined : ply;
}
