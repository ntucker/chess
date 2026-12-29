import { Text, useTheme } from '@reactive/silk-native';
import { Link } from 'expo-router';
import { use } from 'react';
import { StyleSheet, View } from 'react-native';

import { Icon } from '@/components/Icon';
import { onPlainPress, usePushUnlessNavigating } from '@/components/navigation';
import { usePlayAgainst } from '@/components/opponent/usePlayAgainst';
import { Tip } from '@/components/Tip';
import type { Color } from '@/game/replay';
import { lessonOf } from '@/lesson/openings';
import type { MetPlayer } from '@/profile/profile';
import { LessonIndexContext, type LessonId } from '@/resources/lesson';
import { playOnHref } from '@/review/address';

import type { ReviewView } from './reviewView';

/**
 * "Play on from here": the game's page over the review, where a new game
 * starts from the position on the board. Back returns to the review, and Back
 * again to the game reviewed. An imported game's `opponent` plays the other
 * side of it, as they do in their own games. Nothing where the board shows
 * no position to play on from.
 */
export function PlayOn({
  review,
  learner,
  lesson,
  opponent,
}: {
  readonly review: Pick<ReviewView, 'playOnFrom'>;
  readonly learner: Color;
  /**
   * The lesson the game was played in, if any: the new game opens the page of the one its moves
   * have got to. While one is still, or again, to pick, it is a free game: nobody replies on
   * the openings page.
   */
  readonly lesson?: LessonId;
  /** Who played the other side of an imported game. */
  readonly opponent?: MetPlayer;
}) {
  const { theme } = useTheme();
  const index = use(LessonIndexContext);
  const push = usePushUnlessNavigating();
  const playAgainst = usePlayAgainst();
  if (!review.playOnFrom) return null;
  const picked = lesson && lessonOf(index, learner, review.playOnFrom);
  const href = playOnHref(review.playOnFrom, learner, picked);
  const pushOver = onPlainPress(() => push(href));
  const against = opponent
    ? `${opponent.id.name} from ${opponent.id.site}, who plays as in their own games`
    : 'the opponent you chose';
  return (
    <Tip
      tip={`A new game from the position on the board, against ${against}. Back returns to the review.`}
    >
      <Link
        href={href}
        onPress={(event) => {
          // Not only on a plain click: a tab that a Ctrl+click opens reads the opponent from the settings.
          if (opponent) playAgainst(opponent);
          pushOver(event);
        }}
      >
        <View style={styles.row}>
          <Icon name="play-outline" size={16} color={theme.semantic.color.tones.accent.text} />
          <Text role="label" tone="accent" style={styles.link}>
            Play on from here
          </Text>
        </View>
      </Link>
    </Tip>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  link: { textDecorationLine: 'underline' },
});
