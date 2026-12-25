import { afterEach, describe, expect, it } from '@jest/globals';
import { router, Slot, useIsFocused } from 'expo-router';
import { useLayoutEffect } from 'react';

import { OPENINGS_ROUTE, useGoHome } from '@/components/navigation';
import { closeRouter, openRouter, run, shown } from '@/components/testing';

// The real router, so the root stack's routes are what the page gets in the app.
import 'expo-router/build/testing-library/mocks';

/** The press home on the page in front, as of its last render. */
let goHome: (() => void) | undefined;

/** A page whose way home is `useGoHome`: the logo's with no board, or free play's link. */
function WayHome() {
  const press = useGoHome();
  const focused = useIsFocused();
  useLayoutEffect(() => {
    if (focused) goHome = press;
  });
  return null;
}

const open = (url: string) =>
  openRouter(
    {
      [`${OPENINGS_ROUTE}/_layout`]: () => <Slot />,
      [`${OPENINGS_ROUTE}/index`]: () => null,
      [`${OPENINGS_ROUTE}/lesson/[id]`]: () => null,
      import: WayHome,
      play: WayHome,
      review: WayHome,
    },
    url,
  );

afterEach(() => {
  closeRouter();
  goHome = undefined;
});

describe('useGoHome', () => {
  it('pops back to the openings page as the learner left it', async () => {
    await open('/');
    await run(() => router.push('/lesson/caro-kann?moves=e2e4'));
    await run(() => router.push('/import'));
    await run(() => router.push('/review?moves=e2e4&side=black'));
    await run(goHome!);
    expect([shown.path, shown.params]).toEqual([
      '/lesson/caro-kann',
      { id: 'caro-kann', moves: 'e2e4' },
    ]);
    // Back from there is the lesson's Back, to the start it was picked from.
    await run(() => router.back());
    expect(shown.path).toBe('/');
  });

  it('pops back to the nearest openings page, the game played on from a review', async () => {
    await open('/lesson/caro-kann');
    await run(() => router.push('/review?moves=e2e4&side=black'));
    await run(() => router.push('/lesson/caro-kann?moves=e2e4+c7c6'));
    await run(() => router.push('/import'));
    await run(goHome!);
    expect([shown.path, shown.params.moves]).toEqual(['/lesson/caro-kann', 'e2e4 c7c6']);
  });

  it('pops past the review to the lesson, from the free game played on from that review', async () => {
    await open('/lesson/caro-kann?moves=e2e4');
    await run(() => router.push('/review?moves=e2e4&side=black'));
    await run(() => router.push('/play?moves=e2e4&side=black'));
    await run(goHome!);
    expect([shown.path, shown.params.moves]).toEqual(['/lesson/caro-kann', 'e2e4']);
  });

  it('opens the start in its place with no openings page underneath', async () => {
    await open('/import');
    await run(() => router.push('/review?moves=e2e4&side=black'));
    await run(goHome!);
    expect(shown.path).toBe('/');
    await run(() => router.back());
    expect(shown.path).toBe('/import');
  });
});
