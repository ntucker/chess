/** Which of the app's lessons teach the moves of a position a learner keeps getting to, and what to play there. */
import type { Uci } from '@/lesson/lesson';
import { guidesOf, type LessonIndex, lessonOf, lessonsAt } from '@/lesson/openings';
import type { LessonId, TaughtBy, TaughtMoves } from '@/resources/lesson';

import type { CostlyMove, RepeatedMove } from './lookOut';

/**
 * Where to look for the moves taught in `move`'s position, in order, until one has some: what
 * several guides say is in their side's file; what a single one says, in its lesson, which the
 * table of guides names or one of the learner's orders of moves leads to. A lesson with the
 * position past the table that none of their orders leads to isn't found.
 */
export const teachersOf = (
  index: LessonIndex<LessonId>,
  { side, position, orders }: Pick<RepeatedMove, 'side' | 'position' | 'orders'>,
): ReadonlySet<TaughtBy> =>
  new Set([
    side,
    ...lessonsAt(index, side, position),
    ...orders.flatMap((order) => lessonOf(index, side, order) ?? []),
  ]);

/** What to play in place of a costly move. */
export interface Suggestion {
  /** Stockfish's best, or where lessons teach others in the position, one of theirs. */
  readonly instead: Uci;
  /** The lesson whose review takes `instead` for right, else the one the game is in after the move, if any. */
  readonly lesson?: LessonId;
}

/**
 * What to play in place of a move that cost them, where lessons teach `taught`: a move of the guide
 * the game is in, else of one its review can be held against. A review follows the guides the game
 * goes through, so one the game went through and left (`judgingGuides`) says nothing there.
 */
export function suggestion(
  index: LessonIndex<LessonId>,
  { side, line, played, best }: Pick<CostlyMove, 'side' | 'line' | 'played' | 'best'>,
  taught: TaughtMoves,
): Suggestion {
  const current = lessonOf(index, side, line);
  const through = new Set(guidesOf(index, side, played).map(({ id }) => id));
  const moves = (Object.entries(taught) as [Uci, readonly LessonId[]][]).flatMap(
    ([uci, lessons]) => {
      const lesson = current && lessons.includes(current) ? current : undefined;
      const other = lessons.find((id) => !through.has(id));
      return lesson || other ? [{ uci, lesson: (lesson ?? other)! }] : [];
    },
  );
  const ofCurrent = moves.filter(({ lesson }) => lesson === current);
  const usable = ofCurrent.length ? ofCurrent : moves;
  const chosen = usable.find(({ uci }) => uci === best) ?? usable[0];
  return chosen
    ? { instead: chosen.uci, lesson: chosen.lesson }
    : { instead: best, lesson: lessonOf(index, side, played) };
}
