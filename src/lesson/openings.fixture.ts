// For tests only: small lessons standing in for the shipped ones, and their
// index. Tests of the openings page read this index, not the shipped one,
// so a new lesson that shares first moves with another changes none of them.
import type { Color } from '@/game/replay';
import type { LessonId } from '@/resources/lesson';

import type { GameGuides } from './guides';
import type { Lesson, LessonMove, Uci, VariationId } from './lesson';
import { keyAfter, SAMPLE, uciLine } from './lesson.fixture';
import { guidePath, type LessonIndex, lessonIndex, openingsLesson } from './openings';
import { lineKeys } from './select';
import type { SharedGuides } from './shared';

/** A lesson of `side` whose guide plays each of `lines` (in SAN) and nothing else, its learner's moves all book. */
export function guideLesson(id: string, side: Color, ...lines: string[][]): Lesson {
  const positions: Record<string, { variation: string; moves: LessonMove[] }> = {};
  for (const sans of lines) {
    const line = uciLine(...sans);
    const keys = lineKeys(line);
    line.forEach((played, n) => {
      const here = (positions[keys[n]] ??= { variation: id, moves: [] });
      const learner = (n % 2 === 0) === (side === 'white');
      if (!here.moves.some((move) => move.uci === played))
        here.moves.push({ uci: played, ...(learner && { book: true }) });
    });
  }
  return {
    ...SAMPLE,
    id,
    side,
    variations: { [id]: { name: id } },
    positions,
  };
}

/**
 * `lesson` with a variation `id` named `name`, branching from the variation
 * of the position after `sans`: it takes that position and every position
 * the guide reaches from it.
 */
export function withVariation(
  lesson: Lesson,
  id: VariationId,
  name: string,
  sans: readonly string[],
): Lesson {
  const positions = { ...lesson.positions };
  const parent = positions[keyAfter(...sans)].variation;
  const lines = [uciLine(...sans)];
  for (let line = lines.pop(); line; line = lines.pop()) {
    const key = lineKeys(line).at(-1)!;
    const here = positions[key];
    if (!here || here.variation === id) continue;
    positions[key] = { ...here, variation: id };
    lines.push(...here.moves.map(({ uci }) => [...line, uci]));
  }
  return { ...lesson, variations: { ...lesson.variations, [id]: { name, parent } }, positions };
}

/**
 * Stand-ins for the shipped lessons of the same ids: the Caro-Kann sample
 * (1.e4), the Slav (1.d4 d5 2.c4) and the anti-London (1.d4 d5 2.Bf4 or
 * 2.Nf3) for Black, sharing 1.d4 d5, and the London (1.d4) for White.
 * The London and the anti-London each have a `main-line` variation.
 */
export const FIXTURE_LESSONS = {
  'caro-kann': { ...SAMPLE, id: 'caro-kann', title: 'Caro-Kann Defence' },
  slav: {
    ...withVariation(
      guideLesson(
        'slav',
        'black',
        ['d4', 'd5', 'c4', 'c6', 'Nf3', 'Nf6', 'Nc3', 'e6', 'e3', 'Nbd7'],
        ['d4', 'd5', 'c4', 'c6', 'Nc3', 'Nf6', 'Nf3', 'dxc4'],
      ),
      'semi-slav',
      'Semi-Slav Defence',
      ['d4', 'd5', 'c4', 'c6', 'Nf3', 'Nf6', 'Nc3', 'e6'],
    ),
    title: 'Slav Defence',
  },
  'anti-london': {
    ...withVariation(
      guideLesson(
        'anti-london',
        'black',
        ['d4', 'd5', 'Bf4', 'c5', 'e3', 'Nc6'],
        ['d4', 'd5', 'Nf3', 'Nf6', 'Bf4', 'c5'],
      ),
      'main-line',
      'Main Line',
      ['d4', 'd5', 'Bf4', 'c5'],
    ),
    title: 'Anti-London',
  },
  london: {
    ...withVariation(
      guideLesson('london', 'white', ['d4', 'd5', 'Bf4', 'Nf6', 'e3'], ['d4', 'Nf6', 'Bf4', 'd5']),
      'main-line',
      'Main Line',
      ['d4', 'd5', 'Bf4'],
    ),
    title: 'London System',
  },
} satisfies Partial<Record<LessonId, Lesson>>;

/**
 * A lesson the Slav's tree holds (`Lesson.branchOf`): the Botvinnik System,
 * picked by 5.Bg5 past the Slav's Semi-Slav Defence. Kept out of
 * `FIXTURE_LESSONS`, so it changes no test of the openings page.
 */
export const BOTVINNIK: Lesson = {
  ...guideLesson('botvinnik', 'black', [
    'd4',
    'd5',
    'c4',
    'c6',
    'Nf3',
    'Nf6',
    'Nc3',
    'e6',
    'Bg5',
    'dxc4',
  ]),
  title: 'Botvinnik System',
  branchOf: 'slav',
  sources: [{ title: 'Botvinnik', author: 'Someone', url: 'https://example.com/botvinnik' }],
};

/**
 * The index of `FIXTURE_LESSONS`, for `LessonIndexContext` in tests. It has
 * only their ids, typed as the shipped index for the hooks that read it.
 */
export const FIXTURE_INDEX = lessonIndex(Object.values(FIXTURE_LESSONS)) as LessonIndex<LessonId>;

/**
 * Two lessons for White whose guides meet: the Boden-Kieseritzky (2...Nf6
 * picks it) has no move after 3.Bc4 Nc6, where the Italian (2...Nc6) goes on
 * with 4.Ng5.
 */
export const MEETING_LESSONS = {
  'boden-kieseritzky': guideLesson(
    'boden-kieseritzky',
    'white',
    ['e4', 'e5', 'Nf3', 'Nf6', 'Bc4', 'Nc6'],
    ['e4', 'e5', 'Nf3', 'Nf6', 'Bc4', 'Nxe4', 'Nc3'],
  ),
  italian: guideLesson('italian', 'white', [
    'e4',
    'e5',
    'Nf3',
    'Nc6',
    'Bc4',
    'Nf6',
    'Ng5',
    'd5',
    'exd5',
  ]),
} satisfies Partial<Record<LessonId, Lesson>>;

/** The index of `MEETING_LESSONS`. */
export const MEETING_INDEX = lessonIndex(Object.values(MEETING_LESSONS)) as LessonIndex<LessonId>;

/** The guides `side`'s game of `line` goes through in `index`, with `lessons` loaded, and `shared` where given. */
export const guidesThrough = (
  index: LessonIndex,
  side: Color,
  line: readonly Uci[],
  lessons: readonly Lesson[],
  shared?: SharedGuides,
): GameGuides => ({
  path: guidePath(index, side, line),
  openings: openingsLesson(index, side),
  lessons: Object.fromEntries(lessons.map((lesson) => [lesson.id, lesson])),
  shared,
});

/** The guides White's game of `line` goes through, among `lessons`. */
export const meetingGuides = (
  line: readonly Uci[],
  lessons: Partial<Record<LessonId, Lesson>> = MEETING_LESSONS,
) => guidesThrough(MEETING_INDEX, 'white', line, Object.values(lessons));

/** A game from the first of `MEETING_LESSONS` into the other, after its sixth move. */
export const MEETING_LINE = ['e4', 'e5', 'Nf3', 'Nf6', 'Bc4', 'Nc6', 'Ng5', 'd5'];
