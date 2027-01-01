import { Pressable, Text, useTheme } from '@reactive/silk-native';
import { StyleSheet } from 'react-native';

import { useFontScale } from '@/theme/Narrow';
import { lineHeightOf } from '@/theme/theme';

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
/** The space above its two lines of text, and as much below, and that between them. */
const SPACE = { above: 4, between: 2 };

/**
 * How tall a row is at the learner's text size while neither line wraps, and
 * how tall a list of them to scroll through is.
 */
export function usePersonRow() {
  const scale = useFontScale();
  const name = lineHeightOf('body') * scale;
  const text = name + SPACE.between + lineHeightOf('caption') * scale;
  const height = Math.max(HEIGHT, text + 2 * SPACE.above);
  return {
    height,
    // Three people and the next one's name cut through, which says there are more.
    listHeight: 3 * height + (height - text + name) / 2,
  };
}

const styles = StyleSheet.create({
  row: {
    minHeight: HEIGHT,
    justifyContent: 'center',
    gap: SPACE.between,
    paddingHorizontal: 10,
    paddingVertical: SPACE.above,
    borderRadius: 12,
  },
  name: { fontWeight: '600' },
});
