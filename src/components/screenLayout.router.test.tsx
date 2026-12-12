import { afterEach, beforeAll, describe, expect, it } from '@jest/globals';
import { router, Slot } from 'expo-router';
import { act, type ReactElement, useLayoutEffect } from 'react';
import { createRoot, type Root } from 'test-renderer';

import { useInFront } from '@/components/inFront';
import { RootStack } from '@/components/testing';

// The real router, so the root stack's routes are what the page gets in the app.
import 'expo-router/build/testing-library/mocks';
import { ExpoRoot } from 'expo-router/build/ExpoRoot';
import { getMockContext } from 'expo-router/build/testing-library/mock-config';

/** Whether each page is in front, as of its last render. */
const inFront: Record<string, boolean> = {};

/** A page that notes whether it is in front under `name`. */
const page = (name: string, children: ReactElement | null = null) =>
  function Page() {
    const front = useInFront();
    useLayoutEffect(() => {
      inFront[name] = front;
    });
    return children;
  };

let root: Root | undefined;
async function open(url: string) {
  const context = getMockContext({
    _layout: RootStack,
    // The lesson page is drawn by its layout, around routes that draw nothing.
    '(openings)/_layout': page('lesson', <Slot />),
    '(openings)/index': () => null,
    '(openings)/lesson/[id]': () => null,
    review: page('review'),
  });
  root = createRoot();
  await act(async () => root!.render(<ExpoRoot context={context} location={url} />));
}

beforeAll(() => {
  process.env.EXPO_ROUTER_IMPORT_MODE = 'sync';
});
afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
});

describe('screenLayout', () => {
  it('tells a page left underneath another that it is behind, and in front again once back', async () => {
    await open('/lesson/caro-kann');
    expect(inFront).toEqual({ lesson: true });
    await act(async () => router.push('/review'));
    expect(inFront).toEqual({ lesson: false, review: true });
    await act(async () => router.back());
    expect(inFront.lesson).toBe(true);
  });
});
