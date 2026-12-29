import { useTheme } from '@reactive/silk-native';
import type { ComponentRef, Ref } from 'react';
import type { StyleProp, View, ViewStyle } from 'react-native';

import { HeaderButton } from './HeaderButton';
import { Icon, type IconName } from './Icon';
import { Tip } from './Tip';

export interface IconButtonProps {
  readonly ref?: Ref<ComponentRef<typeof View>>;
  readonly icon: IconName;
  readonly label: string;
  /** What it does, or why it can't, which a disabled one tells the keyboard too. */
  readonly tip: string;
  readonly disabled?: boolean;
  /** It is on, as a choice other than the usual one: in the accent. */
  readonly on?: boolean;
  /** Whether what it opens shows, for a button that opens something. */
  readonly expanded?: boolean;
  readonly onPress: () => void;
}

/** A quiet icon button within a page, its tooltip saying what it does. `PersonAction` is one in a row. */
export function IconButton({
  ref,
  icon,
  iconSize,
  label,
  tip,
  disabled = false,
  on,
  expanded,
  onPress,
  style,
  tipStyle,
}: IconButtonProps & {
  readonly iconSize: number;
  readonly style: StyleProp<ViewStyle>;
  readonly tipStyle?: ViewStyle;
}) {
  const { accent } = useTheme().theme.semantic.color.tones;
  return (
    <Tip tip={tip} focusable={disabled} style={tipStyle}>
      <HeaderButton
        ref={ref}
        face={(ink) => <Icon name={icon} size={iconSize} color={on ? accent.text : ink} />}
        accessibilityRole="button"
        accessibilityLabel={label}
        aria-expanded={expanded}
        disabled={disabled}
        style={style}
        onPress={onPress}
      />
    </Tip>
  );
}
