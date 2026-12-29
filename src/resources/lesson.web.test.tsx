import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act } from 'react';
import { createRoot } from 'react-dom/client';

import type { GameGuides } from '@/lesson/guides';
import type { Uci } from '@/lesson/lesson';
import { uciLine } from '@/lesson/lesson.fixture';
import { guideLesson, guidesThrough, MEETING_LESSONS } from '@/lesson/openings.fixture';
import { lessonIndex } from '@/lesson/openings';

import { type LessonId, useGuidesBeside } from './lesson';

// Whether lessons download, as on the web, or are on the device, as on Android.
let mockDownload = true;
jest.mock('./lessonData', () => ({
  get LESSONS_DOWNLOAD() {
    return mockDownload;
  },
}));
/** The lessons asked for beside the game's, none where nothing is. */
let mockAsked: readonly LessonId[] | null = null;
let mockLoaded = false;
jest.mock('@data-client/react', () => ({
  useDLE: (_endpoint: unknown, ids: readonly LessonId[] | null) => {
    mockAsked = ids;
    return { data: ids && mockLoaded ? ids.map((id) => mockLessons()[id]) : undefined };
  },
}));
const mockLessons = () => LESSONS as Partial<Record<LessonId, (typeof LESSONS)['italian']>>;
beforeEach(() => {
  mockDownload = true;
  mockLoaded = false;
});

/** Both have 1.e4 e5 2.Nf3 Nc6 3.Bc4 Nf6: the Boden-Kieseritzky by 2...Nf6 3.Bc4 Nc6. */
const LINE = uciLine('e4', 'e5', 'Nf3', 'Nf6', 'Bc4', 'Nc6');
const LESSONS = {
  italian: MEETING_LESSONS.italian,
  'boden-kieseritzky': guideLesson('boden-kieseritzky', 'white', [
    ...['e4', 'e5', 'Nf3', 'Nf6', 'Bc4', 'Nc6', 'd3', 'd6'],
  ]),
};
const INDEX = lessonIndex(Object.values(LESSONS));

/** What the hook gives after `line`, with the Boden-Kieseritzky's lesson loaded for the game and a set-up saved in each of `saved`. */
function beside(line: readonly Uci[], saved: readonly string[] = []): GameGuides {
  const guides = guidesThrough(INDEX, 'white', line, [LESSONS['boden-kieseritzky']]);
  let given = guides;
  function Beside() {
    given = useGuidesBeside(guides, line.length, (id) => saved.includes(id));
    return null;
  }
  const root = createRoot(document.createElement('div'));
  act(() => root.render(<Beside />));
  act(() => root.unmount());
  return given;
}

describe('useGuidesBeside', () => {
  it('loads the other guides at the position behind the screen, where one is no longer picked', () => {
    expect(Object.keys(beside(LINE).lessons)).toEqual(['boden-kieseritzky']);
    expect(mockAsked).toEqual(['italian']);
    mockLoaded = true;
    expect(beside(LINE).lessons).toEqual(LESSONS);
    beside(LINE.slice(0, 2));
    expect(mockAsked).toBeNull();
    beside(LINE.slice(0, 5));
    expect(mockAsked).toBeNull();
  });

  it('loads on a device that holds them only those a set-up is saved in', () => {
    mockDownload = false;
    beside(LINE);
    expect(mockAsked).toBeNull();
    beside(LINE, ['italian']);
    expect(mockAsked).toEqual(['italian']);
  });
});
