import { a11yState, Pressable, Surface, Text, useTheme } from '@reactive/silk-native';
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { MaybeTip } from '@/components/Tip';
import { pillShadow } from '@/theme/shadow';
import { DISABLED, lineHeightOf } from '@/theme/theme';
import { touchOverlap, touchPadding } from '@/theme/touch';

interface PillOption<T extends string> {
  readonly value: T;
  readonly label: string;
  /** What screen readers call it, where that is more than `label`. */
  readonly spoken?: string;
  /** Drawn before the label, in the label's ink: the primary when chosen, else the secondary. */
  readonly icon?: (ink: string) => ReactNode;
  /** What choosing it does, in a tooltip; an icon alone has its label there instead. */
  readonly tip?: string;
  /** It can't be chosen now. */
  readonly disabled?: boolean;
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
  const { color } = theme.semantic;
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
        const tip = iconsOnly ? option.label : option.tip;
        // Labelled options share the pill's width, or the triggers of their tips do.
        const share = iconsOnly ? undefined : styles.labelOption;
        const pressable = (
          <Pressable
            accessibilityRole="radio"
            accessibilityLabel={option.spoken ?? (iconsOnly ? option.label : undefined)}
            {...a11yState({ checked: selected })}
            disabled={option.disabled}
            onPress={() => onChange(option.value)}
            style={[styles.target, iconsOnly ? styles.iconOption : !tip && share]}
          >
            <View
              // Android leaves out a view that draws nothing, and gives it square corners once it draws.
              collapsable={false}
              style={[
                styles.option,
                option.disabled && DISABLED,
                selected && { backgroundColor: color.surfaceRaised, ...pillShadow(theme) },
              ]}
            >
              {option.icon?.(selected ? color.textPrimary : color.textSecondary)}
              {iconsOnly ? null : (
                <Text
                  role="label"
                  tone={selected ? 'primary' : 'secondary'}
                  numberOfLines={1}
                  style={styles.label}
                >
                  {option.label}
                </Text>
              )}
            </View>
          </Pressable>
        );
        return (
          <MaybeTip key={option.value} tip={tip} style={share} focusable={option.disabled}>
            {pressable}
          </MaybeTip>
        );
      })}
    </Surface>
  );
}

/** A round option's width, icons only. */
const ICON_OPTION = 36;
/** An option's padding above and below its label. */
const OPTION_PADDING = 8;
/** An option's height at the usual text size. */
const OPTION_HEIGHT = lineHeightOf('label') + 2 * OPTION_PADDING;
/** The track's padding, round its options. */
const TRACK_PADDING = 3;

/** An icons-only pill's width, for `count` options: theirs, the track's padding and its hairline border. */
export const iconsOnlyWidth = (count: number) => count * ICON_OPTION + 2 * (TRACK_PADDING + 1);

const styles = StyleSheet.create({
  track: { flexDirection: 'row', borderRadius: 999, padding: TRACK_PADDING },
  // A finger's height, a little past the track: around it goes at least that much room.
  target: {
    paddingVertical: touchPadding(OPTION_HEIGHT),
    marginVertical: touchOverlap(OPTION_HEIGHT),
    borderRadius: 999,
  },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderRadius: 999,
    paddingVertical: OPTION_PADDING,
  },
  labelOption: { flex: 1 },
  label: { flexShrink: 1 },
  // A round slot as tall as a labelled option, and as wide. Set no `flex`: `flex: 1` natively
  // and `flex: 0` on React Native Web each set a flex basis of 0, which overrides `width`.
  iconOption: { width: ICON_OPTION },
});
