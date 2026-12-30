import { useTheme } from '@reactive/silk-native';
import type { ComponentRef, Ref } from 'react';
import type { StyleProp, View, ViewStyle } from 'react-native';

import { HeaderButton } from './HeaderButton';
import { Icon, type IconName } from './Icon';
import { Tip } from './Tip';

export interface IconButtonProps {
  readonly ref?: Ref<ComponentRef<typeof View>>;
  readonly icon: IconName;
  readonly iconSize: number;
  readonly label: string;
  /** What it does, or why it can't, which a disabled one tells the keyboard too. */
  readonly tip: string;
  /** It is on, as a choice other than the usual one: in the accent. */
  readonly on?: boolean;
  /** Whether what it opens shows, for a button that opens something. */
  readonly expanded?: boolean;
  /** None where it can't be done now, which `tip` then says why. */
  readonly onPress: (() => void) | undefined;
  readonly style: StyleProp<ViewStyle>;
  /** Of the tooltip's box around it. */
  readonly tipStyle?: ViewStyle;
}

/** A quiet icon button within a page, its tooltip saying what it does. `PersonAction` is one in a row. */
export function IconButton({
  ref,
  icon,
  iconSize,
  label,
  tip,
  on,
  expanded,
  onPress,
  style,
  tipStyle,
}: IconButtonProps) {
  const { accent } = useTheme().theme.semantic.color.tones;
  return (
    <Tip tip={tip} focusable={!onPress} style={tipStyle}>
      <HeaderButton
        ref={ref}
        face={(ink) => <Icon name={icon} size={iconSize} color={on ? accent.text : ink} />}
        accessibilityRole="button"
        accessibilityLabel={label}
        aria-expanded={expanded}
        disabled={!onPress}
        style={style}
        onPress={onPress}
      />
    </Tip>
  );
}
