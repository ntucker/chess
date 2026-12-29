import { createContext, use } from 'react';
import { ScrollView, View, type ViewProps } from 'react-native';

/** Whether a scrolling `Sheet` is around, which scrolls all it holds. */
export const InSheet = createContext(false);

/**
 * A list kept short, `maxHeight` at most, and scrolled by itself: in a panel,
 * which doesn't scroll. In a `Sheet` it is as tall as what it holds and
 * scrolls with the rest, since a scroller inside another fights it, and the
 * sheet's drag, for each swipe. A tap with the keyboard up presses what it
 * lands on.
 */
export function InnerScroll({
  maxHeight,
  ...props
}: Pick<ViewProps, 'accessibilityLabel' | 'children'> & { readonly maxHeight: number }) {
  if (use(InSheet)) return <View {...props} />;
  return (
    <ScrollView
      nestedScrollEnabled
      keyboardShouldPersistTaps="handled"
      style={{ flexGrow: 0, maxHeight }}
      {...props}
    />
  );
}
