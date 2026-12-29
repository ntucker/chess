import { Stack, Text, useTheme } from '@reactive/silk-native';
import { StyleSheet, View } from 'react-native';

import { percent } from '@/analysis/quality';
import { ShareBar } from '@/components/lesson/ShareBar';
import { Tip } from '@/components/Tip';
import {
  OPENING_GAMES,
  type OpeningScore,
  openingAs,
  openingScores,
  weakOpenings,
} from '@/profile/lookOut';
import type { ProfileGame } from '@/profile/profile';
import { plural } from '@/words';

/** The openings in `games` the learner scores below their level in, each with its score and what the ratings predict. */
export function WeakOpenings({ games }: { readonly games: readonly ProfileGame[] }) {
  const scores = openingScores(games);
  const openings = weakOpenings(scores);
  if (!openings.length) {
    return (
      <Text role="body" tone="secondary">
        {scores.length
          ? `None of the openings you played ${OPENING_GAMES} or more times is clearly below what your ratings predict.`
          : `No opening yet that you played in ${OPENING_GAMES} or more games between rated players.`}
      </Text>
    );
  }
  return (
    <Stack gap="4">
      {openings.map((opening) => (
        <OpeningRow key={openingAs(opening)} opening={opening} />
      ))}
    </Stack>
  );
}

function OpeningRow({ opening }: { readonly opening: OpeningScore }) {
  const { color } = useTheme().theme.semantic;
  const { games, score, expected } = opening;
  return (
    <Stack gap="1">
      <View style={styles.head}>
        <Text role="label" numberOfLines={1} style={styles.name}>
          {openingAs(opening)}
        </Text>
        <Text role="caption" tone="secondary">
          {plural(games, 'game')}
        </Text>
      </View>
      <ShareBar share={score} compared level={expected} tone={color.tones.danger.solid} />
      <Tip
        tip="Your points a game, a draw being half. The mark is what your rating and your opponents' predict."
        focusable
      >
        <Text role="caption" tone="secondary">
          {`You score ${percent(score)}, your ratings predict ${percent(expected)}`}
        </Text>
      </Tip>
    </Stack>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'baseline', gap: 8 },
  name: { flex: 1, minWidth: 0 },
});
