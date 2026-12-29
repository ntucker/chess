import { a11yState, Pressable, Text, useTheme } from '@reactive/silk-native';
import type { ComponentRef, ReactNode, Ref } from 'react';
import { StyleSheet, View } from 'react-native';

import { SiteMark } from '@/components/sites/SiteMark';
import type { GameSite } from '@/game/origin';
import { useFontScale } from '@/theme/Narrow';
import { lineHeightOf } from '@/theme/theme';

/** The people one is chosen from, each a `PersonChip`, in rows. */
export function PersonChips({
  label,
  ref,
  children,
}: {
  /** What the choice is of, for screen readers: "Who you play". */
  readonly label: string;
  readonly ref?: Ref<ComponentRef<typeof View>>;
  readonly children: ReactNode;
}) {
  return (
    <View ref={ref} accessibilityRole="radiogroup" accessibilityLabel={label} style={styles.people}>
      {children}
    </View>
  );
}

/** One of the people to choose from, as a pill, outlined in the accent while chosen. */
export function PersonChip({
  chosen,
  onPress,
  sites = [],
  children,
}: {
  readonly chosen: boolean;
  readonly onPress: () => void;
  /** Where they play, each site's mark before the name; none for nobody in particular. */
  readonly sites?: readonly GameSite[];
  readonly children: string;
}) {
  const { color } = useTheme().theme.semantic;
  const { accent, neutral } = color.tones;
  return (
    <Pressable
      accessibilityRole="radio"
      {...a11yState({ checked: chosen })}
      onPress={onPress}
      style={({ hovered, pressed }) => [
        styles.chip,
        {
          borderColor: chosen ? accent.solid : neutral.border,
          backgroundColor: chosen
            ? accent.subtle
            : hovered || pressed
              ? neutral.subtle
              : 'transparent',
        },
      ]}
    >
      {sites.map((site) => (
        <SiteMark key={site} site={site} />
      ))}
      <Text role="label" tone={chosen ? 'primary' : 'secondary'} numberOfLines={1}>
        {children}
      </Text>
    </Pressable>
  );
}

const HEIGHT = 34;
const BORDER = 1.5;

/** A chip's height at the learner's text size. */
export const useChipHeight = () =>
  Math.max(HEIGHT, lineHeightOf('label') * useFontScale() + 2 * BORDER);

/** The space between two chips, and between two rows of them. */
export const CHIP_GAP = 8;

const styles = StyleSheet.create({
  people: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: CHIP_GAP },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    maxWidth: '100%',
    minHeight: HEIGHT,
    paddingHorizontal: 12,
    borderRadius: 999,
    borderWidth: BORDER,
  },
});
