/**
 * A game beside the lesson's guide: whether each move is one the guide
 * plays, and where the game first stopped following it. Example: in a Caro-Kann Advance game, 3...Bf5 is the guide's
 * book move, 4.a3 isn't among its replies, so it leaves the guide there.
 * Pure, like the rest of the review.
 */
import type { BookLabels } from '@/analysis/quality';
import { type Color, keyTurn } from '@/game/replay';
import { type Lesson, playsAsBook, type PositionKey, type Uci } from '@/lesson/lesson';
import { entryWithMoves, guideMove } from '@/lesson/select';

/**
 * Where a move stands against the guide: one of the guide's moves (`in`),
 * not one of them in a position the guide covers (`left`), or played where
 * the guide has no moves (`out`). Where the guide recommends a move for the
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
 * The game `moves`, played from the starting position, against `lesson`'s
 * guide, or undefined where the guide has no moves at the game's start, so
 * there is nothing to compare with. `keys` are the game's positions' keys
 * (`lineKeys`).
 */
export function gameTheory(
  lesson: Lesson,
  moves: readonly Uci[],
  keys: readonly PositionKey[],
): Theory | undefined {
  const recommends = keys.slice(0, moves.length).map((key) => recommended(lesson, key));
  const steps = moves.map((uci, n) => guideStep(lesson, keys[n], uci, recommends[n]));
  if (steps[0] === 'out') return undefined;
  const first = steps.findIndex((step) => step !== 'in');
  const departure: Departure =
    first === -1
      ? { kind: 'followed' }
      : { kind: steps[first] === 'left' ? 'left' : 'ended', ply: first };
  return { steps, recommends, departure };
}

/** The side that plays the move from `plies[ply]` of a game from the starting position. */
const moverAt = (ply: number): Color => (ply % 2 === 0 ? 'white' : 'black');

/** Whether the guide recommends a move at `key`: the lesson's side to move, with a book move there. */
const recommended = (lesson: Lesson, key: PositionKey) =>
  keyTurn(key) === lesson.side && !!entryWithMoves(lesson, key)?.moves.some(playsAsBook);

/** Where `uci`, played at `key`, stands: where the guide `recommends` a move, it must be one. */
function guideStep(lesson: Lesson, key: PositionKey, uci: Uci, recommends: boolean): GuideStep {
  if (!entryWithMoves(lesson, key)) return 'out';
  const move = guideMove(lesson, key, uci);
  const followed = !!move && (!recommends || playsAsBook(move));
  return followed ? 'in' : 'left';
}

/**
 * The ply of `learner`'s first move that left the guide where it recommends
 * a move, the moment to retry with the guide's move; undefined while they
 * follow it, or where the guide is the other side's lesson, which
 * recommends no move of theirs. A move the review counts as book (`book`,
 * another opening's first move) picks that opening rather than leaving.
 */
export function learnerLeft(
  { steps, recommends }: Theory,
  learner: Color,
  book: BookLabels,
): number | undefined {
  const ply = steps.findIndex(
    (step, n) => step === 'left' && moverAt(n) === learner && recommends[n] && !book[n],
  );
  return ply === -1 ? undefined : ply;
}
