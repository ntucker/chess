import { Text, useTheme } from '@reactive/silk-native';
import { type StyleProp, StyleSheet, type TextStyle } from 'react-native';

/**
 * A guide's title over what it says, where several speak of one position: its
 * moves in the list, or its notes on the idea card.
 */
export function GuideName({
  children,
  style,
}: {
  readonly children: string;
  readonly style?: StyleProp<TextStyle>;
}) {
  const { color } = useTheme().theme.semantic;
  return (
    <Text
      role="bodySm"
      accessibilityRole="header"
      style={[styles.name, { color: color.tones.accent.text }, style]}
    >
      {children}
    </Text>
  );
}

const styles = StyleSheet.create({ name: { fontWeight: '600' } });
