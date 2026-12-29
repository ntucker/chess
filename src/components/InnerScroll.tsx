import { createContext, use } from 'react';
import { ScrollView, View, type ViewProps } from 'react-native';

/** Whether a scrolling `Sheet` is around, which scrolls all it holds. */
export const InSheet = createContext(false);

/**
 * A list kept short, `maxHeight` at most, and scrolled by itself: in a panel,
 * which doesn't scroll. In a `Sheet` it is as tall as what it holds and
 * scrolls with the rest: a scroller inside the sheet's own, which its drag
 * also closes, would leave each swipe to be fought over by three. A tap with the keyboard up presses what it
 * lands on.
 */
export function InnerScroll({
  maxHeight,
  ...props
}: Pick<ViewProps, 'accessibilityLabel' | 'children'> & { readonly maxHeight: number }) {
  if (use(InSheet)) return <View {...props} />;
  return (
    <ScrollView keyboardShouldPersistTaps="handled" style={{ flexGrow: 0, maxHeight }} {...props} />
  );
}
