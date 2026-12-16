import { a11yState, Pressable, Surface, Text, useTheme } from '@reactive/silk-native';
import { oklch } from '@reactive/silk-core/color';
import { Fragment, type ReactNode } from 'react';
import { StyleSheet } from 'react-native';

import { Tip } from '@/components/Tip';

const SHADOW_INK = oklch(0, 0, 0);

interface PillOption<T extends string> {
  readonly value: T;
  readonly label: string;
  /** Drawn before the label, in the label's ink: the primary when chosen, else the secondary. */
  readonly icon?: (ink: string) => ReactNode;
}

interface Props<T extends string> {
  /** Names the choice for screen readers. */
  readonly label: string;
  readonly options: readonly PillOption<T>[];
  readonly value: T;
  readonly onChange: (value: T) => void;
  /** Shows each option's icon alone, its label in a tooltip. */
  readonly iconsOnly?: boolean;
}

/** A switch between a few options, in a sunken pill; the chosen one is raised. */
export function PillChoice<T extends string>({
  label,
  options,
  value,
  onChange,
  iconsOnly,
}: Props<T>) {
  const { theme } = useTheme();
  const { color, shadow } = theme.semantic;
  return (
    <Surface
      elevation="sunken"
      border="subtle"
      accessibilityRole="radiogroup"
      accessibilityLabel={label}
      style={styles.track}
    >
      {options.map((option) => {
        const selected = option.value === value;
        const pressable = (
          <Pressable
            accessibilityRole="radio"
            accessibilityLabel={iconsOnly ? option.label : undefined}
            {...a11yState({ checked: selected })}
            onPress={() => onChange(option.value)}
            style={[
              styles.option,
              iconsOnly ? styles.iconOption : styles.labelOption,
              selected && {
                backgroundColor: color.surfaceRaised,
                shadowColor: SHADOW_INK,
                shadowOpacity: shadow.raised.opacity,
                shadowRadius: 6,
                shadowOffset: { width: 0, height: 2 },
                elevation: 2,
              },
            ]}
          >
            {option.icon?.(selected ? color.textPrimary : color.textSecondary)}
            {iconsOnly ? null : (
              <Text role="label" tone={selected ? 'primary' : 'secondary'}>
                {option.label}
              </Text>
            )}
          </Pressable>
        );
        // An icon alone names its option in a tooltip.
        return iconsOnly ? (
          <Tip key={option.value} tip={option.label}>
            {pressable}
          </Tip>
        ) : (
          <Fragment key={option.value}>{pressable}</Fragment>
        );
      })}
    </Surface>
  );
}

/** A round option's width, icons only. */
const ICON_OPTION = 36;
/** The track's padding, round its options. */
const TRACK_PADDING = 3;

/** An icons-only pill's width, for `count` options: theirs, the track's padding and its hairline border. */
export const iconsOnlyWidth = (count: number) => count * ICON_OPTION + 2 * (TRACK_PADDING + 1);

const styles = StyleSheet.create({
  track: { flexDirection: 'row', borderRadius: 999, padding: TRACK_PADDING },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderRadius: 999,
    paddingVertical: 8,
  },
  // Labelled options share the pill's width.
  labelOption: { flex: 1 },
  // A round slot as tall as a labelled option, and as wide. Set no `flex`: `flex: 1` natively
  // and `flex: 0` on React Native Web each set a flex basis of 0, which overrides `width`.
  iconOption: { width: ICON_OPTION },
});
