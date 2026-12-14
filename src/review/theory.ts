/**
 * A game beside the lesson's guide: whether each move is one the guide
 * plays, where the game first stopped following it, and what the guide plays
 * in a position. Example: in a Caro-Kann Advance game, 6.Be3 is the guide's
 * move, 6...Qb6 is one of its listed replies, and 7.h3 leaves it where the
 * guide plays 7.Nbd2. Pure, like the rest of the review.
 */
import type { BookLabel } from '@/analysis/quality';
import { playMove, readPositionKey } from '@/game/replay';
import type { Lesson, LessonMove, PositionKey, Uci } from '@/lesson/lesson';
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

/** How many lichess games played `move` over all rating bands; -1 where not counted, so it sorts last. */
const gamesOf = (move: LessonMove) => move.games?.reduce((sum, games) => sum + games, 0) ?? -1;

/** How many of the guide's moves a position lists, besides its book moves, marked mistakes and the move played. */
export const GUIDE_LISTED = 5;

/**
 * The guide's moves in the position `key`: its book moves, then the most
 * played in lichess games over all the lesson's rating bands (ties, and moves
 * without counts, keep the file's order). Past the first `GUIDE_LISTED`, only
 * book moves, marked mistakes and `played` are listed. Example: after 1.e4 c6
 * a Caro-Kann guide lists 2.d4, 2.Nc3, 2.c4, 2.Nf3 and 2.d3 of its 24 replies.
 */
export function guideMoves(lesson: Lesson, key: PositionKey, played?: Uci): GuideMove[] {
  const moves = lesson.positions[key]?.moves ?? [];
  if (!moves.length) return [];
  const pos = readPositionKey(key)!;
  return [...moves]
    .sort((a, b) => Number(!!b.book) - Number(!!a.book) || gamesOf(b) - gamesOf(a))
    .filter((move, n) => n < GUIDE_LISTED || move.book || move.mistake || move.uci === played)
    .map((move) => {
      const label = bookLabel(move);
      const note = move.notes?.[0]?.text;
      return {
        uci: move.uci,
        // checkLesson proves every guide move legal.
        san: playMove(pos.clone(), move.uci)!.san,
        ...(label && { label }),
        ...(move.mistake && { mistake: true as const }),
        ...(note && { note }),
      };
    });
}
