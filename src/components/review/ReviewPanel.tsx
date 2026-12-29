import { Inline, Separator, Stack } from '@reactive/silk-native';
import { StyleSheet, View } from 'react-native';

import { useLabelled, useSections } from '@/components/Eyebrow';
import { Scoresheet, ScoresheetTitle } from '@/components/Scoresheet';
import { GameLink } from '@/components/GameLink';
import { ShareLink } from '@/components/ShareLink';
import type { PageHref } from '@/files/basePath';
import type { Color } from '@/game/replay';
import type { GameLinkTarget } from '@/game/origin';
import type { MetPlayer } from '@/profile/profile';
import type { LessonId } from '@/resources/lesson';

import { ReviewActions } from './ReviewActions';
import { ReviewGraph } from './ReviewGraph';
import { ReviewHeadline } from './ReviewHeadline';
import { ReviewCard } from './ReviewCard';
import { reviewScoresheet, type ReviewView, type SideNames } from './reviewView';

interface Props {
  /** What the headline's eyebrow names: "Review · Caro-Kann". */
  readonly eyebrow: string;
  /** The learner's side. */
  readonly learner: Color;
  readonly review: ReviewView;
  /** The lesson the game was played in, if any: "Play on from here" opens its page. */
  readonly lesson?: LessonId;
  /** Who played the other side of an imported game: "Play on from here" is against them. */
  readonly opponent?: MetPlayer;
  /** The scoresheet's Share button: a link to the review at the move shown. */
  readonly share?: PageHref;
  /** What the review calls each side (`sideNames`). */
  readonly names: SideNames;
  /** The game's own page, for a game played on lichess or chess.com: a button beside Share opens it. */
  readonly link?: GameLinkTarget;
}

/**
 * The review's panel beside the board on a wide page: the headline, the
 * graph of the game, the move card for the move shown, the three actions,
 * and the scoresheet. A phone lays the same blocks out in pages under the
 * board instead (`PhoneReview`).
 */
export function ReviewPanel({
  eyebrow,
  learner,
  review,
  lesson,
  opponent,
  share,
  names,
  link,
}: Props) {
  const labelled = useLabelled();
  const sections = useSections();
  const { plies, moves, ply, goto } = review;
  return (
    <Stack style={sections}>
      <ReviewHeadline eyebrow={eyebrow} learner={learner} review={review} />
      <View style={styles.graph}>
        <ReviewGraph review={review} learner={learner} height={GRAPH_HEIGHT} />
      </View>
      <ReviewCard
        learner={learner}
        review={review}
        lesson={lesson}
        opponent={opponent}
        names={names}
      />
      <ReviewActions {...review} />
      <Separator />
      <Stack style={labelled}>
        <Inline align="center" justify="between" wrap="nowrap">
          <ScoresheetTitle />
          <ScoresheetLinks share={share} link={link} />
        </Inline>
        <Scoresheet {...reviewScoresheet({ plies, moves, ply, goto })} />
      </Stack>
    </Stack>
  );
}

/** The buttons by the scoresheet's title: Share, and the game's own page when it has one. */
export function ScoresheetLinks({ share, link }: Pick<Props, 'share' | 'link'>) {
  return (
    <Inline gap="2" align="center" wrap="nowrap">
      {link ? <GameLink link={link} /> : null}
      <ShareLink href={share} />
    </Inline>
  );
}

/** The graph's height on a wide page. */
const GRAPH_HEIGHT = 72;

const styles = StyleSheet.create({ graph: { marginVertical: 12 } });
