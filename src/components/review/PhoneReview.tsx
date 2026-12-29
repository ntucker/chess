import { StyleSheet } from 'react-native';

import { type PhonePage, PhonePages } from '@/components/PhonePages';
import type { PageHref } from '@/files/basePath';
import type { Color } from '@/game/replay';
import type { GameLinkTarget } from '@/game/origin';
import type { MetPlayer } from '@/profile/profile';
import type { LessonId } from '@/resources/lesson';
import { FadingScroll } from '@/theme/Narrow';

import { ReviewCard } from './ReviewCard';
import { ReviewGraph } from './ReviewGraph';
import { ReviewHeadline } from './ReviewHeadline';
import { ScoresheetLinks } from './ReviewPanel';
import { reviewScoresheet, type ReviewView, type SideNames } from './reviewView';

/**
 * The review under the board on a phone: its headline and a thin graph of
 * the game over two pages (`PhonePages`), the move card, scrolling on its
 * own, and the scoresheet. The graph sits above the pages, so a sideways
 * drag on it scrubs rather than turns the page, and its bubble has the
 * headline's room above it. The actions sit at the screen's foot
 * (`ReviewActionBar`).
 */
export function PhoneReview({
  eyebrow,
  learner,
  review,
  lesson,
  opponent,
  page,
  onPage,
  share,
  names,
  link,
}: {
  readonly eyebrow: string;
  readonly learner: Color;
  readonly review: ReviewView;
  readonly lesson?: LessonId;
  /** Who "Play on from here" is against (`ReviewPanel`). */
  readonly opponent?: MetPlayer;
  readonly page: PhonePage<'review'>;
  readonly onPage: (page: PhonePage<'review'>) => void;
  /** The scoresheet's Share button (`ReviewPanel`). */
  readonly share?: PageHref;
  /** What the review calls each side, and the game's own page (`ReviewPanel`). */
  readonly names: SideNames;
  readonly link?: GameLinkTarget;
}) {
  const { plies, moves, ply, goto } = review;
  return (
    <PhonePages
      head={
        <>
          <ReviewHeadline eyebrow={eyebrow} learner={learner} review={review} />
          <ReviewGraph review={review} learner={learner} height={GRAPH_HEIGHT} />
        </>
      }
      home="review"
      page={page}
      onPage={onPage}
      scoresheet={{
        ...reviewScoresheet({ plies, moves, ply, goto }),
        actions: <ScoresheetLinks share={share} link={link} />,
      }}
    >
      <FadingScroll style={styles.pane}>
        <ReviewCard
          learner={learner}
          review={review}
          lesson={lesson}
          opponent={opponent}
          names={names}
        />
      </FadingScroll>
    </PhonePages>
  );
}

/** The graph's height: thin, to leave the move card its room. */
const GRAPH_HEIGHT = 32;

const styles = StyleSheet.create({
  // Takes its page's height and no more, so what it holds scrolls within.
  pane: { flexGrow: 1, flexShrink: 1, minHeight: 0 },
});
