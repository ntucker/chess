/** Which of the app's lessons teach the moves of a position a learner keeps getting to, and what to play there. */
import { cached } from '@/lesson/cache';
import type { PositionKey, Uci } from '@/lesson/lesson';
import { goesThrough, guidePath, latestOpening, type LessonIndex } from '@/lesson/openings';
import type { LessonId, TaughtBy, TaughtMoves } from '@/resources/lesson';

import type { CostlyMove, RepeatedMove } from './lookOut';

/**
 * The position a repeated move is played in, and where to look for the moves taught there, in
 * order, until one has some: what several guides say is in their side's file; what a single one
 * says, in its lesson, which one of the learner's orders of moves leads to (`guidePath`).
 */
export function teachersOf(
  index: LessonIndex<LessonId>,
  { side, orders }: Pick<RepeatedMove, 'side' | 'orders'>,
): { readonly key: PositionKey; readonly teachers: ReadonlySet<TaughtBy> } {
  const there = orders.map((order) => guidePath(index, side, order).steps.at(-1)!);
  // One whose line ends there has nothing more to teach.
  const own = there.flatMap(({ guides, ends }) => guides.filter((id) => !ends?.includes(id)));
  return { key: there[0].key, teachers: new Set([side, ...own]) };
}

/** What to play in place of a costly move. */
export interface Suggestion {
  /** The order of moves to show and review the position by. */
  readonly line: readonly Uci[];
  /** Stockfish's best, or where lessons teach others in the position, one of theirs. */
  readonly instead: Uci;
  /** The lesson to review the game against, which takes `instead` for right where a lesson teaches it. */
  readonly lesson?: LessonId;
}

/**
 * What to play in place of a move that cost them, where lessons teach `taught`: a move the review
 * takes for right (`judgingGuides`), by their newest order of moves that has one.
 */
export function suggestion(
  index: LessonIndex<LessonId>,
  move: Pick<CostlyMove, 'side' | 'orders' | 'uci' | 'best'>,
  taught: TaughtMoves,
): Suggestion {
  for (const line of move.orders) {
    const found = creditedBy(index, line, move, taught);
    if (found) return { line, ...found };
  }
  const [line] = move.orders;
  return { line, instead: move.best, lesson: latestOpening(pathOf(index, line, move)) };
}

/**
 * The move `taught` to suggest in the review of `line` and their move, if it takes any for right. It
 * does where the game is in a guide that teaches it, and where the review names a lesson the game
 * never goes through.
 */
function creditedBy(
  index: LessonIndex<LessonId>,
  line: readonly Uci[],
  move: Pick<CostlyMove, 'side' | 'uci' | 'best'>,
  taught: TaughtMoves,
): Omit<Suggestion, 'line'> | undefined {
  const path = pathOf(index, line, move);
  const { picking, guides, opening } = path.steps[line.length];
  // Their move may go back to where an opening is picked, out of the one it was played in.
  const reviewed = latestOpening(path) ?? opening;
  const moves = (Object.entries(taught) as [Uci, readonly LessonId[]][]).flatMap(
    ([uci, teachers]) => {
      // Reviewed against the opening it is in, as any game is, where that is enough.
      if (reviewed && (picking || teachers.some((id) => guides.includes(id))))
        return [{ instead: uci, lesson: reviewed, teachers }];
      const lesson = teachers.find((id) => !goesThrough(path, id));
      return lesson ? [{ instead: uci, lesson, teachers }] : [];
    },
  );
  const found =
    moves.find(({ instead }) => instead === move.best) ??
    moves.find(({ teachers }) => opening && teachers.includes(opening)) ??
    moves.at(0);
  return found && { instead: found.instead, lesson: found.lesson };
}

/** The guides the game goes through as it is reviewed: `line`, then their move. */
const pathOf = (
  index: LessonIndex<LessonId>,
  line: readonly Uci[],
  { side, uci }: Pick<CostlyMove, 'side' | 'uci'>,
) =>
  // One array for each game, since `guidePath` keeps its answers by it.
  guidePath(
    index,
    side,
    cached(reviewedGames, line, uci, () => [...line, uci]),
  );
const reviewedGames = new WeakMap<readonly Uci[], Map<Uci, readonly Uci[]>>();
