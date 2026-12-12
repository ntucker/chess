import { useEffect, useEffectEvent } from 'react';
import { BackHandler } from 'react-native';

import { useScreenKeys } from '@/components/useScreenKeys';
import { useInFront } from '@/components/inFront';

/**
 * Closes a panel open in the page the way a dialog closes, while this screen
 * is in front: Escape on the web, and Android's back button or gesture,
 * which then closes the panel instead of leaving the screen. A dialog or
 * pop-up over the page takes them first. With no `onClose` (a page beside
 * the shown one, mounted while out of view), it leaves them to the screen.
 */
export function useCloseKeys(onClose: (() => void) | undefined) {
  useScreenKeys(
    onClose &&
      ((event) => {
        if (event.key === 'Escape') onClose();
      }),
  );
  const inFront = useInFront();
  const open = onClose !== undefined;
  const close = useEffectEvent(() => onClose?.());
  useEffect(() => {
    if (!inFront || !open) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      close();
      return true;
    });
    return () => subscription.remove();
  }, [inFront, open]);
}
