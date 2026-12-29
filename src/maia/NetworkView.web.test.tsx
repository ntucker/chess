/// <reference types="node" />
import { expect, it, jest } from '@jest/globals';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act } from 'react';
import { createRoot } from 'react-dom/client';

import NetworkView from './NetworkView';

// Expo's DOM bridge, which a DOM component outside its web view doesn't have.
jest.mock('expo/dom', () => ({
  useDOMImperativeHandle: jest.requireActual<typeof import('react')>('react').useImperativeHandle,
}));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

it('tells the app when no worker starts', async () => {
  // As here: jsdom has none.
  const wasm = readFileSync(join(__dirname, '../../assets/maia/network.wasm')).toString('base64');
  const root = createRoot(document.createElement('div'));
  const error = await new Promise<string>((resolve) =>
    act(() =>
      root.render(
        <NetworkView
          ref={null}
          script=""
          wasm={wasm}
          onStarted={async () => resolve('started')}
          onRead={async () => {}}
          onUnread={async () => {}}
          onError={async (message) => resolve(message)}
        />,
      ),
    ),
  );
  expect(error).toMatch(/URL|Worker/);
  await act(async () => root.unmount());
});
