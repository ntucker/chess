import { type Color, numberedMove, type Ply } from '@/game/replay';
import type { Players } from '@/game/origin';
import type { Mark } from '@/components/Scoresheet';
import { type ReviewMove, shownQuality } from '@/review/review';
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
    | 'showRare'
    | 'tryAgain'
    | 'failure'
    | 'moment'
    | 'hidden'
    | 'comparison'
    | 'retry'
    | 'showAnswer'
    | 'tryFailure'
    | 'searchTriesAgain'
    | 'tally'
    | 'accuracy'
    | 'side'
    | 'toSide'
    | 'shownLine'
    | 'instead'
  > &
  /**
   * How a game played elsewhere ended, the game against the guide, and the
   * guide's list (`useReview`); the gallery's made-up games have none of them.
   */
  Partial<Pick<Review, 'ended' | 'theory' | 'guideList'>>;

/** The review's game as a scoresheet shows it, each move marked with its label or its state. */
export function reviewScoresheet({
  plies,
  moves,
  ply,
  goto,
}: Pick<ReviewView, 'plies' | 'moves' | 'ply' | 'goto'>) {
  return {
    plies,
    marks: moves.map(reviewMark),
    ply,
    onGoto: goto,
  };
}

/** A review move's scoresheet mark: the label the graph's bubble shows (a waiting move's sketch), else its state. */
export const reviewMark = (move: ReviewMove): Mark =>
  move.status === 'failed' ? move.status : (shownQuality(move) ?? 'waiting');

/** What the review calls each side: who played it, for a game played elsewhere; else "You" for the learner and "Opponent". */
export type SideNames = Readonly<Record<Color, string>>;

export function sideNames(learner: Color, players: Players = {}): SideNames {
  const name = (side: Color) => players[side] ?? (side === learner ? 'You' : 'Opponent');
  return { white: name('white'), black: name('black') };
}

/**
 * Where the game stopped following the guide, in words, and the board's ply
 * to go to it: "You left the guide with 7.h3." (after that move), "The guide
 * ends after 12.O-O." (after its last move), or "Every move of the game is in
 * the guide.", with nowhere to go.
 */
export function departureWords(
  departure: Departure,
  plies: readonly Ply[],
  names: SideNames,
): { readonly text: string; readonly ply?: number } {
  if (departure.kind === 'followed') return { text: 'Every move of the game is in the guide.' };
  const { kind, ply } = departure;
  if (kind === 'ended') {
    // The guide's last move.
    return { text: `The guide ends after ${movedAt(plies, ply)}.`, ply };
  }
  return {
    text: `${names[plies[ply].turn]} left the guide with ${movedAt(plies, ply + 1)}.`,
    ply: ply + 1,
  };
}

/** The move that led to `plies[ply]`, numbered: "7.h3". */
const movedAt = (plies: readonly Ply[], ply: number) => numberedMove(plies[ply].move!.san, ply);
