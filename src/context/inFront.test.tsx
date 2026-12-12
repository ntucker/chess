import { afterEach, expect, it } from '@jest/globals';
import {
  type Controller,
  DataProvider,
  type State,
  useController,
  useSuspense,
} from '@data-client/react';
import { Endpoint } from '@data-client/rest';
import { act, Suspense } from 'react';
import { createRoot, type Root } from 'test-renderer';

import { InFront, useHeldState } from './inFront';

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

it('holds the store behind another screen, nested screens too, and lets it go once in front', async () => {
  const getCount = new Endpoint(async () => ({ count: 0 }), { key: () => 'count' });
  let ctrl: Controller | undefined;
  const held: (State<unknown> | undefined)[] = [];
  function Reader() {
    ctrl = useController();
    held.push(useHeldState());
    return null;
  }
  const render = (outer: boolean, inner = true) =>
    act(async () => {
      root ??= createRoot();
      root.render(
        <DataProvider>
          <InFront value={outer}>
            <InFront value={inner}>
              <Reader />
            </InFront>
          </InFront>
        </DataProvider>,
      );
    });
  const count = () =>
    (held.at(-1)!.endpoints as Record<string, { count: number } | undefined>).count?.count;
  await render(true);
  await act(async () => {
    void ctrl!.setResponse(getCount, { count: 1 });
  });
  expect(count()).toBe(1);
  await render(false);
  await act(async () => {
    void ctrl!.setResponse(getCount, { count: 2 });
  });
  expect(count()).toBe(1);
  await render(true);
  expect(count()).toBe(2);
});
