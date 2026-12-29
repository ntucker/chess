import { ScrollView, type ScrollViewProps } from 'react-native';
import { ScrollView as GestureScrollView } from 'react-native-gesture-handler';

/**
 * A list with its own scrolling, inside a panel or a `Sheet` that may scroll
 * too. On Android a sheet's drag takes every swipe that begins in a scroll view
 * the gesture handler doesn't know, so there it is the handler's own. A tap
 * with the keyboard up presses what it lands on.
 */
export const InnerScroll = (
  props: Omit<ScrollViewProps, 'nestedScrollEnabled' | 'keyboardShouldPersistTaps'>,
) => <Scroll nestedScrollEnabled keyboardShouldPersistTaps="handled" {...props} />;

const Scroll = process.env.EXPO_OS === 'web' ? ScrollView : GestureScrollView;
