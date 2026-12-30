import { expect, it } from '@jest/globals';
import { act } from 'react';
import { createRoot } from 'test-renderer';

import type { Opponent } from '@/opponent/opponent';
import type { SavedSetup } from '@/opportunity/saved';

import { guideAlone } from './guides';
import { SAMPLE, uci, uciLine } from './lesson.fixture';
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

it.each(['saved', 'found'])(
  "has a set-up %s in one lesson and saved in another in each, by that lesson's own line",
  async (from) => {
    const lines = [uciLine('d4', 'Nf6', 'a3', 'h6', 'b3'), uciLine('d4', 'Nf6', 'b3', 'h6', 'a3')];
    const lessons = ['one', 'two'].map((id) => {
      const lesson = { ...SAMPLE, id };
      return { shipped: lesson, lesson, band: 0 };
    });
    const saved = lessons.map(({ lesson }, n) => {
      const reply = { uci: uci('d4', 'Nf6', 'a3', 'h6', 'b3', 'g5'), share: 0.2, cost: 0.3 };
      const setup: SavedSetup = {
        line: lines[n],
        source: { from: 'maia', rating: 1500 },
        reach: 0.1,
        trapped: 0.2,
        gain: 0.1,
        lines: [reply],
        measured: false,
      };
      return { lesson, setups: [setup] };
    });
    let sources: ReturnType<typeof useStepSources>;
    function Screen() {
      // Where it is saved, the find's own way there isn't.
      const found = { ...saved[0], setups: from === 'found' ? saved[0].setups : saved[1].setups };
      sources = useStepSources(lessons, from === 'found' ? saved.slice(1) : saved, found);
      return null;
    }
    await act(async () => createRoot().render(<Screen />));
    expect(sources!.map(({ guides }) => guides.map(({ line }) => line))).toEqual(
      lines.map((line) => [line]),
    );
  },
);

/** An opponent of each band's rating. */
const OPPONENTS: Readonly<Record<number, Opponent>> = { 0: 1100, 2: 1500 };
const NO_SAVED: [] = [];
