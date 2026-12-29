import { useTheme } from '@reactive/silk-native';
import type { ComponentRef, Ref } from 'react';
import type { View } from 'react-native';

import { HeaderButton } from '@/components/HeaderButton';
import { Icon, type IconName } from '@/components/Icon';
import { Tip } from '@/components/Tip';
import { touchTarget } from '@/theme/touch';

interface Props {
  readonly ref?: Ref<ComponentRef<typeof View>>;
  readonly icon: IconName;
  readonly label: string;
  readonly tip: string;
  readonly disabled?: boolean;
  /** It is on, as a choice other than the usual one: in the accent. */
  readonly on?: boolean;
  /** Whether what it opens shows, for a button that opens something. */
  readonly expanded?: boolean;
  readonly onPress: () => void;
}

/** The size of its icon. */
export const ACTION_ICON = 18;
/** Its least width: a finger's target takes more where there is room. */
export const ACTION_WIDTH = 36;

/** An icon button beside what is told of a person: those in one row share its room. */
export function PersonAction({
  ref,
  icon,
  label,
  tip,
  disabled = false,
  on,
  expanded,
  onPress,
}: Props) {
  const { accent } = useTheme().theme.semantic.color.tones;
  return (
    <Tip tip={tip} focusable={disabled} style={SHARE}>
      <HeaderButton
        ref={ref}
        face={(ink) => <Icon name={icon} size={ACTION_ICON} color={on ? accent.text : ink} />}
        accessibilityRole="button"
        accessibilityLabel={label}
        aria-expanded={expanded}
        disabled={disabled}
        style={BUTTON}
        onPress={onPress}
      />
    </Tip>
  );
}

/** Each takes as much of the row as the next. */
const SHARE = { flex: 1 } as const;
const BUTTON = { width: '100%', minHeight: touchTarget } as const;
