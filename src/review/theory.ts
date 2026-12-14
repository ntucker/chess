/**
 * A game beside the lesson's guide: whether each move is one the guide
 * plays, where the game first stopped following it, and what the guide plays
 * in a position. Example: in a Caro-Kann Advance game, 3...Bf5 is the guide's
 * book move, 4.a3 isn't among its replies, so it leaves the guide there.
 * Pure, like the rest of the review.
 */
import type { BookLabel } from '@/analysis/quality';
import type { Color } from '@/game/replay';
import type { Lesson, PositionKey, Uci } from '@/lesson/lesson';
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
 * having no moves further; or nowhere, as the game `followed` the guide to
 * its last move.
 */
export type Departure =
  { readonly kind: 'left' | 'ended'; readonly ply: number } | { readonly kind: 'followed' };

/** A game against the guide: each move's `GuideStep` and where the game stopped following it. */
export interface Theory {
  /** `steps[n]` for the move from `plies[n]`. */
  readonly steps: readonly GuideStep[];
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
  const steps = moves.map((uci, n) => guideStep(lesson, keys[n], uci, moverAt(n)));
  if (steps[0] === 'out') return undefined;
  const first = steps.findIndex((step) => step !== 'in');
  const departure: Departure =
    first === -1
      ? { kind: 'followed' }
      : { kind: steps[first] === 'left' ? 'left' : 'ended', ply: first };
  return { steps, departure };
}

/** The side that plays the move from `plies[ply]` of a game from the starting position. */
const moverAt = (ply: number): Color => (ply % 2 === 0 ? 'white' : 'black');

function guideStep(lesson: Lesson, key: PositionKey, uci: Uci, mover: Color): GuideStep {
  const entry = entryWithMoves(lesson, key);
  if (!entry) return 'out';
  const move = guideMove(lesson, key, uci);
  const booked = mover === lesson.side && entry.moves.some((listed) => bookLabel(listed));
  return (booked ? bookLabel(move) : move) ? 'in' : 'left';
}

/**
 * The ply of `learner`'s first move that left the guide (`left`), the
 * moment to retry with the guide's move; undefined while they follow it,
 * or once it has no moves to compare with.
 */
export function learnerLeft({ steps }: Theory, learner: Color): number | undefined {
  const ply = steps.findIndex((step, n) => step === 'left' && moverAt(n) === learner);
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
 * The guide's moves in the position `key`, in the order the lesson lists
 * them for an opponent in rating band `band` (`candidates`): past the first
 * `ALWAYS_LISTED`, only book moves, marked mistakes and `played`. Example:
 * after 1.e4 c6 a Caro-Kann guide lists 5 of its 24 replies.
 */
export function guideMoves(
  lesson: Lesson,
  key: PositionKey,
  band: number | undefined,
  played?: Uci,
): GuideMove[] {
  return candidates(lesson, key, band)
    .filter(({ move }, n) => n < ALWAYS_LISTED || move.book || move.mistake || move.uci === played)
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
