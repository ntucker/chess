import { ScrollView, type ScrollViewProps } from 'react-native';
import { ScrollView as GestureScrollView } from 'react-native-gesture-handler';

/**
 * A short list that scrolls by itself, in a panel or in a `Sheet`, whose own
 * content scrolls too. On Android a sheet's drag takes every swipe that
 * begins in a scroll view the gesture handler doesn't know, so there it is
 * the handler's own. A tap with the keyboard up presses what it lands on.
 */
export const InnerScroll = (props: Omit<ScrollViewProps, 'nestedScrollEnabled'>) => (
  <Scroll nestedScrollEnabled keyboardShouldPersistTaps="handled" {...props} />
);

const Scroll = process.env.EXPO_OS === 'web' ? ScrollView : GestureScrollView;
