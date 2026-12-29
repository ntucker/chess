import { IconButton, type IconButtonProps } from '@/components/IconButton';
import { touchTarget } from '@/theme/touch';

/** An icon button beside what is told of a person: those in one row share its room. */
export function PersonAction(props: IconButtonProps) {
  return <IconButton {...props} iconSize={18} style={BUTTON} tipStyle={SHARE} />;
}

/** Each takes as much of the row as the next. */
const SHARE = { flex: 1 } as const;
const BUTTON = { width: '100%', minHeight: touchTarget } as const;
