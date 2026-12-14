import { type Color } from '@/game/replay';
import type { Players } from '@/game/origin';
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
    | 'side'
    | 'toSide'
    | 'shownLine'
  > &
  /** How a game played elsewhere ended (`useReview`); the gallery's made-up games have none. */
  Partial<Pick<Review, 'ended'>>;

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
