import { type State, StateContext } from '@data-client/react';
import { createContext, type ReactNode, use, useEffect, useEffectEvent, useState } from 'react';

const InFrontContext = createContext(true);
const HeldState = createContext<State<unknown> | undefined>(undefined);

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
 * Closes what draws over the whole page (a sheet, a popover) as another
 * screen comes on top: its own stays mounted, and it would cover the new one.
 */
export function useCloseBehind(open: boolean, onClose: () => void) {
  const inFront = useInFront();
  const close = useEffectEvent(onClose);
  useEffect(() => {
    if (open && !inFront) close();
  }, [open, inFront]);
}

/**
 * The store, for the app's own work worked out from it during render: behind
 * another screen, the store as it was when the screen went behind, so that
 * work stays as the learner left it. Data Client's own hooks read the live
 * store, since a `useSuspense` that fetches must see its answer arrive.
 * While held, it doesn't read the live store, so changes to it don't render
 * the reader again.
 */
export const useHeldState = () => use(HeldState) ?? use(StateContext);

/**
 * Tells a screen whether it is in front (`useInFront`), and holds the store
 * for `useHeldState` while it is behind; in front, it passes on the hold of
 * a screen it is nested in. `ScreenStack` gives one to every screen; a
 * navigator nested in a screen needs the same screen layout.
 */
export function InFront({
  value,
  children,
}: {
  readonly value: boolean;
  readonly children: ReactNode;
}) {
  const held = use(HeldState);
  const state = useHeldState();
  const [kept, setKept] = useState<typeof state>();
  if (!value && !kept) setKept(state);
  if (value && kept) setKept(undefined);
  return (
    <InFrontContext value={value}>
      <HeldState value={value ? held : kept}>{children}</HeldState>
    </InFrontContext>
  );
}
