import { afterEach, expect, it } from '@jest/globals';
import { DataProvider, useSuspense } from '@data-client/react';
import { Endpoint } from '@data-client/rest';
import { act, Suspense } from 'react';
import { createRoot, type Root } from 'test-renderer';

import { InFront } from './inFront';

let root: Root | undefined;
afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
});

it('lets a screen behind another load what it suspends on, asking once', async () => {
  let asked = 0;
  const getAnswer = new Endpoint(async () => {
    asked += 1;
    return { answer: 42 };
  });
  const shown: number[] = [];
  function Answer() {
    shown.push(useSuspense(getAnswer).answer);
    return null;
  }
  await act(async () => {
    root = createRoot();
    root.render(
      <DataProvider>
        <InFront value={false}>
          <Suspense fallback={null}>
            <Answer />
          </Suspense>
        </InFront>
      </DataProvider>,
    );
  });
  expect(shown.at(-1)).toBe(42);
  expect(asked).toBe(1);
});
