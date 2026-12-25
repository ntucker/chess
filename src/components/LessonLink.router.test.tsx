import { afterEach, expect, it, jest } from '@jest/globals';
import { router, Slot } from 'expo-router';

import { LessonLink } from '@/components/LessonLink';
import { OPENINGS_ROUTE } from '@/components/navigation';
import { closeRouter, openRouter, rendered, run, shown } from '@/components/testing';

// The real router, so a press on the link navigates as in the app.
import 'expo-router/build/testing-library/mocks';

jest.mock('@/theme/touch.css', () => ({}));
jest.mock('@reactive/silk-native', () => ({ Text: 'Text' }));

afterEach(closeRouter);

/** A tap on the page's link, as React Native sends it. */
const tap = () =>
  run(() => {
    const [link] = rendered().queryAll(({ props }) => props.role === 'link');
    const event = {
      defaultPrevented: false,
      preventDefault: () => (event.defaultPrevented = true),
    };
    link.props.onPress(event);
  });

it('goes past the review and the import page to the lesson as the learner left it', async () => {
  await openRouter(
    {
      [`${OPENINGS_ROUTE}/_layout`]: () => <Slot />,
      [`${OPENINGS_ROUTE}/index`]: () => null,
      [`${OPENINGS_ROUTE}/lesson/[id]`]: () => null,
      import: () => null,
      review: () => null,
      play: LessonLink,
    },
    '/lesson/caro-kann?moves=e2e4',
  );
  await run(() => router.push('/import'));
  await run(() => router.push('/review?moves=d2d4&side=black'));
  await run(() => router.push('/play?moves=d2d4&side=black'));
  await tap();
  expect([shown.path, shown.params.moves]).toEqual(['/lesson/caro-kann', 'e2e4']);
});
