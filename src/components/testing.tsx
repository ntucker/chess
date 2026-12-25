// Helpers for tests on the real router. Metro bundles only what the app
// imports, so this never ships. A test using them imports
// 'expo-router/build/testing-library/mocks' itself.
import { useGlobalSearchParams, usePathname } from 'expo-router';
import { ExpoRoot } from 'expo-router/build/ExpoRoot';
import type { MemoryContext } from 'expo-router/build/testing-library/context-stubs';
import { getMockContext } from 'expo-router/build/testing-library/mock-config';
import { act, useLayoutEffect } from 'react';
import { createRoot, type Root } from 'test-renderer';

import { runNavigationInTransitions } from '@/components/navigation';
import { ScreenStack } from '@/components/ScreenStack';
import type { GameStore } from '@/game/useGame';

/** What the root stack shows, as of its last render: its path and search params. */
export const shown: { path?: string; params: Partial<Record<string, string | string[]>> } = {
  params: {},
};

/** The app's root stack, noting what it shows in `shown`. */
export function RootStack() {
  const path = usePathname();
  const params = useGlobalSearchParams();
  useLayoutEffect(() => {
    shown.path = path;
    shown.params = params;
  });
  return <ScreenStack />;
}

let root: Root | undefined;

/**
 * Renders the router at `url` on `routes`, under `RootStack`. As the app's
 * entry does, it first runs navigation in transitions, unless
 * `transitions: false` leaves Expo Router's default.
 */
export async function openRouter(
  routes: MemoryContext,
  url: string,
  { transitions = true }: { readonly transitions?: boolean } = {},
) {
  // Load the routes at once, as the test's context holds them, not lazily.
  process.env.EXPO_ROUTER_IMPORT_MODE = 'sync';
  const context = getMockContext({ _layout: RootStack, ...routes });
  if (transitions) runNavigationInTransitions();
  const opened = createRoot();
  root = opened;
  await act(async () => opened.render(<ExpoRoot context={context} location={url} />));
}

/** What the router renders now. */
export const rendered = () => root!.container;

/** Unmounts what `openRouter` rendered: call it after each test. */
export function closeRouter() {
  act(() => root?.unmount());
  root = undefined;
}

/** Runs `step`, then lets the router and React settle. */
export const run = (step: () => void) => act(async () => step());

/** The moves of the game in `store()`, and a way to play more there. */
export function gameSteps(store: () => GameStore) {
  return {
    moves: () => store()[0].moves,
    play: (...ucis: string[]) =>
      run(() => {
        for (const uci of ucis) store()[1]({ type: 'move', uci });
      }),
  };
}
