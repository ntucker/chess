import { a11yState, Pressable, type PressableProps, useTheme } from '@reactive/silk-native';
import type { ComponentRef, ReactNode, Ref } from 'react';
import { type StyleProp, StyleSheet, type View, type ViewStyle } from 'react-native';

import { narrowCalc, narrowLength, narrowStyles } from '@/theme/narrow';
import { useNarrowStyles } from '@/theme/Narrow';
import { TOUCH_TARGET, touchTarget } from '@/theme/touch';
import { Icon, type IconName } from '@/components/Icon';

type Props = Base &
  (
    | {
        readonly icon: IconName;
        readonly iconSize: number;
        readonly face?: never;
      }
    /** Its face in place of an icon, drawn in `ink`: the notation switch's piece. */
    | {
        readonly face: (ink: string) => ReactNode;
        readonly icon?: never;
        readonly iconSize?: never;
      }
  );

interface Base extends Pick<
  PressableProps,
  | 'accessibilityRole'
  | 'accessibilityLabel'
  | 'accessibilityHint'
  | 'aria-expanded'
  | 'href'
  | 'hrefAttrs'
  | 'onPress'
  | 'onLongPress'
  | 'delayLongPress'
  | 'disabled'
> {
  /** Whether it is on, for a switch. */
  readonly checked?: boolean;
  /** Over its own size: one outside the header grows to what a finger can hit (`touchTarget`). */
  readonly style?: StyleProp<ViewStyle>;
  readonly ref?: Ref<ComponentRef<typeof View>>;
}

/**
 * A round icon button in the header (the source link, settings, a back
 * button, the theme button), or the close of a sheet, or the
 * scoresheet's notation switch. It stays quiet in the
 * secondary ink and lights up on hover, like the transport's buttons.
 */
export function HeaderButton({ icon, iconSize, face, checked, style, ...pressable }: Props) {
  const { theme } = useTheme();
  const { color } = theme.semantic;
  const styles = useNarrowStyles(STYLES);
  return (
    <Pressable
      {...pressable}
      {...(checked !== undefined && a11yState({ checked }))}
      style={({ pressed, hovered }) => [
        styles.button,
        pressable.disabled
          ? STATIC.disabled
          : (pressed || hovered) && { backgroundColor: color.tones.neutral.subtle },
        style,
      ]}
    >
      {({ pressed, hovered }) => {
        const ink = pressed || hovered ? color.textPrimary : color.textSecondary;
        return face ? face(ink) : <Icon name={icon} size={iconSize} color={ink} />;
      }}
    </Pressable>
  );
}

/** The button's size, smaller on a narrow page, where the header is slim. */
export const HEADER_BUTTON_SIZE = narrowLength('header-button-size', 36);

/**
 * The margin at each end of a button grown to a finger (`touchTarget`) that
 * leaves it `room` pixels of the layout there, with a mouse and a finger alike:
 * as tall as the text beside it, or as wide as its icon, which then ends where
 * the text above and below it does.
 */
export const buttonOverlap = (room: number): number =>
  narrowCalc(
    `(${room}px - max(${touchTarget}, ${HEADER_BUTTON_SIZE.css})) / 2`,
    (room - TOUCH_TARGET) / 2,
  );

const STYLES = narrowStyles((px) => ({
  button: {
    width: px(HEADER_BUTTON_SIZE),
    height: px(HEADER_BUTTON_SIZE),
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
  },
}));

const STATIC = StyleSheet.create({
  /** As silk's controls show they do nothing now; a tap goes to the tooltip around it, which may say why. */
  disabled: { opacity: 0.4, pointerEvents: 'none' },
});
