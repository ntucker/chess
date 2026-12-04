import type { IconAction } from '@/components/IconActions';

/** A set-up's bookmark that saves it on the device. */
export const saveAction = (onSave: () => void): IconAction => ({
  icon: 'bookmark-outline',
  tip: 'Save',
  onPress: onSave,
});

/** A saved set-up's bookmark that forgets it. */
export const forgetAction = (onUnsave: () => void): IconAction => ({
  icon: 'bookmark',
  tip: 'Remove from saved',
  onPress: onUnsave,
});
