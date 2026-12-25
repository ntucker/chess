import type { IconAction } from '@/components/IconActions';
import type { SavedSetup } from '@/opportunity/saved';

import type { FinderProps } from './OpportunityList';

/** `setup`'s bookmark that saves it on the device: none without a lesson to save it under (`onSave`). */
export const saveAction = (
  onSave: FinderProps['onSave'],
  setup: SavedSetup,
): IconAction | undefined =>
  onSave && { icon: 'bookmark-outline', tip: 'Save', onPress: () => onSave(setup) };

/** A saved set-up's bookmark that forgets it. */
export const forgetAction = (onUnsave: () => void): IconAction => ({
  icon: 'bookmark',
  tip: 'Remove from saved',
  onPress: onUnsave,
});
