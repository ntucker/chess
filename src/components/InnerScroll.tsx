import { createContext, use } from 'react';
import { ScrollView, View, type ViewProps } from 'react-native';

/** Whether a panel that slides, scrolls all it holds and drags shut is around (a `Sheet`, or a popover on a phone). */
export const InSlidingPanel = createContext(false);

/**
 * A list kept short, `maxHeight` at most, and scrolled by itself, so what
 * follows it in a panel stays near. In a panel that slides it is as tall as
 * what it holds and scrolls with the rest: a scroller of its own would compete
 * for each swipe with the panel's scrolling and with the drag that closes it.
 * A tap with the keyboard up presses what it lands on.
 */
export function InnerScroll({
  maxHeight,
  ...props
}: Pick<ViewProps, 'accessibilityLabel' | 'children'> & { readonly maxHeight: number }) {
  if (use(InSlidingPanel)) return <View {...props} />;
  return (
    <ScrollView
      // Without it, Android gives each swipe to the panel when that scrolls too.
      nestedScrollEnabled
      keyboardShouldPersistTaps="handled"
      style={{ flexGrow: 0, maxHeight }}
      {...props}
    />
  );
}
