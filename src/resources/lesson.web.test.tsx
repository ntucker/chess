import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act } from 'react';
import { createRoot } from 'react-dom/client';

import type { GameGuides } from '@/lesson/guides';
import type { Lesson, Uci } from '@/lesson/lesson';
import { uciLine } from '@/lesson/lesson.fixture';
import { guideLesson, guidesThrough, MEETING_LESSONS } from '@/lesson/openings.fixture';
import { lessonIndex } from '@/lesson/openings';
import type { SavedSetup } from '@/opportunity/saved';

import { type LessonId, useGuidesBeside, useSavedGuides } from './lesson';
import { useGuidesPlayed } from './savedSetups';

// Whether lessons download, as on the web, or are on the device, as on Android.
let mockDownload = true;
jest.mock('./lessonData', () => ({
  get LESSONS_DOWNLOAD() {
    return mockDownload;
  },
}));
/** The lessons each request asked for, over the last hook rendered (`loaded`). */
let mockAsked: (readonly LessonId[])[] = [];
let mockLoaded = false;
jest.mock('@data-client/react', () => ({
  useDLE: (_endpoint: unknown, ids: readonly LessonId[] | null) => {
    if (ids) mockAsked.push(ids);
    return {};
  },
  useCache: (_endpoint: unknown, ids: readonly LessonId[] | null) =>
    ids && mockLoaded ? ids.map((id) => mockLessons()[id]) : undefined,
}));
const mockLessons = () => LESSONS as Partial<Record<LessonId, (typeof LESSONS)['italian']>>;
beforeEach(() => {
  mockDownload = true;
  mockLoaded = false;
});

/** Both have 1.e4 e5 2.Nf3 Nc6 3.Bc4 Nf6: the Boden-Kieseritzky by 2...Nf6 3.Bc4 Nc6. */
const SANS = ['e4', 'e5', 'Nf3', 'Nf6', 'Bc4', 'Nc6'];
const LINE = uciLine(...SANS);
const LESSONS = {
  italian: MEETING_LESSONS.italian,
  'boden-kieseritzky': guideLesson('boden-kieseritzky', 'white', [
    ...['e4', 'e5', 'Nf3', 'Nf6', 'Bc4', 'Nc6', 'd3', 'd6'],
  ]),
};
const INDEX = lessonIndex(Object.values(LESSONS));

/** What `useGuides` makes of the guides of `line`, with the Boden-Kieseritzky's lesson loaded for the game, or `lesson`. */
function loaded<T>(
  line: readonly Uci[],
  useGuides: (guides: GameGuides) => T,
  lesson: Lesson = LESSONS['boden-kieseritzky'],
): T {
  const guides = guidesThrough(INDEX, 'white', line, [lesson]);
  let given!: T;
  mockAsked = [];
  function Beside() {
    given = useGuides(guides);
    return null;
  }
  const root = createRoot(document.createElement('div'));
  act(() => root.render(<Beside />));
  act(() => root.unmount());
  return given;
}

describe('useGuidesBeside', () => {
  const beside = (line: readonly Uci[]) =>
    loaded(line, (guides) => useGuidesBeside(guides, guides.path.steps[line.length].guides));

  it('loads the other guides at the position behind the screen, where one is no longer picked', () => {
    expect(Object.keys(beside(LINE).guides.lessons)).toEqual(['boden-kieseritzky']);
    expect(mockAsked).toEqual([['italian']]);
    mockLoaded = true;
    expect(beside(LINE).guides.lessons).toEqual(LESSONS);
    beside(LINE.slice(0, 2));
    expect(mockAsked).toEqual([]);
    beside(LINE.slice(0, 5));
    expect(mockAsked).toEqual([]);
  });

  it('asks for none on a device that holds them, says which are missing, and has those something else loaded', () => {
    mockDownload = false;
    const { guides, missing } = beside(LINE);
    expect([Object.keys(guides.lessons), missing]).toEqual([['boden-kieseritzky'], ['italian']]);
    expect(mockAsked).toEqual([]);
    mockLoaded = true;
    expect(beside(LINE)).toMatchObject({ guides: { lessons: LESSONS }, missing: [] });
    expect(mockAsked).toEqual([]);
  });
});

describe('useSavedGuides', () => {
  it('loads those a set-up is saved in, wherever in the game they come, on a device too', () => {
    mockDownload = false;
    const savedIn = (...saved: string[]) =>
      loaded([...LINE, ...uciLine(...SANS, 'd3').slice(-1)], (guides) =>
        useSavedGuides(guides, (id) => saved.includes(id)),
      );
    savedIn();
    expect(mockAsked).toEqual([]);
    savedIn('italian');
    expect(mockAsked).toEqual([['italian']]);
  });
});

describe('useGuidesPlayed', () => {
  it('loads a guide that a set-up saved in it brings to the board, by whichever order of moves', () => {
    const saved: SavedSetup = {
      line: uciLine('e4', 'e5', 'Nf3', 'Nc6', 'd3'),
      source: { from: 'maia', rating: 1500 },
      reach: 0.1,
      trapped: 0.2,
      gain: 0.1,
      lines: [{ uci: 'a7a6', share: 0.2, cost: 0.3, answer: 'a2a3' }],
      measured: true,
    };
    const setups = [saved];
    const savedIn = (id: string) => (id === 'boden-kieseritzky' ? setups : []);
    // A device asks for no guide beside the board's, so only for the save's.
    mockDownload = false;
    for (const line of [saved.line, uciLine('e4', 'e5', 'd3', 'Nc6', 'Nf3')]) {
      const played = () =>
        loaded(line, (guides) => useGuidesPlayed(guides, savedIn, line.length), LESSONS.italian);
      mockLoaded = false;
      played();
      expect(mockAsked).toEqual([['boden-kieseritzky']]);
      mockLoaded = true;
      const { both } = played();
      expect(both.played.path.steps[line.length].guides).toContain('boden-kieseritzky');
      expect(Object.keys(both.played.lessons)).toContain('boden-kieseritzky');
    }
  });
});
