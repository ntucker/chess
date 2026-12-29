/** Which of the app's lessons teach the moves of a position a learner keeps getting to, and what to play there. */
import type { Uci } from '@/lesson/lesson';
import { goesThrough, guidePath, type LessonIndex, lessonOf } from '@/lesson/openings';
import type { LessonId, TaughtBy, TaughtMoves } from '@/resources/lesson';

import type { CostlyMove, RepeatedMove } from './lookOut';

/**
 * Where to look for the moves taught in `move`'s position, in order, until one has some: what
 * several guides say is in their side's file; what a single one says, in its lesson, which one of
 * the learner's orders of moves leads to (`guidePath`).
 */
export const teachersOf = (
  index: LessonIndex<LessonId>,
  { side, orders }: Pick<RepeatedMove, 'side' | 'orders'>,
): ReadonlySet<TaughtBy> =>
  new Set([
    side,
    ...orders.flatMap((order) => {
      const { guides, ends } = guidePath(index, side, order).steps.at(-1)!;
      // One whose line ends there has nothing more to teach.
      return guides.filter((id) => !ends?.includes(id));
    }),
  ]);

/** What to play in place of a costly move. */
export interface Suggestion {
  /** Stockfish's best, or where lessons teach others in the position, one of theirs. */
  readonly instead: Uci;
  /** The lesson to review the game against, which takes `instead` for right where a lesson teaches it. */
  readonly lesson?: LessonId;
}

/**
 * What to play in place of a move that cost them, where lessons teach `taught`: a move the review
 * takes for right (`judgingGuides`). It does where the game is in a guide that teaches it, and where
 * the review names a lesson the game never goes through.
 */
export function suggestion(
  index: LessonIndex<LessonId>,
  { side, line, played, best }: Pick<CostlyMove, 'side' | 'line' | 'played' | 'best'>,
  taught: TaughtMoves,
): Suggestion {
  const path = guidePath(index, side, played);
  const { picking, guides, opening } = path.steps[line.length];
  const reviewed = lessonOf(index, side, played);
  const moves = (Object.entries(taught) as [Uci, readonly LessonId[]][]).flatMap(
    ([uci, teachers]) => {
      // Reviewed against the opening it is in, as any game is, where that is enough.
      if (reviewed && (picking || teachers.some((id) => guides.includes(id))))
        return [{ instead: uci, lesson: reviewed, teachers }];
      const lesson = teachers.find((id) => !goesThrough(path, id));
      return lesson ? [{ instead: uci, lesson, teachers }] : [];
    },
  );
  const { instead, lesson } = moves.find((move) => move.instead === best) ??
    moves.find(({ teachers }) => opening && teachers.includes(opening)) ??
    moves[0] ?? { instead: best, lesson: reviewed };
  return { instead, lesson };
}
