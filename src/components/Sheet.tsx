import { Dialog, Inline } from '@reactive/silk-native';
import { type ReactNode, useEffect, useEffectEvent, useSyncExternalStore } from 'react';
import { Keyboard } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { HEADER_BUTTON_SIZE, HeaderButton } from '@/components/HeaderButton';
import { InSlidingPanel } from '@/components/InnerScroll';
import { useInFront } from '@/context/inFront';
import { narrowStyles } from '@/theme/narrow';
import { RowKeeper, useKeeper, useNarrowStyles } from '@/theme/Narrow';
import { themes } from '@/theme/theme';

interface Props {
  /** Whether it shows: it slides up as this turns on and down as it turns off. */
  readonly open: boolean;
  /** The sheet's name, at its top and for screen readers. */
  readonly title: string;
  /** A small control in the sheet's head, beside its title. */
  readonly aside?: ReactNode;
  /**
   * The close button, a tap beside the sheet, Escape, Android's back button,
   * dragging the sheet down, or another screen coming on top of this one.
   */
  readonly onClose: () => void;
  readonly children: ReactNode;
}

/**
 * A sheet that rises from the bottom of the screen over a veiled page, for
 * what a small screen has no room to keep in view, such as settings. Its
 * content scrolls once taller than the screen allows, and keeps a row in view
 * that asks to be (`useAppearInView`). Silk's bottom Dialog
 * from its `/gesture` entry, so it traps focus on the web, works the same on
 * Android, and drags down to close. On Android a pull-down at the content's
 * top moves the sheet; on the web a drag in the content is the browser's
 * scrolling, so only the head and handle drag it there, unless all of it fits.
 */
export function Sheet({ open, title, aside, onClose, children }: Props) {
  // A screen left underneath stays mounted, and the dialog would cover the one on top.
  const inFront = useInFront();
  const close = useEffectEvent(onClose);
  const styles = useNarrowStyles(STYLES);
  const bottom = useBottomInset();
  const { keeper, scrollProps } = useKeeper(0, undefined);
  useEffect(() => {
    if (open && !inFront) close();
  }, [open, inFront]);
  return (
    <Dialog.Root open={open} onOpenChange={onClose}>
      <Dialog.Content
        placement="bottom"
        testID="sheet"
        style={[styles.sheet, { paddingBottom: bottom }]}
      >
        <Inline align="center" justify="between" wrap="nowrap" style={styles.head}>
          <Inline gap="3" align="center" wrap="nowrap">
            <Dialog.Title>{title}</Dialog.Title>
            {aside}
          </Inline>
          <HeaderButton
            icon="close"
            iconSize={CLOSE_ICON}
            accessibilityRole="button"
            accessibilityLabel="Close"
            onPress={onClose}
          />
        </Inline>
        <Dialog.ScrollView
          contentContainerStyle={styles.content}
          // A tap with the keyboard up presses what it lands on, as in Page.
          keyboardShouldPersistTaps="handled"
          {...scrollProps}
        >
          <RowKeeper value={keeper}>
            <InSlidingPanel value>{children}</InSlidingPanel>
          </RowKeeper>
        </Dialog.ScrollView>
      </Dialog.Content>
    </Dialog.Root>
  );
}

/**
 * What covers the sheet's foot on native: Android's navigation bar, and the
 * keyboard over it. The app is edge-to-edge, so the sheet runs to the screen's
 * bottom edge under both, and its padding (0 in STYLES) takes their height
 * instead. The web's sheet ends above the browser's bars.
 */
const useBottomInset =
  process.env.EXPO_OS === 'web' ? () => 0 : () => useSafeAreaInsets().bottom + useKeyboardHeight();

/** How far the keyboard rises above the navigation bar, as Android measures it: 0 while it is down. */
const useKeyboardHeight = () => useSyncExternalStore(onKeyboard, keyboardHeight);

const keyboardHeight = () => Keyboard.metrics()?.height ?? 0;

function onKeyboard(changed: () => void) {
  const shown = Keyboard.addListener('keyboardDidShow', changed);
  const hidden = Keyboard.addListener('keyboardDidHide', changed);
  return () => {
    shown.remove();
    hidden.remove();
  };
}

/** Space inside the sheet: Silk's step 5. */
const INSET = themes.dark.semantic.space[5];
/** Space between the sheet's head and what it holds: Silk's step 3. */
const HEAD_GAP = themes.dark.semantic.space[3];
const CLOSE_ICON = 22;
/**
 * The head's inset above and beside the close button: INSET less the
 * button's own padding around its icon, so the icon lines up with the content.
 */
const AROUND_BUTTON = HEADER_BUTTON_SIZE.minus(CLOSE_ICON).times(-0.5).plus(INSET);

const STYLES = narrowStyles((px) => ({
  head: { paddingTop: px(AROUND_BUTTON), paddingLeft: INSET, paddingRight: px(AROUND_BUTTON) },
  // The head and the scrolling content keep their own insets, so the content scrolls edge to edge.
  sheet: { maxWidth: 560, padding: 0 },
  content: { padding: INSET, paddingTop: HEAD_GAP },
}));
