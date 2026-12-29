import { Stack } from '@reactive/silk-native';

import type { ReactNode } from 'react';

import { lossDetail } from '@/components/QualityBadge';
import type { Color } from '@/game/replay';
import type { LessonId } from '@/resources/lesson';
import type { MetPlayer } from '@/profile/profile';
import { playOnHref } from '@/review/address';
import { lostBy } from '@/review/review';

import { DepartureRow, MoveCard, type MoveTheory, type ShownGuideList } from './MoveCard';
import { PlayOn } from './PlayOn';
import { departureWords, type ReviewView, type SideNames } from './reviewView';
import { SideLine } from './SideLine';
import { ReviewTally } from './Tally';

/**
 * What the review says of the move shown: its move card, or at the start
 * each side's tally; under the learner's side line where the board shows it
 * or the position it left.
 */
export function ReviewCard(props: Props) {
  const { learner, review, lesson, opponent } = props;
  const { side } = review;
  const playOn = review.playOn && (
    <PlayOn href={playOnHref(review.playOn, learner, lesson)} opponent={opponent} />
  );
  const card = side?.shown ? (
    <SideMoveCard {...props} playOn={playOn} shown={side.shown} />
  ) : (
    <GameCard {...props} playOn={playOn} />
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
  /** Who played the other side of an imported game: "Play on from here" is against them. */
  readonly opponent?: MetPlayer;
  /** What the tally calls each side (`sideNames`). */
  readonly names: SideNames;
}

/** The card's props, with the link its move card shows. */
type MoveCardProps = Props & { readonly playOn?: ReactNode };

type ShownSideMove = NonNullable<NonNullable<ReviewView['side']>['shown']>;

/** The side line's move the board shows, as the game's moves show: its label beside the guide's and Stockfish's moves. */
function SideMoveCard({
  learner,
  review,
  playOn,
  shown,
}: MoveCardProps & { readonly shown: ShownSideMove }) {
  const { move } = shown;
  return (
    <MoveCard
      whose={move.mover === learner ? 'yours' : 'theirs'}
      comparison={shown.comparison}
      quality={move.quality}
      qualityDetail={lossDetail(lostBy(move))}
      hidden={review.hidden}
      guideList={shownGuideList(review, 'Played in your line')}
      playOn={playOn}
      pointed={review.pointed}
      onPoint={review.point}
      onPlay={review.instead}
    />
  );
}

/** The game's move shown, or at the start each side's tally. */
function GameCard({ learner, review, playOn, names }: MoveCardProps) {
  const { plies, ply, moves, comparison, pointed, moment, point, theory, goto } = review;
  const move = ply > 0 ? moves[ply - 1] : undefined;
  // Where the game stopped following the guide, as a row that goes there.
  const goesTo = theory && goesToDeparture(departureWords(theory.departure, plies, names), goto);
  if (!move || !comparison) {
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
    departure: theory.step === 'out' ? goesTo : undefined,
  };
  return (
    <MoveCard
      whose={move.mover === learner ? 'yours' : 'theirs'}
      comparison={comparison}
      quality={move.quality}
      qualityDetail={lossDetail(lostBy(move))}
      hidden={review.hidden}
      tries={moment.tries}
      guide={moment.revealed ? moment.answer : undefined}
      playOn={playOn}
      theory={moveTheory}
      guideList={shownGuideList(review)}
      pointed={pointed}
      onPoint={point}
      onPlay={review.instead}
    />
  );
}

/** The guide's list as the move card shows it: `playedTip` is what the mark on the move played says, off the game. */
const shownGuideList = (
  { guideList, showRare }: ReviewView,
  playedTip?: string,
): ShownGuideList | undefined => guideList && { ...guideList, playedTip, onShowRare: showRare };

/** A departure's words (`departureWords`) as a row's: its text, and going to its move, where it names one. */
const goesToDeparture = (
  { text, ply }: ReturnType<typeof departureWords>,
  goto: (ply: number) => void,
) => ({ text, onGo: ply === undefined ? undefined : () => goto(ply) });
