import { expect, it } from '@jest/globals';
import { act } from 'react';
import { createRoot } from 'test-renderer';

import type { Opponent } from '@/opponent/opponent';

import { guideAlone } from './guides';
import { SAMPLE } from './lesson.fixture';
import { useCountedLessons, useStepSources } from './useListSteps';

it('never gives the last band’s sources while the new one’s are worked out', async () => {
  const seen: (readonly [band: number, sources: number | undefined])[] = [];
  const alone = guideAlone(SAMPLE, []);
  const guides = { shipped: alone, played: alone };
  function Screen({ band }: { readonly band: number }) {
    const opponent = OPPONENTS[band];
    const lessons = useCountedLessons({
      guides,
      ply: 0,
      home: SAMPLE,
      person: undefined,
      opponent,
    });
    const sources = useStepSources(lessons, NO_SAVED);
    seen.push([band, sources?.[0].band]);
    return null;
  }
  const root = createRoot();
  await act(async () => root.render(<Screen band={2} />));
  await act(async () => root.render(<Screen band={0} />));
  expect(seen).toEqual([
    [2, undefined],
    [2, 2],
    [0, undefined],
    [0, 0],
  ]);
});

/** An opponent of each band's rating. */
const OPPONENTS: Readonly<Record<number, Opponent>> = { 0: 1100, 2: 1500 };
const NO_SAVED: [] = [];
