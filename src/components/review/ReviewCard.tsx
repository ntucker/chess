import { Stack } from '@reactive/silk-native';

import { lostPercent } from '@/analysis/quality';
import type { Color } from '@/game/replay';
import type { LessonId } from '@/resources/lesson';
import { playOnHref } from '@/review/address';
import { compareMove } from '@/review/comparison';
import type { ReviewMove } from '@/review/review';

import { DepartureRow, MoveCard, type MoveTheory } from './MoveCard';
import { departureWords, type ReviewView, type SideNames } from './reviewView';
import { SideLine } from './SideLine';
import { ReviewTally } from './Tally';

/**
 * What the review says of the move shown: its move card, or at the start
 * each side's tally; under the learner's side line where the board shows it
 * or the position it left.
 */
export function ReviewCard(props: Props) {
  const { review } = props;
  const { side } = review;
  const card = side?.shown ? (
    <SideMoveCard {...props} shown={side.shown} />
  ) : (
    <GameCard {...props} />
  );
  return side ? (
    <Stack gap="4">
      <SideLine side={side} toSide={review.toSide} goto={review.goto} />
      {card}
    </Stack>
  ) : (
    card
  );
}

interface Props {
  readonly learner: Color;
  readonly review: ReviewView;
  /** The lesson the game was played in, if any: "Play on from here" opens its page. */
  readonly lesson?: LessonId;
  /** What the tally calls each side (`sideNames`). */
  readonly names: SideNames;
}

type ShownSideMove = NonNullable<NonNullable<ReviewView['side']>['shown']>;

/** The side line's move the board shows, as the game's moves show: its label beside Stockfish's moves. */
function SideMoveCard({
  learner,
  review,
  lesson,
  shown,
}: Props & { readonly shown: ShownSideMove }) {
  const { move } = shown;
  return (
    <MoveCard
      whose={move.mover === learner ? 'yours' : 'theirs'}
      comparison={shown.comparison}
      quality={move.quality}
      qualityDetail={lossDetail(move)}
      hidden={shown.hidden}
      playOn={playOnHref(review.shownLine, learner, lesson)}
      pointed={review.pointed}
      onPoint={review.point}
      onPlay={review.instead}
    />
  );
}

/** The game's move shown, or at the start each side's tally. */
function GameCard({ learner, review, lesson, names }: Props) {
  const { plies, ply, moves, analyses, pointed, moment, point, theory, goto, showRare } = review;
  const move = ply > 0 ? moves[ply - 1] : undefined;
  // Where the game stopped following the guide, as a row that goes there.
  const goesTo = theory && goesToDeparture(departureWords(theory.departure, plies, names), goto);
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
  const moveTheory: MoveTheory | undefined = theory && {
    left: theory.step === 'left',
    list: theory.list,
    rareShown: theory.rareShown,
    onShowRare: showRare,
    departure: theory.step === 'out' ? goesTo : undefined,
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
      onPlay={review.instead}
    />
  );
}

/** A departure's words (`departureWords`) as a row's: its text, and going to its move, where it names one. */
const goesToDeparture = (
  { text, ply }: ReturnType<typeof departureWords>,
  goto: (ply: number) => void,
) => ({ text, onGo: ply === undefined ? undefined : () => goto(ply) });

/** How much of the mover's winning chances a judged move gave away, when it gave any: "Here: 26%." */
function lossDetail(move: ReviewMove) {
  if (move.status !== 'judged') return undefined;
  const lost = lostPercent(move.before - move.after);
  return lost && `Here: ${lost}.`;
}
