import { Stack, useIsFocused } from 'expo-router';
import type { ReactNode } from 'react';

import { InFront } from '@/context/inFront';

/** The app's root Stack, which tells each screen whether it is in front (`screenLayout`). */
export const ScreenStack = () => (
  <Stack screenLayout={screenLayout} screenOptions={{ headerShown: false }} />
);

/**
 * A Stack's `screenLayout` that tells each screen whether it is in front
 * (`useInFront`). The navigator calls it as a function, outside the screen,
 * so it hands the screen to a component, which reads that screen's focus.
 */
export const screenLayout = ({ children }: { readonly children: ReactNode }) => (
  <ScreenInFront>{children}</ScreenInFront>
);

function ScreenInFront({ children }: { readonly children: ReactNode }) {
  return <InFront value={useIsFocused()}>{children}</InFront>;
}
