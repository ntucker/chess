import { type Color, numberedMove, type Ply } from '@/game/replay';
import type { Players } from '@/game/origin';
import type { Departure } from '@/review/theory';
import type { Review } from '@/review/useReview';

import type { GraphView } from './ReviewGraph';

/** What the panel shows of a review (`useReview`); any analyses will do, so the gallery can make them up. */
export type ReviewView = GraphView &
  Pick<
    Review,
    | 'pointed'
    | 'nextMoment'
    | 'point'
    | 'tryAgain'
    | 'failure'
    | 'moment'
    | 'retry'
    | 'showAnswer'
    | 'tryFailure'
    | 'searchTriesAgain'
    | 'tally'
    | 'accuracy'
  > &
  /**
   * How a game played elsewhere ended, and the game against the guide
   * (`useReview`); the gallery's made-up games have neither.
   */
  Partial<Pick<Review, 'ended' | 'theory'>>;

/** The review's game as a scoresheet shows it, each move marked with its label or its state. */
export function reviewScoresheet({
  plies,
  moves,
  ply,
  goto,
}: Pick<ReviewView, 'plies' | 'moves' | 'ply' | 'goto'>) {
  return {
    plies,
    marks: moves.map((move) => move.quality ?? move.status),
    ply,
    onGoto: goto,
  };
}

/** What the review calls each side: who played it, for a game played elsewhere; else "You" for the learner and "Opponent". */
export type SideNames = Readonly<Record<Color, string>>;

export function sideNames(learner: Color, players: Players = {}): SideNames {
  const name = (side: Color) => players[side] ?? (side === learner ? 'You' : 'Opponent');
  return { white: name('white'), black: name('black') };
}

/**
 * Where the game stopped following the guide, in words, and the board's ply
 * to go to it: "You left the guide with 7.h3." (after that move), "The guide
 * ends after 12.O-O." (after its last move), or "The game followed the guide
 * to its end.", with nowhere to go.
 */
export function departureWords(
  departure: Departure,
  plies: readonly Ply[],
  names: SideNames,
): { readonly text: string; readonly ply?: number } {
  if (departure.kind === 'followed') return { text: 'The game followed the guide to its end.' };
  const { kind, ply } = departure;
  // The move that left the guide, or the guide's last move.
  const move = kind === 'left' ? ply + 1 : ply;
  const named = numberedMove(plies[move].move!.san, move);
  return kind === 'left'
    ? { text: `${names[plies[ply].turn]} left the guide with ${named}.`, ply: move }
    : { text: `The guide ends after ${named}.`, ply: move };
}
