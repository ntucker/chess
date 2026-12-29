import { Text, useTheme } from '@reactive/silk-native';
import { type Href, Link } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { Icon } from '@/components/Icon';
import { onPlainPress, usePushUnlessNavigating } from '@/components/navigation';
import { useAddPerson } from '@/components/opponent/useAddPerson';
import { Tip } from '@/components/Tip';
import type { MetPlayer } from '@/profile/profile';

/**
 * "Play on from here": the game's page over the review, where a new game
 * starts from the position on the board. Back returns to the review, and Back
 * again to the game reviewed. An imported game's `opponent` plays the other
 * side of it, as they do in their own games.
 */
export function PlayOn({ href, opponent }: { readonly href: Href; readonly opponent?: MetPlayer }) {
  const { theme } = useTheme();
  const push = usePushUnlessNavigating();
  const addPerson = useAddPerson();
  const pushOver = onPlainPress(() => push(href));
  const against = opponent
    ? `${opponent.id.name}, who makes the moves they play on ${opponent.id.site}`
    : 'the opponent you chose';
  return (
    <Tip
      tip={`A new game from the position on the board, against ${against}. Back returns to the review.`}
    >
      <Link
        href={href}
        onPress={(event) => {
          // On any click, as a new tab reads who plays from the settings too.
          if (opponent) addPerson(opponent);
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
