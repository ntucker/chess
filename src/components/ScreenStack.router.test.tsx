import { afterEach, describe, expect, it } from '@jest/globals';
import { router, Slot } from 'expo-router';
import { act, type ReactElement, useLayoutEffect } from 'react';

import { useInFront } from '@/context/inFront';
import { closeRouter, openRouter } from '@/components/testing';

// The real router, so the root stack's routes are what the page gets in the app.
import 'expo-router/build/testing-library/mocks';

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

const open = (url: string) =>
  openRouter(
    {
      // The lesson page is drawn by its layout, around routes that draw nothing.
      '(openings)/_layout': page('lesson', <Slot />),
      '(openings)/index': () => null,
      '(openings)/lesson/[id]': () => null,
      review: page('review'),
    },
    url,
    { transitions: false },
  );

afterEach(closeRouter);

describe('ScreenStack', () => {
  it('tells a page left underneath another that it is behind, and in front again once back', async () => {
    await open('/lesson/caro-kann');
    expect(inFront).toEqual({ lesson: true });
    await act(async () => router.push('/review'));
    expect(inFront).toEqual({ lesson: false, review: true });
    await act(async () => router.back());
    expect(inFront.lesson).toBe(true);
  });
});
