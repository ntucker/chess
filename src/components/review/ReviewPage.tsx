import { AsyncBoundary, useSuspense } from '@data-client/react';
import { use, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { lastMoveBadge, moveArrow } from '@/board/drawing';
import { BrowserOnly } from '@/components/BrowserOnly';
import { NewVersionPage } from '@/components/NewVersion';
import type { PhonePage } from '@/components/PhonePages';
import { ScoresheetOpener } from '@/components/ScoresheetPage';
import { LoadingProgram } from '@/components/LoadingProgram';
import { BoardColumn, BoardColumnPlaceholder, Stage } from '@/components/Stage';
import { StatusHeadline } from '@/components/StatusHeadline';
import type { StillGame } from '@/components/StillBoard';
import { usePages } from '@/components/usePages';
import { NewVersionError } from '@/files/newVersion';
import { type Color, colorName, fenAfter, opposite } from '@/game/replay';
import type { GameLinkTarget, PgnResult, Players } from '@/game/origin';
import type { LessonMode } from '@/lesson/guidance';
import type { Uci } from '@/lesson/lesson';
import { guidesOf, type GuideStretch, type LessonIndex, lessonHref } from '@/lesson/openings';
import { getLessons, isLessonId, LessonIndexContext, type LessonId } from '@/resources/lesson';
import {
  addressMoves,
  addressOrigin,
  addressPly,
  addressMode,
  type ReviewAddress,
  reviewHref,
} from '@/review/address';
import { REVIEW_ENGINE, useReview } from '@/review/useReview';
import { useFontScale, useLayout } from '@/theme/Narrow';

import { accuracyNamed, AccuracyMark } from './Accuracy';
import { PhoneReview } from './PhoneReview';
import { ReviewActionBar } from './ReviewActions';
import { ReviewPanel } from './ReviewPanel';
import { sideNames } from './reviewView';

const TITLE = 'Review · Opening Night';
/** Back to the game: history's previous page, or, opened fresh, the lesson the review came from. */
const back = (lesson?: LessonId) =>
  ({ href: lesson ? lessonHref(lesson) : '/', label: 'Back to the game' }) as const;
/** What the review of `title`'s lesson is called: its header's place, and its panel's eyebrow. */
const reviewNames = (title?: string) =>
  title
    ? { place: { name: title, parent: 'Review' }, eyebrow: `Review · ${title}` }
    : { place: { name: 'Review' }, eyebrow: 'Review' };

/**
 * The review of the game the address names, on the board's page: the board
 * column shows the move the review is at, and the panel beside it says how
 * the move did. The address is all it needs, so a reload reopens it. A
 * move that isn't legal ends the game there. The export can't know the
 * address, so the page pre-renders only its frame and reads the address in
 * the browser.
 */
export function ReviewPage(address: ReviewAddress) {
  return (
    <BrowserOnly
      // The export can't know the side: the squares alone, which look the same from either.
      fallback={<ReviewLoading still={{ moves: undefined, orientation: 'white' }} />}
    >
      <AddressedReview {...address} />
    </BrowserOnly>
  );
}

/** The review the address names, or why there is none. */
function AddressedReview(address: ReviewAddress) {
  const { moves, side, lesson, ply } = address;
  const index = use(LessonIndexContext);
  if (lesson !== undefined && !isLessonId(lesson)) {
    return <ReviewMissing message="There is no lesson here." />;
  }
  if (side !== 'white' && side !== 'black') {
    return <ReviewMissing message={NO_GAME} lesson={lesson} />;
  }
  const played = addressMoves(moves);
  if (!played.length) return <ReviewMissing message={NO_GAME} lesson={lesson} />;
  const guides = guidesFor(index, side, lesson, played);
  const guide = guides.at(-1)?.id;
  return (
    <AsyncBoundary
      // A review opens at the start (`startReview`).
      fallback={
        <ReviewLoading lesson={lesson} guide={guide} still={{ moves: [], orientation: side }} />
      }
      errorComponent={ReviewFailure}
    >
      <ReviewScreen
        moves={played}
        learner={side}
        lesson={lesson}
        guides={guides}
        opensAt={addressPly(ply)}
        mode={addressMode(address)}
        {...addressOrigin(address)}
      />
    </AsyncBoundary>
  );
}

const NO_GAME = 'There is no game here to review.';

/**
 * The guides a game is judged by, those it goes through: as the side of the
 * `lesson` the address names, else as the `learner`, else as the other side.
 * A named lesson the moves don't lead to judges them all.
 */
function guidesFor(
  index: LessonIndex<LessonId>,
  learner: Color,
  lesson: LessonId | undefined,
  moves: readonly Uci[],
): readonly GuideStretch<LessonId>[] {
  if (lesson !== undefined) {
    const guides = guidesOf(index, index[lesson].side, moves);
    return guides.some(({ id }) => id === lesson) ? guides : [{ id: lesson, ply: 0 }];
  }
  const own = guidesOf(index, learner, moves);
  return own.length ? own : guidesOf(index, opposite(learner), moves);
}

function ReviewScreen({
  moves,
  learner,
  lesson,
  guides,
  opensAt,
  mode,
  players,
  link,
  ended,
}: {
  readonly moves: readonly Uci[];
  readonly learner: Color;
  readonly lesson?: LessonId;
  /** The guides the review judges by (`guidesFor`). */
  readonly guides: readonly GuideStretch<LessonId>[];
  /** The move the review opens at (`?ply=`, a shared link's); the start without one. */
  readonly opensAt?: number;
  /** The lesson's mode the game was played in (`?mode=`): only Practice's review hides each mistake's answer for a retry. */
  readonly mode?: LessonMode;
  /** Who played each side, for a game played elsewhere: the name bars and the tally name them. */
  readonly players: Players;
  /** The game's own page on lichess or chess.com: the review links to it and keeps it in its Share link. */
  readonly link?: GameLinkTarget;
  /** How it ended there, when the board doesn't show it (`summaryHeadline`). */
  readonly ended?: PgnResult;
}) {
  const lessons = useSuspense(getLessons, guides.length ? guides.map(({ id }) => id) : null);
  const loaded = useMemo(
    () => guides.map(({ ply }, n) => ({ lesson: lessons![n], ply })),
    [guides, lessons],
  );
  const review = useReview({
    moves,
    learner,
    guides: loaded,
    guessed: lesson === undefined,
    opensAt,
    practice: mode === 'practice',
    ended,
  });
  const { plies, ply, current, pointed, pointedFrom, moment, side, steps } = review;
  const preview = pointed && pointedFrom ? fenAfter(pointedFrom, pointed) : undefined;
  const retrying = moment.board === 'retry';
  // The side line's move the board shows, while on it.
  const sideShown = side?.shown;
  const phone = useLayout() === 'phone';
  const { page, show } = usePages<PhonePage<'review'>>('review', phone);
  // What the move stepper leaves the learner's bar for its name and accuracy, once it lays out.
  const [room, setRoom] = useState(Infinity);
  const named = accuracyNamed(room, useFontScale());
  const scoresheetShown = page === 'scoresheet';
  const { place, eyebrow } = reviewNames(loaded.at(-1)?.lesson.title);
  const share = reviewHref(moves, learner, lesson, {
    ply,
    mode,
    players,
    from: link?.url,
    result: ended,
  });
  const other = opposite(learner);
  const names = sideNames(learner, players);
  return (
    <Stage
      paged
      title={TITLE}
      header={{ place, back: back(lesson) }}
      board={
        <BoardColumn
          game={{
            ...steps,
            current,
            toMove: retrying ? learner : undefined,
            thinking: false,
            captures: review.captures,
          }}
          rival={{
            name: names[other],
            detail: colorName(other),
            children: (
              <AccuracyMark
                accuracy={review.accuracy[other]}
                whose="The opponent's"
                named={!phone}
              />
            ),
          }}
          // A phone's bar under the board has no room beside the stepper:
          // the summary's verdict carries the learner's accuracy there.
          player={{
            name: names[learner],
            children: phone ? null : (
              <AccuracyMark accuracy={review.accuracy[learner]} whose="Your" named={named} />
            ),
            onRoom: setRoom,
          }}
          board={{
            fen: current.fen,
            preview: preview === current.fen ? undefined : preview,
            orientation: learner,
            turnColor: current.turn,
            movableColor: review.drag.movableColor,
            dests: review.drag.dests,
            lastMove: current.move ? [current.move.from, current.move.to] : undefined,
            drawings: [
              ...lastMoveBadge(current.move?.to, sideShown ? sideShown.move.quality : moment.badge),
              ...(moment.arrow ? [moveArrow(moment.arrow, 'danger')] : []),
            ],
            check: current.check,
            onMove: review.drag.drop,
          }}
          evaluationReads={REVIEW_ENGINE}
          evaluationLine={review.shownLine}
          stepperMiddle={
            <ScoresheetOpener
              san={sideShown ? sideShown.move.san : plies[ply].move?.san}
              ply={steps.ply}
              open={scoresheetShown}
              onToggle={() => show(scoresheetShown ? 'review' : 'scoresheet')}
            />
          }
        />
      }
      program={
        phone ? (
          <PhoneReview
            eyebrow={eyebrow}
            learner={learner}
            review={review}
            lesson={lesson}
            page={page}
            onPage={show}
            share={share}
            names={names}
            link={link}
          />
        ) : (
          <ReviewPanel
            eyebrow={eyebrow}
            learner={learner}
            review={review}
            lesson={lesson}
            share={share}
            names={names}
            link={link}
          />
        )
      }
      programFoot={<ReviewActionBar {...review} />}
    />
  );
}

/** The review when its lesson failed to load. */
function ReviewFailure({ error }: { readonly error: Error }) {
  if (error instanceof NewVersionError) {
    return <NewVersionPage detail="Reload to open the review." />;
  }
  return <ReviewMissing message={error.message} />;
}

/**
 * The review's page before its game is ready: its board `still` and the
 * outline of its panel. Back goes to `lesson`, when the address names one.
 */
function ReviewLoading({
  lesson,
  guide,
  still,
}: {
  readonly lesson?: LessonId;
  /** The lesson whose guide the review judges by, which names it. */
  readonly guide?: LessonId;
  readonly still: StillGame;
}) {
  const index = use(LessonIndexContext);
  const { place, eyebrow } = reviewNames(guide && index[guide].title);
  return (
    <Stage
      title={TITLE}
      // As the review's header will name it: a phone's header carries the panel's eyebrow.
      header={{ place, back: back(lesson) }}
      board={<BoardColumnPlaceholder still={still} />}
      program={<LoadingProgram eyebrow={eyebrow} label="Setting up the review" />}
      // Holds the action bar's room while the review loads, so the board doesn't shrink when it comes.
      programFoot={<View />}
    />
  );
}

/** The review's page when it can't be shown, and why. Back goes to `lesson`, when named. */
function ReviewMissing({
  message,
  lesson,
}: {
  readonly message: string;
  readonly lesson?: LessonId;
}) {
  const index = use(LessonIndexContext);
  const { place } = reviewNames(lesson && index[lesson].title);
  return (
    <Stage
      title={TITLE}
      header={{ place, back: back(lesson) }}
      board={<BoardColumnPlaceholder />}
      program={
        <View style={styles.placeholder}>
          <StatusHeadline eyebrow="Review" title="Curtain stays down." detail={message} />
        </View>
      }
    />
  );
}

const styles = StyleSheet.create({ placeholder: { minHeight: 200 } });
