import { StatusHeadline } from '@/components/GameStatus';
import { type Color, shownMove } from '@/game/replay';
import { isFine, type ReviewMove } from '@/review/review';
import { ANSWER_OWNERS } from '@/review/retry';
import { summaryHeadline } from '@/review/summary';
import { qualityLooks } from '@/theme/moveQuality';

import type { ReviewView } from './reviewView';

/**
 * The review's headline, saying what `reviewHeadline` finds. A narrow page
 * draws it as one line under the header, which names the place.
 */
export function ReviewHeadline({
  eyebrow,
  learner,
  review,
}: {
  /** What the eyebrow names: "Review · Caro-Kann". */
  readonly eyebrow: string;
  readonly learner: Color;
  readonly review: ReviewView;
}) {
  return (
    <StatusHeadline
      eyebrow={eyebrow}
      eyebrowInHeader
      news="all"
      {...reviewHeadline(review, learner)}
    />
  );
}

/**
 * The headline: on the learner's side line, the label of its move shown;
 * while moves still wait for Stockfish, at the start or at one of them,
 * that the reviews are coming in, with how far they've got; at the start
 * once they're in, the verdict on the learner's game (`summaryHeadline`);
 * at a move, its label; at a move whose search gave up, a Try again.
 */
function reviewHeadline(
  {
    plies,
    ply,
    moves,
    failure,
    tryAgain,
    moments,
    accuracy,
    ended,
    side,
    ...retried
  }: Pick<
    ReviewView,
    | 'plies'
    | 'ply'
    | 'moves'
    | 'failure'
    | 'tryAgain'
    | 'moment'
    | 'tryFailure'
    | 'searchTriesAgain'
    | 'moments'
    | 'accuracy'
    | 'ended'
    | 'side'
  >,
  learner: Color,
) {
  /** The move to `target`, `named`, whose search gave up. */
  const noVerdict = (detail: string, target: number) => {
    const error = failure(target);
    return {
      title: 'No verdict yet.',
      detail,
      failure: error && { who: 'Stockfish', error, onRetry: () => tryAgain(target) },
    };
  };
  if (side?.shown) {
    const { move, san } = side.shown;
    const shownPly = move.ply + 1;
    const named = `Your line: ${shownMove(san, shownPly)}.`;
    if (move.quality) return { title: `${qualityLooks[move.quality].name}.`, detail: named };
    if (move.status === 'waiting') return { title: 'Checking your line…', detail: named };
    return noVerdict(named, shownPly);
  }
  const move = ply > 0 ? moves[ply - 1] : undefined;
  const waiting = moves.filter(({ status }) => status === 'waiting').length;
  const coming = {
    title: 'The reviews are coming in…',
    detail: `Checking each move: ${moves.length - waiting} of ${moves.length}.`,
  };
  if (!move) {
    if (waiting) return coming;
    return summaryHeadline({ plies, moves, moments, accuracy: accuracy[learner], learner, ended });
  }
  const named = shownMove(plies[ply].move?.san, ply);
  if (move.status === 'waiting') return coming;
  if (move.status === 'failed') return noVerdict(named, ply);
  return (
    momentHeadline(retried, move, ply, named) ?? {
      title: `${qualityLooks[move.quality].name}.`,
      detail: named,
    }
  );
}

/**
 * The headline at a moment being retried: what the board shows in place of
 * the game's move, or the game's move with what to find while its answer is
 * hidden. Undefined where the move's own label says it all.
 */
function momentHeadline(
  {
    moment,
    tryFailure,
    searchTriesAgain,
  }: Pick<ReviewView, 'moment' | 'tryFailure' | 'searchTriesAgain'>,
  move: ReviewMove,
  ply: number,
  named: string,
) {
  const { board, tries, answer, hidden, canRetry } = moment;
  // "Find a better move than 7…Qxb2."; where the move left the guide but lost nothing, the guide's
  // move, though a best or good try that beats the game's move also passes (`passes`, review/retry.ts).
  const goal =
    answer?.guide && isFine(move.quality)
      ? `Find ${ANSWER_OWNERS[answer.quality].within} move, or one stronger than ${named}.`
      : `Find a better move than ${named}.`;
  const latest = tries.at(-1);
  if (board === 'retry') return { title: 'Your move.', detail: goal };
  if (board === 'try' && latest) {
    const tried = shownMove(latest.san, ply);
    if (latest.status !== 'judged') {
      return latest.status === 'waiting'
        ? { title: 'Checking your try…', detail: tried }
        : {
            title: 'No verdict yet.',
            detail: tried,
            failure: tryFailure && {
              who: 'Stockfish',
              error: tryFailure,
              onRetry: searchTriesAgain,
            },
          };
    }
    return {
      title: `${qualityLooks[latest.quality].name}.`,
      detail: latest.passed
        ? `Found with ${tried}, on try ${tries.length}.`
        : `Your retry: ${tried}.`,
    };
  }
  if (board === 'answer' && answer) {
    return {
      title: `${qualityLooks[answer.quality].name}.`,
      detail: `${ANSWER_OWNERS[answer.quality].start} move: ${shownMove(answer.san, ply)}.`,
    };
  }
  if (hidden && canRetry && move.quality) {
    return { title: `${qualityLooks[move.quality].name}.`, detail: goal };
  }
  return undefined;
}
