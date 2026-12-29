import { expect, it } from '@jest/globals';
import { act } from 'react';
import { createRoot } from 'test-renderer';

import { SAMPLE } from './lesson.fixture';
import { useStepSources } from './useListSteps';

it('never gives the last band’s sources while the new one’s are worked out', async () => {
  const seen: (readonly [band: number, sources: number | undefined])[] = [];
  function Screen({ band }: { readonly band: number }) {
    seen.push([band, useStepSources(SAMPLE, band, NO_SAVED)?.band]);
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

const NO_SAVED: [] = [];
