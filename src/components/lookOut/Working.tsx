import { Spinner, Text } from '@reactive/silk-native';
import { StyleSheet, View } from 'react-native';

import { Tip } from '@/components/Tip';

/** That a list is still being worked out: how much is left, and in its tooltip what is done. */
export function Working({
  label,
  text,
  tip,
  stuck = false,
}: {
  /** What the spinner says to a screen reader. */
  readonly label: string;
  readonly text: string;
  readonly tip: string;
  /** Whether nothing is being done, as after what it waits for failed. */
  readonly stuck?: boolean;
}) {
  return (
    <View style={styles.row}>
      {stuck ? null : <Spinner size="sm" tone="accent" label={label} />}
      <Tip tip={tip} style={styles.text} focusable>
        <Text role="label" tone="secondary" style={styles.text}>
          {text}
        </Text>
      </Tip>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 36 },
  // Large text wraps rather than run off the screen.
  text: { flexShrink: 1 },
});
