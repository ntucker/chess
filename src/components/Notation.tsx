import { StyleSheet, Text } from 'react-native';

import { splitPieceLetters } from '@/game/notation';
import { useSettings } from '@/settings/SettingsProvider';
import { fonts } from '@/theme/theme';

/**
 * `children` inside a Text, with the piece letter of each move it names
 * drawn as the piece when the learner chose icons (the `notation` setting):
 * "23…Qb6" shows the queen. The letter is still the text, so screen readers,
 * copying and searching read the move as before.
 *
 * ```tsx
 * <Text role="bodySm">
 *   <Notation>{`Found with ${tried}.`}</Notation>
 * </Text>
 * ```
 */
export function Notation({ children }: { readonly children: string }) {
  const { notation } = useSettings();
  const text = breakable(children);
  if (notation === 'letters') return text;
  return splitPieceLetters(text).map((part, n) =>
    n % 2 ? (
      <Text key={n} style={styles.piece}>
        {part}
      </Text>
    ) : (
      part
    ),
  );
}

/**
 * `text`, with room for a line to break before "...Ne4". Android never breaks one before a full
 * stop, even after a space, so in a narrow box it split the word before it: "wit|h ...Ne4".
 */
const breakable = (text: string) =>
  process.env.EXPO_OS === 'web' ? text : text.replaceAll(' ...', ' \u200b...');

const styles = StyleSheet.create({
  piece: {
    fontFamily: fonts.figurines,
    // A browser fits each line around this font's ascent too, which sits a pixel higher than a
    // tight line's (the header's parent). A height of 0 leaves the line's height to its words.
    ...(process.env.EXPO_OS === 'web' && { lineHeight: 0 }),
  },
});
