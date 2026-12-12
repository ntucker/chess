import { createContext, use, useState } from 'react';

/**
 * Whether the screen around a component is the one in front. The root Stack
 * keeps a screen left underneath the next mounted and hidden, so anything
 * that reaches past its screen (a window or Back listener, an engine, a
 * search, a dialog) waits for this: the hooks that start such work read it
 * themselves (`useScreenKeys`, `useSearch`, `useNeedsStockfish`, ...), so
 * their callers never ask. The root layout sets it for every screen (a
 * navigator nested in a screen needs `screenLayout` too); it is true outside
 * one, as in tests.
 */
export const InFront = createContext(true);

export const useInFront = () => use(InFront);

/**
 * `value` while its screen is in front; behind another, `value` as it was
 * when the screen went behind, so what a screen works out from a store that
 * other screens keep changing stays as the learner left it.
 */
export function useKeptBehind<T>(value: T): T {
  const inFront = useInFront();
  const [kept, setKept] = useState<{ readonly value: T }>();
  if (!inFront && !kept) setKept({ value });
  if (inFront && kept) setKept(undefined);
  return !inFront && kept ? kept.value : value;
}
