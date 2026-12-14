/**
 * A game beside the lesson's guide: whether each move is one the guide
 * plays, where the game first stopped following it, and what the guide plays
 * in a position. Example: in a Caro-Kann Advance game, 6.Be3 is the guide's
 * move, 6...Qb6 is one of its listed replies, and 7.h3 leaves it where the
 * guide plays 7.Nbd2. Pure, like the rest of the review.
 */
import type { BookLabel } from '@/analysis/quality';
import { playMove, readPositionKey } from '@/game/replay';
import type { Lesson, PositionKey, Uci } from '@/lesson/lesson';
import { bookLabel } from '@/lesson/select';

/**
 * Where a move stands against the guide: one of the guide's moves (`in`),
 * not one of them in a position the guide covers (`left`), or played where
 * the guide has no moves (`out`).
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
 * The game `moves` against `lesson`'s guide, or undefined where the guide
 * has no moves at the game's start, so there is nothing to compare with.
 * `keys` are the game's positions' keys (`lineKeys`).
 */
export function gameTheory(
  lesson: Lesson,
  moves: readonly Uci[],
  keys: readonly PositionKey[],
): Theory | undefined {
  const steps = moves.map((uci, n) => guideStep(lesson, keys[n], uci));
  const first = steps.findIndex((step) => step !== 'in');
  if (first === 0 && steps[0] === 'out') return undefined;
  const departure: Departure =
    first === -1
      ? { kind: 'followed' }
      : { kind: steps[first] === 'left' ? 'left' : 'ended', ply: first };
  return { steps, departure };
}

function guideStep(lesson: Lesson, key: PositionKey, uci: Uci): GuideStep {
  const moves = lesson.positions[key]?.moves ?? [];
  if (!moves.length) return 'out';
  return moves.some((move) => move.uci === uci) ? 'in' : 'left';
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

/** The guide's moves in the position `key`, in the lesson's order (book moves first). */
export function guideMoves(lesson: Lesson, key: PositionKey): GuideMove[] {
  const moves = lesson.positions[key]?.moves ?? [];
  if (!moves.length) return [];
  const pos = readPositionKey(key)!;
  return moves.flatMap((move) => {
    const san = playMove(pos.clone(), move.uci)?.san;
    if (!san) return [];
    const label = bookLabel(move);
    const note = move.notes?.[0]?.text;
    return [
      {
        uci: move.uci,
        san,
        ...(label && { label }),
        ...(move.mistake && { mistake: true as const }),
        ...(note && { note }),
      },
    ];
  });
}
