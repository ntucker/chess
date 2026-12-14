// Stand-ins for what `useLesson` reads besides the lesson and the game, for
// tests of it and of the screen built on it (useLesson.test.tsx,
// useLessonScreen.web.test.tsx). Labels, Stockfish's moves and progress read
// through Data Client, the opponent runs an engine, and focus and Stockfish's
// demand come from the app's providers, and live shares need a lichess account. Each test passes these to `jest.mock`
// through `jest.requireActual`, so it stands in for the same modules the same
// way. Metro bundles only what the app imports, so this never ships.
import { createContext } from 'react';

import type { Settings } from '@/settings/settings';

export const moveQualities = {
  useMoveQualities: () => ({ qualities: [], refutations: [] }),
};

export const analysis = {
  analysisError: () => undefined,
  storedAnalyses: (_ctrl: unknown, _engine: unknown, lines: readonly unknown[]) =>
    lines.map(() => undefined),
  useAnalysis: () => undefined,
  useFinalAnalyses: (_engine: unknown, lines: readonly unknown[]) => lines.map(() => undefined),
  useSearch: () => {},
};

/** An engine that thinks for ever: with auto play on, the opponent is always replying. */
export const opponent = {
  gameOpponent: () => ({ id: 'stand-in', reply: () => new Promise<never>(() => {}) }),
  useWarmOpponent: () => {},
};

export const demand = { useNeedsStockfish: () => {} };

/** No lichess account: no shares asked for live (it would load Maia's networks). */
export const lichessShares = { useLichessShares: () => undefined };

/**
 * Data Client, whose controller `controller` returns; nothing loads.
 * `dataClient` and `settingsProvider` take functions, read only when the app
 * calls them, since `jest.mock` runs its factory before the test file's
 * consts are set.
 */
export const dataClient = (controller: () => object) => ({
  StateContext: createContext({}),
  useController: controller,
  useSuspense: () => ({}),
  // Nothing loaded: no lichess account, so the finder reads Maia.
  useDLE: () => ({ data: undefined, loading: false, error: undefined }),
});

export const settingsProvider = (settings: () => Settings) => ({ useSettings: settings });
