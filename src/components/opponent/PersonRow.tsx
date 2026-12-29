import { Pressable, Text, useTheme } from '@reactive/silk-native';
import { StyleSheet } from 'react-native';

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
      <Text role="body" numberOfLines={1} style={styles.name}>
        {name}
      </Text>
      <Text role="caption" tone="secondary" numberOfLines={1}>
        {about}
      </Text>
    </Pressable>
  );
}

export const PERSON_ROW = 52;

const styles = StyleSheet.create({
  row: {
    minHeight: PERSON_ROW,
    justifyContent: 'center',
    gap: 2,
    paddingHorizontal: 10,
    borderRadius: 12,
  },
  name: { fontWeight: '600' },
});
