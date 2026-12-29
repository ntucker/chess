import { expect, it, jest } from '@jest/globals';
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
  const onStarted = jest.fn(async () => {});
  const onError = jest.fn(async (_message: string) => {});
  const root = createRoot(document.createElement('div'));
  await act(async () =>
    root.render(
      <NetworkView
        ref={null}
        script=""
        onStarted={onStarted}
        onAnswer={async () => {}}
        onError={onError}
      />,
    ),
  );
  expect(onError).toHaveBeenCalledTimes(1);
  expect(onStarted).not.toHaveBeenCalled();
  await act(async () => root.unmount());
});
