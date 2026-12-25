import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { type ErrorBoundaryProps, router, Slot, useIsFocused } from 'expo-router';
import { useLayoutEffect } from 'react';
import { Text } from 'react-native';

import { OPENINGS_ROUTE, useGoHome } from '@/components/navigation';
import { closeRouter, openRouter, rendered, RootStack, run, shown } from '@/components/testing';

// The real router, so the root stack's routes are what the page gets in the app.
import 'expo-router/build/testing-library/mocks';

/** The logo's press home on the page in front, as of its last render. */
let goHome: (() => void) | undefined;

/** A page with no board, whose header's logo leads home. */
function NoBoard() {
  const press = useGoHome();
  const focused = useIsFocused();
  useLayoutEffect(() => {
    if (focused) goHome = press;
  });
  return null;
}

/** The root's error boundary, whose page's logo leads home too. */
function Failure({ error }: ErrorBoundaryProps) {
  const press = useGoHome();
  useLayoutEffect(() => {
    goHome = press;
  });
  return <Text>{error.message}</Text>;
}

/** The words on screen. */
const texts = () =>
  rendered()
    .queryAll(({ type }) => type === 'Text')
    .flatMap(({ children }) => children);

const open = (url: string) =>
  openRouter(
    {
      [`${OPENINGS_ROUTE}/_layout`]: () => <Slot />,
      [`${OPENINGS_ROUTE}/index`]: () => null,
      [`${OPENINGS_ROUTE}/lesson/[id]`]: () => null,
      import: NoBoard,
      review: NoBoard,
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

  it('opens the start in its place with no openings page underneath', async () => {
    await open('/import');
    await run(() => router.push('/review?moves=e2e4&side=black'));
    await run(goHome!);
    expect(shown.path).toBe('/');
    await run(() => router.back());
    expect(shown.path).toBe('/import');
  });

  it('takes the app out of a failure that its root shows in its place', async () => {
    // React reports the error the boundary catches.
    const reported = jest.spyOn(console, 'error').mockImplementation(() => {});
    await openRouter(
      {
        _layout: { default: RootStack, ErrorBoundary: Failure },
        [`${OPENINGS_ROUTE}/_layout`]: () => <Slot />,
        [`${OPENINGS_ROUTE}/index`]: () => <Text>Openings</Text>,
        review: () => {
          throw new Error('The review broke.');
        },
      },
      '/',
    );
    await run(() => router.push('/review'));
    expect(texts()).toEqual(['The review broke.']);
    await run(goHome!);
    expect(texts()).toEqual(['Openings']);
    expect(shown.path).toBe('/');
    reported.mockRestore();
  });
});
