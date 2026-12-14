import { afterEach, describe, expect, it } from '@jest/globals';
import { router, Slot, useIsFocused } from 'expo-router';
import { useLayoutEffect } from 'react';

import { goBack, useBack } from '@/components/navigation';
import type { Destination } from '@/components/PlaceLink';
import { closeRouter, openRouter, run, shown } from '@/components/testing';
import { uciLine } from '@/lesson/lesson.fixture';
import { playOnHref, reviewHref } from '@/review/address';

import { useBackToReview } from './useBackToReview';

// The real router, so the root stack's routes are what the page gets in the app.
import 'expo-router/build/testing-library/mocks';

/** Each game page's back button, as of its last render in front. */
let play: Destination | undefined;
let lesson: Destination | undefined;
/** The lesson page's back button's press, as `BackButton` presses it. */
let pressBack: (() => void) | undefined;

/** The free-game page, reading its back button as `play.tsx` does. */
function Play() {
  const back = useBackToReview();
  const focused = useIsFocused();
  useLayoutEffect(() => {
    if (focused) play = back;
  });
  return null;
}

/** The openings layout, which reads the lesson page's back button around its routes. */
function Openings() {
  const back = useBackToReview();
  const press = useBack('/');
  const focused = useIsFocused();
  useLayoutEffect(() => {
    if (focused) [lesson, pressBack] = [back, press];
  });
  return <Slot />;
}

const open = (url: string) =>
  openRouter(
    {
      '(openings)/_layout': Openings,
      '(openings)/index': () => null,
      '(openings)/lesson/[id]': () => null,
      play: Play,
      openings: () => null,
      review: () => null,
    },
    url,
  );

afterEach(() => {
  closeRouter();
  play = lesson = pressBack = undefined;
});

const GAME = uciLine('e4', 'c6', 'd4', 'd5');
const REVIEW = reviewHref(GAME, 'black', 'caro-kann');

describe('useBackToReview', () => {
  it('shows none on a game page opened on its own', async () => {
    await open('/play');
    expect(play).toBeUndefined();
    await run(() => router.push('/lesson/caro-kann'));
    expect(lesson).toBeUndefined();
  });

  it('leads back to the review under a game page played on from it', async () => {
    await open('/play');
    await run(() => router.push(REVIEW));
    await run(() => router.push(playOnHref(GAME, 'black')));
    expect(play).toEqual({
      href: { pathname: '/review', params: REVIEW.params },
      label: 'Back to the review',
    });
  });

  it("leads back from a lesson's page, held by the openings layout", async () => {
    await open('/');
    await run(() => router.push(REVIEW));
    await run(() => router.push(playOnHref(GAME, 'black', 'caro-kann')));
    expect(lesson?.label).toBe('Back to the review');
    // Back on the start page the review opened from, nothing is under it.
    await run(() => router.back());
    await run(() => router.back());
    expect(lesson).toBeUndefined();
  });

  it('goes straight back to the review after picking another line on the lesson page', async () => {
    await open('/');
    await run(() => router.push(REVIEW));
    await run(() => router.push(playOnHref(GAME, 'black', 'caro-kann')));
    // A line picked from the opening list, as OpeningList picks it.
    await run(() => router.push('/openings'));
    await run(() => goBack(router, '/', '/lesson/caro-kann?variation=exchange-variation'));
    expect(shown.params.variation).toBe('exchange-variation');
    await run(pressBack!);
    expect([shown.path, shown.params]).toEqual(['/review', REVIEW.params]);
  });
});
