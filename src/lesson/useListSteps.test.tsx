import { expect, it } from '@jest/globals';
import { act } from 'react';
import { createRoot } from 'test-renderer';

import type { Opponent } from '@/opponent/opponent';

import { guideAlone } from './guides';
import { SAMPLE } from './lesson.fixture';
import { useStepSources } from './useListSteps';

it('never gives the last band’s sources while the new one’s are worked out', async () => {
  const seen: (readonly [band: number, sources: number | undefined])[] = [];
  const guides = guideAlone(SAMPLE, []);
  function Screen({ band }: { readonly band: number }) {
    const opponent = OPPONENTS[band];
    const sources = useStepSources({
      shipped: SAMPLE,
      guides,
      ply: 0,
      person: undefined,
      opponent,
      savedIn,
    });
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
const savedIn = () => NO_SAVED;
