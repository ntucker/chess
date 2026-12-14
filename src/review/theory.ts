/**
 * A game beside the lesson's guide: whether each move is one the guide
 * plays, where the game first stopped following it, and what the guide plays
 * in a position. Example: in a Caro-Kann Advance game, 3...Bf5 is the guide's
 * book move, 4.a3 isn't among its replies, so it leaves the guide there.
 * Pure, like the rest of the review.
 */
import type { BookLabel, BookLabels } from '@/analysis/quality';
import type { Color } from '@/game/replay';
import {
  type Lesson,
  type LessonMove,
  playsAsBook,
  type PositionKey,
  type Uci,
} from '@/lesson/lesson';
import { ALWAYS_LISTED, bookLabel, candidates, entryWithMoves, guideMove } from '@/lesson/select';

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
  const recommends = keys
    .slice(0, moves.length)
    .map((key, n) => recommended(lesson, key, moverAt(n)));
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

/** Whether the guide recommends a move for `mover` at `key`: the lesson's side, with a book move there. */
const recommended = (lesson: Lesson, key: PositionKey, mover: Color) =>
  mover === lesson.side && !!entryWithMoves(lesson, key)?.moves.some(playsAsBook);

/** Where `uci`, played at `key`, stands: where the guide `recommends` a move, it must be one. */
function guideStep(lesson: Lesson, key: PositionKey, uci: Uci, recommends: boolean): GuideStep {
  if (!entryWithMoves(lesson, key)) return 'out';
  const move = guideMove(lesson, key, uci);
  return move && (!recommends || playsAsBook(move)) ? 'in' : 'left';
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

/** One of the guide's moves in a position, as the review lists it. */
export interface GuideMove {
  readonly uci: Uci;
  readonly san: string;
  /** Its book label, on the lesson side's moves the guide recommends (`bookLabel`). */
  readonly label?: BookLabel;
  /** A mistake the guide marks: a trap for the side that plays it, an opportunity for the other. */
  readonly mistake?: true;
  /** What the lesson says it does: its first note. */
  readonly note?: string;
}

/**
 * The guide's moves for `mover` in the position `key`. Where it recommends
 * moves for them, those and the mistakes it marks; elsewhere, in the order
 * the lesson lists them for an opponent in rating band `band`
 * (`candidates`), and past the first `ALWAYS_LISTED`, only marked
 * mistakes and `played`. Example: after 1.e4 c6 a Caro-Kann guide lists 5
 * of its 24 replies.
 */
export function guideMoves(
  lesson: Lesson,
  key: PositionKey,
  mover: Color,
  band: number | undefined,
  played?: Uci,
): GuideMove[] {
  // Where it recommends moves, those and its mistakes; elsewhere the first few, its mistakes and the move played.
  const recommends = recommended(lesson, key, mover);
  const listed = ({ move }: { readonly move: LessonMove }, n: number) =>
    recommends
      ? playsAsBook(move) || !!move.mistake
      : n < ALWAYS_LISTED || !!move.mistake || move.uci === played;
  return candidates(lesson, key, band)
    .filter(listed)
    .map(({ move, san }) => {
      const label = bookLabel(move);
      const note = move.notes?.[0]?.text;
      return {
        uci: move.uci,
        san,
        ...(label && { label }),
        ...(move.mistake && { mistake: true as const }),
        ...(note && { note }),
      };
    });
}
