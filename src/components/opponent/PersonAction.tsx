import { HeaderButton } from '@/components/HeaderButton';
import type { IconName } from '@/components/Icon';
import { Tip } from '@/components/Tip';
import { touchTarget } from '@/theme/touch';

interface Props {
  readonly icon: IconName;
  readonly label: string;
  readonly tip: string;
  readonly disabled?: boolean;
  readonly onPress: () => void;
}

/** The size of its icon. */
export const ACTION_ICON = 18;
/** Its least width: a finger's target takes more where there is room. */
export const ACTION_WIDTH = 36;

/** An icon button beside what is told of a person: those in one row share its room. */
export function PersonAction({ icon, label, tip, disabled = false, onPress }: Props) {
  return (
    <Tip tip={tip} focusable={disabled} style={SHARE}>
      <HeaderButton
        icon={icon}
        iconSize={ACTION_ICON}
        accessibilityRole="button"
        accessibilityLabel={label}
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
