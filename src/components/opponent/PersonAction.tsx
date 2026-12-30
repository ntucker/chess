import { IconButton, type IconButtonProps } from '@/components/IconButton';
import { touchTarget } from '@/theme/touch';

/** The size of its icon. */
export const ACTION_ICON = 18;
/** Its least width: a finger's target takes more where there is room. */
export const ACTION_WIDTH = 36;

/** An icon button beside what is told of a person: those in one row share its room. */
export function PersonAction(props: Pick<IconButtonProps, 'icon' | 'label' | 'tip' | 'onPress'>) {
  return <IconButton {...props} iconSize={ACTION_ICON} style={BUTTON} tipStyle={SHARE} />;
}

/** Each takes as much of the row as the next. */
const SHARE = { flex: 1 } as const;
const BUTTON = { width: '100%', minHeight: touchTarget } as const;
