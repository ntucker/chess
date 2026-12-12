import { createContext, use } from 'react';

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
