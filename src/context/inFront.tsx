import { StateContext } from '@data-client/react';
import { createContext, type ReactNode, use, useState } from 'react';

const InFrontContext = createContext(true);

/**
 * Whether the screen around a component is the one in front. The root Stack
 * keeps a screen left underneath the next mounted and hidden, so anything
 * that reaches past its screen (a window or Back listener, an engine, a
 * search, a dialog) waits for this: the hooks that start such work read it
 * themselves (`useScreenKeys`, `useSearch`, `useNeedsStockfish`, ...), so
 * their callers never ask. True outside a screen, as in tests.
 */
export const useInFront = () => use(InFrontContext);

/**
 * Tells a screen whether it is in front (`useInFront`). Behind another, it
 * also holds the store as it was when the screen went behind, so the screen
 * shows what the learner left and works nothing out from what other screens
 * change. `ScreenStack` gives one to every screen; a navigator nested in a
 * screen needs its `screenLayout` too.
 */
export function InFront({
  value,
  children,
}: {
  readonly value: boolean;
  readonly children: ReactNode;
}) {
  const state = use(StateContext);
  const [kept, setKept] = useState<typeof state>();
  if (!value && !kept) setKept(state);
  if (value && kept) setKept(undefined);
  return (
    <InFrontContext value={value}>
      <StateContext value={(!value && kept) || state}>{children}</StateContext>
    </InFrontContext>
  );
}
