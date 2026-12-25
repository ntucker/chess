// Renders Silk, which ships ES modules: the web project's transformIgnorePatterns
// (package.json) lets @reactive through Babel for it.
import { expect, it, jest } from '@jest/globals';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { ErrorBoundary } from '@/app/_layout';
import { reload } from '@/files/reload';

jest.mock('@/files/reload', () => ({ reload: jest.fn(), reloadHome: jest.fn() }));
// It renders here with no router: the page's title and the logo's way home are the router's.
jest.mock('expo-router/head', () => () => null);
jest.mock('@/components/navigation', () => ({
  ...jest.requireActual<object>('@/components/navigation'),
  useGoHome: () => () => {},
}));
// Signing in needs a secure origin.
jest.mock('@/lichess/useLichessSignIn', () => ({ useLichessSignIn: () => ({ state: 'idle' }) }));
// What the app's layout mounts beside its failure page loads engine files, which jest can't.
jest.mock('@/maia/models', () => ({}));
jest.mock('@/patricia/PatriciaHost', () => ({}));
jest.mock('@/stockfish/FullStockfishHost', () => ({}));
jest.mock('@/stockfish/StockfishHost', () => ({}));
jest.mock('@/theme/fontFiles', () => ({}));
// Their font and the logo need Expo's asset registry, which the web preset doesn't resolve.
jest.mock('@/components/Icon', () => ({ Icon: () => null }));
jest.mock('@/assets/images/logo-mark.png', () => 'logo-mark.png');

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const METRICS = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};

// A thrown string: an Error first asks the site whether it has a newer build.
const THROWN = 'The review broke.' as unknown as Error;

it("shows a failure under the app's whole header, with a reload", async () => {
  const host = document.createElement('div');
  const root = createRoot(host);
  await act(async () =>
    root.render(
      // The router's, around the boundary as around the app.
      <SafeAreaProvider initialMetrics={METRICS}>
        <ErrorBoundary error={THROWN} retry={async () => {}} />
      </SafeAreaProvider>,
    ),
  );
  expect(host.textContent).toContain('The review broke.');
  // It reads the store for the account, so it shows only where the store is.
  expect(host.querySelector('[aria-label*="lichess" i]')).not.toBeNull();
  const button = [...host.querySelectorAll('[role="button"], button')].find(
    ({ textContent }) => textContent === 'Reload',
  ) as HTMLElement;
  act(() => button.click());
  expect(reload).toHaveBeenCalledTimes(1);
  act(() => root.unmount());
});
