import { Text } from '@reactive/silk-native';
import { StyleSheet, View } from 'react-native';

import { Eyebrow } from '@/components/Eyebrow';
import { Tip } from '@/components/Tip';
import { accuracyWords, shownAccuracy } from '@/review/accuracy';
import type { Review } from '@/review/useReview';
import { PLAYER_DISC } from '@/theme/sideBySide';
import { fonts } from '@/theme/theme';

interface Props {
  /** The side's accuracy (`gameAccuracy`): shown only once it's a number. */
  readonly accuracy: Review['accuracy']['white'];
  /** Whose it is, for its tooltip: "Your", "The opponent's". */
  readonly whose: string;
  /** Named "Accuracy" before the number, where the name bar has the room (`accuracyNamed`); else its tip names it. */
  readonly named?: boolean;
}

/**
 * A side's accuracy in its name bar, once the whole game is checked: the
 * number as shown, with what it means in a tooltip. Nothing before then,
 * nor for a side with too few judged moves to count.
 */
export function AccuracyMark({ accuracy, whose, named }: Props) {
  if (typeof accuracy !== 'number') return null;
  return (
    <Tip
      tip={`${accuracyWords(whose, accuracy)}, from how much of the winning chances each judged move gave away. Book and forced moves, and moves that couldn't be checked, don't count.`}
      focusable
    >
      <View style={styles.mark}>
        {named ? <Eyebrow>Accuracy</Eyebrow> : null}
        <Text role={named ? 'heading' : 'headingSm'} style={styles.number}>
          {shownAccuracy(accuracy)}
        </Text>
      </View>
    </Tip>
  );
}

/**
 * "You" beside what it is up, "+10" and a few pieces (124), which most finished
 * games show, and the word before "100" (132), at the usual text size.
 */
const NAMED_TEXT = 256;

/**
 * Whether "Accuracy" and a number fit beside a name in `room`, what the bar's
 * name and mark share (PlayerBar's `onRoom`), at the text scale `useFontScale`.
 */
export const accuracyNamed = (room: number, fontScale: number) =>
  room >= PLAYER_DISC.gap.wide + NAMED_TEXT * fontScale;

const styles = StyleSheet.create({
  mark: { flexDirection: 'row', alignItems: 'baseline', gap: 8 },
  number: { fontFamily: fonts.mono, fontVariant: ['tabular-nums'] },
});
