import type { IconName } from '@/components/Icon';
import type { Speed } from '@/import/game';

/** What stands for each pace. */
export const SPEED_ICON: Record<Speed, IconName> = {
  bullet: 'rocket-outline',
  blitz: 'flash-outline',
  rapid: 'timer-outline',
  classical: 'hourglass-outline',
  daily: 'sunny-outline',
};
