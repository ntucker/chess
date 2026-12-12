import { useTheme } from '@reactive/silk-native';
import { StyleSheet, View } from 'react-native';

/** Dots from a row's name to what it lists, as a printed program sets its pages. */
export function Leader() {
  const { theme } = useTheme();
  return (
    <View
      style={[styles.leader, { borderBottomColor: theme.semantic.color.tones.neutral.border }]}
    />
  );
}

const styles = StyleSheet.create({
  leader: {
    flexGrow: 1,
    minWidth: 24,
    borderBottomWidth: 1,
    borderStyle: 'dotted',
    alignSelf: 'center',
    marginTop: 6,
  },
});
