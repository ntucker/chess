import { Pressable, Text, useTheme } from '@reactive/silk-native';
import { StyleSheet } from 'react-native';

import { useFontScale } from '@/theme/Narrow';

/** A person to pick: their name, over what is known of them. */
export function PersonRow({
  name,
  about,
  accessibilityLabel,
  disabled,
  onPress,
}: {
  readonly name: string;
  readonly about: string;
  readonly accessibilityLabel?: string;
  readonly disabled?: boolean;
  readonly onPress: () => void;
}) {
  const { color } = useTheme().theme.semantic;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      disabled={disabled}
      onPress={onPress}
      style={({ hovered, pressed }) => [
        styles.row,
        (hovered || pressed) && { backgroundColor: color.tones.neutral.subtle },
      ]}
    >
      <Text role="body" style={styles.name}>
        {name}
      </Text>
      <Text role="caption" tone="secondary">
        {about}
      </Text>
    </Pressable>
  );
}

const HEIGHT = 52;
/** The room its two lines of text take, and the space around them. */
const LINES = { height: 40, around: 10 };

/** A row's height at the learner's text size, while neither line wraps. */
export const usePersonRowHeight = () =>
  Math.max(HEIGHT, LINES.height * useFontScale() + LINES.around);

const styles = StyleSheet.create({
  row: {
    minHeight: HEIGHT,
    justifyContent: 'center',
    gap: 2,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
  },
  name: { fontWeight: '600' },
});
