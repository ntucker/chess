import { useIsFocused } from 'expo-router';
import type { ReactNode } from 'react';

import { InFront } from '@/components/inFront';

/**
 * The root Stack's `screenLayout`: tells each screen whether it is in front
 * (`useInFront`). The navigator calls it as a function, outside the screen,
 * so it hands the screen to a component, which reads that screen's focus.
 */
export const screenLayout = ({ children }: { readonly children: ReactNode }) => (
  <ScreenInFront>{children}</ScreenInFront>
);

function ScreenInFront({ children }: { readonly children: ReactNode }) {
  return <InFront value={useIsFocused()}>{children}</InFront>;
}
