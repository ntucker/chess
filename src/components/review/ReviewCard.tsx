import { lostPercent } from '@/analysis/quality';
import type { Color } from '@/game/replay';
import type { LessonId } from '@/resources/lesson';
import { playOnHref } from '@/review/address';
import { compareMove } from '@/review/comparison';
import type { ReviewMove } from '@/review/review';

import { Stack } from '@reactive/silk-native';

import { DepartureRow, MoveCard, type MoveTheory } from './MoveCard';
import { departureWords, type ReviewView, type SideNames } from './reviewView';
import { ReviewTally } from './Tally';

/** What the review says of the move shown: its move card, or at the start each side's tally. */
export function ReviewCard({
  learner,
  review,
  lesson,
  names,
}: {
  readonly learner: Color;
  readonly review: ReviewView;
  /** The lesson the game was played in, if any: "Play on from here" opens its page. */
  readonly lesson?: LessonId;
  /** What the tally calls each side (`sideNames`). */
  readonly names: SideNames;
}) {
  const { plies, ply, moves, analyses, pointed, moment, point, theory, goto } = review;
  const move = ply > 0 ? moves[ply - 1] : undefined;
  // Where the game stopped following the guide, as a row that goes there.
  const departure = theory && departureWords(theory.departure, plies, names);
  const goesTo = departure && {
    text: departure.text,
    onGo: departure.ply === undefined ? undefined : () => goto(departure.ply!),
  };
  if (!move) {
    const tally = <ReviewTally tally={review.tally} learner={learner} names={names} />;
    if (!goesTo) return tally;
    return (
      <Stack gap="4">
        <DepartureRow {...goesTo} />
        {tally}
      </Stack>
    );
  }
  const step = theory?.steps[move.ply];
  const moveTheory: MoveTheory | undefined = theory &&
    step && {
      step,
      moves: theory.here,
      departure: step === 'out' ? goesTo : undefined,
    };
  return (
    <MoveCard
      whose={move.mover === learner ? 'yours' : 'theirs'}
      // A book move is the guide's: no other moves, and no changes beside its badge.
      comparison={compareMove(plies, move.status === 'book' ? [] : analyses, ply, learner)}
      quality={move.quality}
      qualityDetail={lossDetail(move)}
      hidden={moment.hidden ? (moment.answer ? 'until retry' : 'until judged') : undefined}
      tries={moment.tries}
      guide={moment.revealed ? moment.answer : undefined}
      playOn={moment.playOn && playOnHref(moment.playOn, learner, lesson)}
      theory={moveTheory}
      pointed={pointed}
      onPoint={point}
    />
  );
}

/** How much of the mover's winning chances a judged move gave away, when it gave any: "Here: 26%." */
function lossDetail(move: ReviewMove) {
  if (move.status !== 'judged') return undefined;
  const lost = lostPercent(move.before - move.after);
  return lost && `Here: ${lost}.`;
}
