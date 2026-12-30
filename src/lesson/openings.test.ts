import { describe, expect, it } from '@jest/globals';

import INDEX_FILE from '@/assets/lessons/index.json';
import { afterMove, type Color, legalMoves, positionKey, readPositionKey } from '@/game/replay';
import { positionHash } from '@/progress/progress';

import { checkLesson } from './check';
import { linePlace } from './cleanRun';
import type { Lesson, PositionKey } from './lesson';
import {
  guideMoves,
  keyAfter,
  readShippedLesson,
  SAMPLE,
  shippedIds,
  uciLine,
  withMoves,
} from './lesson.fixture';
import { rowMarks } from './marks';
import {
  BOTVINNIK,
  FIXTURE_INDEX,
  FIXTURE_LESSONS,
  guideLesson,
  MEETING_INDEX,
  MEETING_LESSONS,
  MEETING_LINE,
} from './openings.fixture';
import {
  firstGuidePly,
  goesThrough,
  guidePath,
  guideStretch,
  homeAt,
  type IndexEntry,
  latestOpening,
  leadsTo,
  type LessonIndex,
  lessonIndex,
  lessonOf,
  lessonsAfter,
  lessonsFrom,
  namedPath,
  namedSince,
  openingAt,
  openingsLesson,
  pickingMoves,
  variationHref,
  variationLine,
} from './openings';
import { candidates, lineKeys } from './select';
import { lessonView } from './view';

const study = (author: string) => ({
  title: 'A study',
  author,
  url: `https://lichess.org/study/${author}`,
});
/** The position after `sans`, as the index names it. */
const at = (...sans: string[]) => positionHash(keyAfter(...sans));
/** An index line through `sans`, picking its lesson where they end. */
const line = (sans: string[], lineEnds: string[] = []) => ({
  moves: uciLine(...sans),
  picked: at(...sans),
  lineEnds,
});

const INDEX = {
  'caro-kann': {
    title: 'Caro-Kann Defence',
    side: 'black',
    sources: [study('Kampf')],
    variations: [],
    guide: { moves: [at('e4')], ends: [] },
    lines: [line(['e4'])],
  },
  slav: {
    title: 'Slav Defence',
    side: 'black',
    sources: [study('Matkun')],
    variations: [],
    guide: { moves: [at('d4'), at('d4', 'd5'), at('d4', 'd5', 'c4')], ends: [] },
    lines: [line(['d4', 'd5', 'c4'], ['a'])],
  },
  'anti-london': {
    title: 'Anti-London',
    side: 'black',
    sources: [study('Cold')],
    variations: [],
    guide: {
      moves: [at('d4'), at('d4', 'd5'), at('d4', 'd5', 'Bf4'), at('d4', 'd5', 'Nf3')],
      ends: [],
    },
    lines: [line(['d4', 'd5', 'Bf4'], ['b']), line(['d4', 'd5', 'Nf3'])],
  },
  london: {
    title: 'London System',
    side: 'white',
    sources: [study('Enjoyer')],
    variations: [],
    guide: { moves: [at('d4')], ends: [] },
    lines: [line(['d4'], ['c'])],
  },
} as const;

const startMoves = (lesson: Lesson) =>
  candidates([lesson], keyAfter(), undefined).map(({ move }) => move.uci);

/** A shipped lesson's index entry on its own, built once: building it searches every variation. */
const shippedIndexes = new Map<string, IndexEntry>();
function shippedIndex(id: string): IndexEntry {
  let entry = shippedIndexes.get(id);
  if (!entry) {
    entry = lessonIndex([readShippedLesson(id)])[id];
    shippedIndexes.set(id, entry);
  }
  return entry;
}

describe('lessonIndex', () => {
  const slav = guideLesson('slav', 'black', ['d4', 'd5', 'c4', 'c6']);
  const antiLondon = guideLesson(
    'anti',
    'black',
    ['d4', 'd5', 'Bf4', 'c5'],
    ['d4', 'd5', 'Nf3', 'Nf6'],
  );
  const caro = guideLesson('caro', 'black', ['e4', 'c6']);
  const london = guideLesson('london', 'white', ['d4', 'd5', 'Bf4']);
  const index = lessonIndex([caro, slav, antiLondon, london]);
  const lines = (id: string) => index[id].lines.map(({ moves }) => moves);

  it('picks a lesson by its first move no other lesson of its side plays there', () => {
    expect(lines('caro')).toEqual([uciLine('e4')]);
    expect(lines('slav')).toEqual([uciLine('d4', 'd5', 'c4')]);
    expect(lines('anti')).toEqual([uciLine('d4', 'd5', 'Bf4'), uciLine('d4', 'd5', 'Nf3')]);
    // The other side's lessons share nothing with it.
    expect(lines('london')).toEqual([uciLine('d4')]);
  });

  it('lists the line ends a clean run reaches through each line, as sorted hashes', () => {
    expect(index.slav.lines[0].lineEnds).toEqual([positionHash(keyAfter('d4', 'd5', 'c4', 'c6'))]);
    expect(index.london.lines[0].lineEnds).toEqual([positionHash(keyAfter('d4', 'd5', 'Bf4'))]);
  });

  it("lists none for a line through a learner's move a clean run would not play", () => {
    const unbooked = withMoves(slav, keyAfter('d4'), (moves) => moves.map(({ uci }) => ({ uci })));
    expect(lessonIndex([unbooked]).slav.lines).toEqual([
      { moves: uciLine('d4'), picked: positionHash(keyAfter('d4')), lineEnds: [] },
    ]);
  });

  it("picks no lesson by a learner's move its guide warns against", () => {
    // The Slav's guide shows 1...Nf6 too, as no book move.
    const warned = withMoves(slav, keyAfter('d4'), (moves) => [...moves, { uci: 'g8f6' }]);
    expect(lessonIndex([warned, antiLondon]).slav.lines.map(({ moves }) => moves)).toEqual([
      uciLine('d4', 'd5', 'c4'),
    ]);
  });

  it('refuses two lessons of a side with the same moves, since no line picks either', () => {
    expect(() => lessonIndex([slav, { ...slav, id: 'copy' }])).toThrow('No moves pick slav, copy');
  });

  it('names the position each line picks its lesson at', () => {
    expect(index.anti.lines.map(({ picked }) => picked)).toEqual([
      positionHash(keyAfter('d4', 'd5', 'Bf4')),
      positionHash(keyAfter('d4', 'd5', 'Nf3')),
    ]);
  });

  it('opens a variation at the line games play most, the learner keeping to book moves', () => {
    const caroLines = guideLesson(
      'caro',
      'black',
      ['e4', 'c6', 'd4', 'd5', 'Nc3', 'dxe4', 'Nxe4'],
      ['e4', 'c6', 'd4', 'd5', 'Nc3', 'g6'],
      ['e4', 'c6', 'd4', 'd5', 'exd5', 'Qxd5'],
      ['e4', 'c6', 'd4', 'd5', 'exd5', 'cxd5', 'Nf3'],
    );
    const at = (...sans: string[]) => caroLines.positions[keyAfter(...sans)];
    const counted = (sans: string[], games: Record<string, number>) => ({
      ...at(...sans),
      moves: at(...sans).moves.map((move) => ({
        ...move,
        games: [games[move.uci] ?? 0],
        book: move.book && move.uci !== 'd8d5', // ...Qxd5
      })),
    });
    const tag = (variation: string, ...sans: string[]) => ({
      [keyAfter(...sans)]: {
        ...(caroLines.positions[keyAfter(...sans)] ?? { moves: [] }),
        variation,
      },
    });
    const lesson: Lesson = {
      ...caroLines,
      variations: {
        caro: { name: 'Caro' },
        classical: { name: 'Classical', parent: 'caro' },
        exchange: { name: 'Exchange', parent: 'caro' },
      },
      positions: {
        ...caroLines.positions,
        // Nc3 is played far more than exd5; after it, dxe4 far more than g6.
        [keyAfter('e4', 'c6', 'd4')]: counted(['e4', 'c6', 'd4'], {
          [uciLine('e4', 'c6', 'd4', 'd5').at(-1)!]: 100,
        }),
        [keyAfter('e4', 'c6', 'd4', 'd5')]: counted(['e4', 'c6', 'd4', 'd5'], {
          [uciLine('e4', 'c6', 'd4', 'd5', 'Nc3').at(-1)!]: 90,
          [uciLine('e4', 'c6', 'd4', 'd5', 'exd5').at(-1)!]: 10,
        }),
        [keyAfter('e4', 'c6', 'd4', 'd5', 'Nc3')]: counted(['e4', 'c6', 'd4', 'd5', 'Nc3'], {
          [uciLine('e4', 'c6', 'd4', 'd5', 'Nc3', 'dxe4').at(-1)!]: 95,
          [uciLine('e4', 'c6', 'd4', 'd5', 'Nc3', 'g6').at(-1)!]: 5,
        }),
        // Qxd5, the shorter way into the Exchange, is no book move.
        [keyAfter('e4', 'c6', 'd4', 'd5', 'exd5')]: counted(['e4', 'c6', 'd4', 'd5', 'exd5'], {
          [uciLine('e4', 'c6', 'd4', 'd5', 'exd5', 'Qxd5').at(-1)!]: 50,
          [uciLine('e4', 'c6', 'd4', 'd5', 'exd5', 'cxd5').at(-1)!]: 50,
        }),
        ...tag('classical', 'e4', 'c6', 'd4', 'd5', 'Nc3', 'g6'),
        ...tag('classical', 'e4', 'c6', 'd4', 'd5', 'Nc3', 'dxe4', 'Nxe4'),
        ...tag('exchange', 'e4', 'c6', 'd4', 'd5', 'exd5', 'Qxd5'),
        ...tag('exchange', 'e4', 'c6', 'd4', 'd5', 'exd5', 'cxd5', 'Nf3'),
      },
    };
    const lines = Object.fromEntries(
      lessonIndex([lesson]).caro.variations.map(({ id, moves }) => [id, moves]),
    );
    expect(lines.classical).toEqual(uciLine('e4', 'c6', 'd4', 'd5', 'Nc3', 'dxe4', 'Nxe4'));
    expect(lines.exchange).toEqual(uciLine('e4', 'c6', 'd4', 'd5', 'exd5', 'cxd5', 'Nf3'));
  });

  it('lists each variation reached, through a line that picks the lesson, the shortest where games are not counted', () => {
    const caroLines = guideLesson(
      'caro',
      'black',
      ['e4', 'c6', 'd4', 'd5', 'e5', 'Bf5'],
      ['e4', 'c6', 'd4', 'd5', 'exd5', 'cxd5'],
    );
    const caroTagged: Lesson = {
      ...caroLines,
      variations: {
        caro: { name: 'Caro' },
        unused: { name: 'Unused', parent: 'caro' },
        exchange: { name: 'Exchange', parent: 'caro' },
        advance: { name: 'Advance', parent: 'unused' },
      },
      positions: {
        ...caroLines.positions,
        [keyAfter('e4', 'c6', 'd4', 'd5', 'e5')]: {
          ...caroLines.positions[keyAfter('e4', 'c6', 'd4', 'd5', 'e5')],
          variation: 'advance',
        },
        [keyAfter('e4', 'c6', 'd4', 'd5', 'exd5')]: {
          ...caroLines.positions[keyAfter('e4', 'c6', 'd4', 'd5', 'exd5')],
          variation: 'exchange',
        },
      },
    };
    // In the file's order; a variation no position is in is left out, its
    // children passed to its parent.
    expect(lessonIndex([caroTagged]).caro.variations).toEqual([
      { id: 'caro', name: 'Caro', moves: uciLine('e4') },
      {
        id: 'exchange',
        name: 'Exchange',
        parent: 'caro',
        moves: uciLine('e4', 'c6', 'd4', 'd5', 'exd5'),
      },
      {
        id: 'advance',
        name: 'Advance',
        parent: 'caro',
        moves: uciLine('e4', 'c6', 'd4', 'd5', 'e5'),
      },
    ]);
    // The positions before a line picks it are the lesson's too, but open nothing.
    expect(index.anti.variations).toEqual([
      { id: 'anti', name: 'anti', moves: uciLine('d4', 'd5', 'Bf4') },
    ]);
  });

  /** `lesson` with the positions after each of `lines` (in SAN) in `variation`. */
  const inVariation = (lesson: Lesson, variation: string, ...lines: string[][]): Lesson => ({
    ...lesson,
    positions: {
      ...lesson.positions,
      ...Object.fromEntries(
        lines.map((sans) => [
          keyAfter(...sans),
          { ...(lesson.positions[keyAfter(...sans)] ?? { moves: [] }), variation },
        ]),
      ),
    },
  });

  it("tries the learner's book moves from every line before any move", () => {
    const caro = guideLesson(
      'caro',
      'black',
      ['e4', 'c6', 'd4', 'd5', 'e5', 'Bf5', 'Nf3'],
      ['e4', 'c6', 'd4', 'd5', 'e5', 'c5', 'c3'],
      ['e4', 'c6', 'd4', 'd5', 'exd5', 'cxd5', 'c4'],
    );
    const c5 = uciLine('e4', 'c6', 'd4', 'd5', 'e5', 'c5').at(-1);
    const noBookC5 = withMoves(caro, keyAfter('e4', 'c6', 'd4', 'd5', 'e5'), (moves) =>
      moves.map((move) => ({ ...move, book: move.uci !== c5 })),
    );
    const lesson = inVariation(
      inVariation(
        {
          ...noBookC5,
          variations: {
            caro: { name: 'Caro' },
            adv: { name: 'Adv', parent: 'caro' },
            v: { name: 'V', parent: 'adv' },
          },
        },
        'adv',
        ['e4', 'c6', 'd4', 'd5', 'e5'],
      ),
      'v',
      ['e4', 'c6', 'd4', 'd5', 'e5', 'c5'],
      ['e4', 'c6', 'd4', 'd5', 'exd5', 'cxd5'],
    );
    // Past the parent's line only ...c5, no book move, reaches it; book moves from the start do.
    expect(lessonIndex([lesson]).caro.variations.find(({ id }) => id === 'v')!.moves).toEqual(
      uciLine('e4', 'c6', 'd4', 'd5', 'exd5', 'cxd5'),
    );
  });

  it('ranks a reply without counts below one played in a game at its position', () => {
    const caro = guideLesson(
      'caro',
      'black',
      ['e4', 'c6', 'd4', 'd5', 'exd5', 'cxd5', 'c4'],
      ['e4', 'c6', 'd4', 'd5', 'e5', 'Bf5', 'Nf3'],
      ['e4', 'c6', 'd4', 'd5', 'Nc3', 'dxe4', 'Nxe4'],
    );
    // 3.Nc3's many games leave 3.e5's ten a tiny share, but still above none.
    const games: Record<string, number[]> = {
      [uciLine('e4', 'c6', 'd4', 'd5', 'e5').at(-1)!]: [10],
      [uciLine('e4', 'c6', 'd4', 'd5', 'Nc3').at(-1)!]: [100_000_000],
    };
    const counted = withMoves(caro, keyAfter('e4', 'c6', 'd4', 'd5'), (moves) =>
      moves.map((move) => (games[move.uci] ? { ...move, games: games[move.uci] } : move)),
    );
    const lesson = inVariation(
      { ...counted, variations: { caro: { name: 'Caro' }, v: { name: 'V', parent: 'caro' } } },
      'v',
      ['e4', 'c6', 'd4', 'd5', 'exd5'],
      ['e4', 'c6', 'd4', 'd5', 'e5'],
    );
    // 3.exd5, first in the guide but never counted, comes after 3.e5.
    expect(lessonIndex([lesson]).caro.variations.find(({ id }) => id === 'v')!.moves).toEqual(
      uciLine('e4', 'c6', 'd4', 'd5', 'e5'),
    );
  });

  it('splits the games equally among moves nobody counted, so a counted line beats a longer uncounted one', () => {
    const caro = guideLesson(
      'caro',
      'black',
      ['e4', 'c6', 'd4', 'd5', 'e5', 'Bf5', 'Nf3', 'e6'],
      ['e4', 'c6', 'd4', 'd5', 'e5', 'Bf5', 'g4', 'Bd7'],
      ['e4', 'c6', 'd4', 'd5', 'e5', 'Bf5', 'Nc3', 'e6'],
      ['e4', 'c6', 'd4', 'd5', 'exd5', 'cxd5', 'c4'],
    );
    const games: Record<string, number[]> = {
      [uciLine('e4', 'c6', 'd4', 'd5', 'e5').at(-1)!]: [600],
      [uciLine('e4', 'c6', 'd4', 'd5', 'exd5').at(-1)!]: [400],
    };
    const counted = withMoves(caro, keyAfter('e4', 'c6', 'd4', 'd5'), (moves) =>
      moves.map((move) => ({ ...move, games: games[move.uci] })),
    );
    const lesson = inVariation(
      { ...counted, variations: { caro: { name: 'Caro' }, v: { name: 'V', parent: 'caro' } } },
      'v',
      ['e4', 'c6', 'd4', 'd5', 'exd5'],
      ['e4', 'c6', 'd4', 'd5', 'e5', 'Bf5', 'g4'],
    );
    // 60% play 3.e5, but 4.g4 is one of three moves nobody counted there: 20%, under 3.exd5's 40%.
    expect(lessonIndex([lesson]).caro.variations.find(({ id }) => id === 'v')!.moves).toEqual(
      uciLine('e4', 'c6', 'd4', 'd5', 'exd5'),
    );
  });

  it('weighs each line that picks the lesson by how often games play it', () => {
    // Another lesson's 3.Nc3 makes 3.e5 and 3.exd5 each pick the Caro-Kann.
    const caro = guideLesson(
      'caro',
      'black',
      ['e4', 'c6', 'd4', 'd5', 'e5', 'Bf5', 'Nf3'],
      ['e4', 'c6', 'd4', 'd5', 'exd5', 'cxd5', 'c4'],
    );
    const other = guideLesson('other', 'black', ['e4', 'c6', 'd4', 'd5', 'Nc3', 'dxe4']);
    const games: Record<string, number[]> = {
      [uciLine('e4', 'c6', 'd4', 'd5', 'e5').at(-1)!]: [10],
      [uciLine('e4', 'c6', 'd4', 'd5', 'exd5').at(-1)!]: [1000],
    };
    const counted = withMoves(caro, keyAfter('e4', 'c6', 'd4', 'd5'), (moves) =>
      moves.map((move) => ({ ...move, games: games[move.uci] })),
    );
    const lesson = inVariation(
      { ...counted, variations: { caro: { name: 'Caro' }, v: { name: 'V', parent: 'caro' } } },
      'v',
      ['e4', 'c6', 'd4', 'd5', 'e5', 'Bf5'],
      ['e4', 'c6', 'd4', 'd5', 'exd5', 'cxd5'],
    );
    // Each is one move from V, but games play 3.exd5 a hundred times as often.
    expect(
      lessonIndex([lesson, other]).caro.variations.find(({ id }) => id === 'v')!.moves,
    ).toEqual(uciLine('e4', 'c6', 'd4', 'd5', 'exd5', 'cxd5'));
  });

  it('weighs moves past a parent line that leaves the book, as games play them', () => {
    const caro = guideLesson(
      'caro',
      'black',
      ['e4', 'c6', 'd4', 'd5', 'e5', 'Bf5', 'Nf3'],
      ['e4', 'c6', 'd4', 'd5', 'e5', 'c5', 'c3'],
      ['e4', 'c6', 'd4', 'd5', 'e5', 'c5', 'dxc5'],
    );
    const c5 = uciLine('e4', 'c6', 'd4', 'd5', 'e5', 'c5').at(-1);
    const noBookC5 = withMoves(caro, keyAfter('e4', 'c6', 'd4', 'd5', 'e5'), (moves) =>
      moves.map((move) => ({ ...move, book: move.uci !== c5 })),
    );
    const games: Record<string, number[]> = {
      [uciLine('e4', 'c6', 'd4', 'd5', 'e5', 'c5', 'c3').at(-1)!]: [10],
      [uciLine('e4', 'c6', 'd4', 'd5', 'e5', 'c5', 'dxc5').at(-1)!]: [1000],
    };
    const counted = withMoves(noBookC5, keyAfter('e4', 'c6', 'd4', 'd5', 'e5', 'c5'), (moves) =>
      moves.map((move) => ({ ...move, games: games[move.uci] })),
    );
    const lesson = inVariation(
      inVariation(
        {
          ...counted,
          variations: {
            caro: { name: 'Caro' },
            adv: { name: 'Adv', parent: 'caro' },
            v: { name: 'V', parent: 'adv' },
          },
        },
        'adv',
        ['e4', 'c6', 'd4', 'd5', 'e5', 'c5'],
      ),
      'v',
      ['e4', 'c6', 'd4', 'd5', 'e5', 'c5', 'c3'],
      ['e4', 'c6', 'd4', 'd5', 'e5', 'c5', 'dxc5'],
    );
    // Only ...c5, no book move, reaches Adv; past it, games play 5.dxc5 far more than 5.c3.
    expect(lessonIndex([lesson]).caro.variations.find(({ id }) => id === 'v')!.moves).toEqual(
      uciLine('e4', 'c6', 'd4', 'd5', 'e5', 'c5', 'dxc5'),
    );
  });

  it('keeps the opening itself at the line that picks it when no position is its own', () => {
    const caro = guideLesson('caro', 'black', ['e4', 'c6', 'd4', 'd5', 'e5']);
    const lesson: Lesson = {
      ...caro,
      variations: { caro: { name: 'Caro' }, a: { name: 'A', parent: 'caro' } },
      positions: Object.fromEntries(
        Object.entries(caro.positions).map(([key, here]) => [key, { ...here, variation: 'a' }]),
      ),
    };
    expect(
      lessonIndex([lesson]).caro.variations.map(({ id, parent, moves }) => [id, parent, moves]),
    ).toEqual([
      ['caro', undefined, uciLine('e4')],
      ['a', 'caro', uciLine('e4')],
    ]);
  });

  it.each(shippedIds)('lists every variation a position of %s is in, as one tree', (id) => {
    const lesson = readShippedLesson(id);
    const used = new Set(Object.values(lesson.positions).map(({ variation }) => variation));
    const { variations } = shippedIndex(id);
    const ids = variations.map((variation) => variation.id);
    expect(ids).toEqual(Object.keys(lesson.variations).filter((variation) => used.has(variation)));
    for (const { id: variation, moves } of variations)
      expect(lesson.positions[lineKeys(moves).at(-1)!].variation).toBe(variation);
    // The opening list roots the lesson at its one variation without a parent.
    expect(variations.filter(({ parent }) => parent === undefined)).toHaveLength(1);
    for (const { parent } of variations) if (parent) expect(ids).toContain(parent);
  });

  it("names the lesson's title, side and sources", () => {
    expect(lessonIndex([SAMPLE])[SAMPLE.id]).toMatchObject({
      title: SAMPLE.title,
      side: 'black',
      sources: SAMPLE.sources,
    });
  });

  describe('guide', () => {
    const lessons = [
      ...Object.values(MEETING_LESSONS),
      // Meets the Italian at 1.e4 e5 2.Nf3 Nc6 3.Bc4, and goes on with the Giuoco to 4.c3.
      guideLesson('bishop', 'white', ['e4', 'e5', 'Bc4', 'Nc6', 'Nf3', 'Bc5', 'c3', 'd6']),
      // The Giuoco's 5.d3 instead of 5.d4 gets to the Pianissimo's position after 5.c3.
      guideLesson('giuoco', 'white', ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'c3', 'Nf6', 'd4']),
      guideLesson(
        'pianissimo',
        'white',
        ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Nf6', 'd3', 'Bc5', 'c3', 'd6'],
        // The Bishop's line ends a move, d3, from this one's position after 5.c3.
        ['e4', 'e5', 'Bc4', 'Bc5', 'Nf3', 'd6', 'd3', 'Nc6', 'c3', 'Nf6'],
      ),
      ...Object.values(FIXTURE_LESSONS),
    ];
    const index = lessonIndex(lessons);
    const listed = (side: Color) =>
      Object.entries(index).filter(([, entry]) => entry.side === side);
    const guidesWith = (part: 'moves' | 'ends', side: Color, key: PositionKey) =>
      listed(side)
        .filter(([, { guide }]) => guide[part].includes(positionHash(key)))
        .map(([id]) => id);

    it('lists where several guides have moves, with each', () => {
      const met = keyAfter('e4', 'e5', 'Nf3', 'Nc6', 'Bc4');
      expect(guidesWith('moves', 'white', met)).toEqual([
        'italian',
        'bishop',
        'giuoco',
        'pianissimo',
      ]);
    });

    it('lists where several have moves past where they met', () => {
      const past = keyAfter('e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'c3');
      expect(guidesWith('moves', 'white', past)).toEqual(['bishop', 'giuoco']);
    });

    it('lists where one guide alone goes on early', () => {
      const early = keyAfter('e4', 'e5', 'Nf3', 'Nf6', 'Bc4');
      expect(guidesWith('moves', 'white', early)).toEqual(['boden-kieseritzky']);
    });

    it("lists where a move off one guide's lines gets to another's", () => {
      const off = keyAfter('e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'c3', 'Nf6', 'd3');
      expect(guidesWith('moves', 'white', off)).toEqual(['pianissimo']);
    });

    it("lists where a move past one guide's line end gets to another's", () => {
      const past = keyAfter('e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'c3', 'd6', 'd3');
      expect(guidesWith('moves', 'white', past)).toEqual(['pianissimo']);
    });

    it("lists where a guide's line ends and another goes on", () => {
      const end = keyAfter('e4', 'e5', 'Nf3', 'Nf6', 'Bc4', 'Nc6');
      expect(guidesWith('moves', 'white', end)).toEqual(['italian', 'pianissimo']);
      expect(guidesWith('ends', 'white', end)).toEqual(['boden-kieseritzky']);
    });

    it('lists where the opening is picked', () => {
      expect(guidesWith('moves', 'black', keyAfter('d4', 'd5'))).toEqual(['slav', 'anti-london']);
    });

    it.each(['white', 'black'] as const)(
      "names %s's guides at each one's position or line end a legal move from another, or none changed",
      (side) => {
        const ofSide = lessons.filter((lesson) => lesson.side === side);
        // The guides with moves at `key`, else those whose line ends there.
        const guidesAt = (key: PositionKey) => {
          const having = ofSide.filter(({ positions }) => positions[key]?.moves.length);
          const there = having.length ? having : ofSide.filter((l) => linePlace(l, key) === 'end');
          return there.map(({ id }) => id);
        };
        const listedAt = (key: PositionKey) => {
          const having = guidesWith('moves', side, key);
          return having.length ? having : guidesWith('ends', side, key);
        };
        const places = ofSide.flatMap((lesson) =>
          [...guideMoves(lesson)].flatMap(({ key, next }) => [key, next]),
        );
        let changed = 0;
        for (const from of new Set(places)) {
          const pos = readPositionKey(from)!;
          for (const move of legalMoves(pos)) {
            const key = positionKey(afterMove(pos, move));
            const there = guidesAt(key);
            if (!there.length) continue;
            const table = listedAt(key);
            expect(table.length ? table : guidesAt(from)).toEqual(there);
            if (table.length) changed++;
          }
        }
        expect(changed).toBeGreaterThan(0);
      },
    );
  });

  describe('branchOf', () => {
    const { slav } = FIXTURE_LESSONS;

    it("places a lesson at its host's variation where its lines part from the shared ones", () => {
      expect(lessonIndex([slav, BOTVINNIK]).botvinnik.branchOf).toEqual({
        lesson: 'slav',
        variation: 'semi-slav',
        ply: 8,
      });
    });

    it('leaves it out when its host is not indexed with it', () => {
      expect(lessonIndex([BOTVINNIK]).botvinnik.branchOf).toBeUndefined();
    });

    it('refuses a host of the other side', () => {
      const london = FIXTURE_LESSONS.london;
      expect(() => lessonIndex([slav, london, { ...BOTVINNIK, branchOf: 'london' }])).toThrow(
        'botvinnik branches from london, a lesson of the other side',
      );
    });

    it('refuses a host that branches from a lesson itself, so none drops out of the list', () => {
      expect(() => lessonIndex([{ ...slav, branchOf: 'botvinnik' }, BOTVINNIK])).toThrow(
        'slav branches from botvinnik, which branches from a lesson itself',
      );
    });

    it('places it at the nearest variation the index keeps', () => {
      // A Slav that names the position after 4...e6, before its lines leave the
      // Botvinnik's, as a variation no line past them reaches; the Semi-Slav goes on.
      const sans = ['d4', 'd5', 'c4', 'c6', 'Nf3', 'Nf6', 'Nc3', 'e6', 'e3', 'Nbd7'];
      const guide = guideLesson('slav', 'black', sans);
      const tagged = (variation: string, n: number) => ({
        [keyAfter(...sans.slice(0, n))]: {
          ...guide.positions[keyAfter(...sans.slice(0, n))],
          variation,
        },
      });
      const host: Lesson = {
        ...guide,
        variations: {
          slav: { name: 'Slav' },
          'semi-slav': { name: 'Semi-Slav', parent: 'slav' },
          unopened: { name: 'Unopened', parent: 'semi-slav' },
        },
        positions: { ...guide.positions, ...tagged('unopened', 8), ...tagged('semi-slav', 9) },
      };
      expect(lessonIndex([host, BOTVINNIK]).botvinnik.branchOf?.variation).toBe('semi-slav');
    });

    it("refuses a host whose guide doesn't reach where it starts", () => {
      const antiLondon = FIXTURE_LESSONS['anti-london'];
      expect(() =>
        lessonIndex([slav, antiLondon, { ...BOTVINNIK, branchOf: 'anti-london' }]),
      ).toThrow("botvinnik branches from anti-london, whose guide doesn't reach where it starts");
    });
  });

  it.each(shippedIds)("agrees with walking %s's start for the start row's passed mark", (id) => {
    const lesson = readShippedLesson(id);
    const start = lessonView({ lesson, line: [], ply: 0, opponent: 1500 });
    for (const { moves, lineEnds } of shippedIndex(id).lines) {
      // Every listed end passed passes the row; with one missing, it doesn't.
      const passedWith = (passed: readonly string[]) =>
        rowMarks(lesson.side, { seen: [], passed }, start).get(moves[0]);
      expect(passedWith(lineEnds)).toBe(lineEnds.length > 0 ? 'passed' : undefined);
      expect(passedWith(lineEnds.slice(1))).toBeUndefined();
    }
  });
});

describe('lessonOf', () => {
  it('picks the lesson of the side by the line it begins with, and none before one does', () => {
    expect(lessonOf(INDEX, 'black', uciLine('d4', 'd5', 'c4', 'c6'))).toBe('slav');
    expect(lessonOf(INDEX, 'black', uciLine('d4', 'd5', 'Nf3'))).toBe('anti-london');
    expect(lessonOf(INDEX, 'black', uciLine('e4'))).toBe('caro-kann');
    expect(lessonOf(INDEX, 'black', uciLine('d4', 'd5'))).toBeUndefined();
    expect(lessonOf(INDEX, 'black', uciLine('c4'))).toBeUndefined();
    expect(lessonOf(INDEX, 'black', [])).toBeUndefined();
    expect(lessonOf(INDEX, 'white', uciLine('d4', 'd5', 'c4'))).toBe('london');
  });
});

/** Where the opening the page names changes along `sans`, with its ply. */
const openingsAlong = (index: LessonIndex, side: Color, ...sans: string[]) => {
  const { steps } = guidePath(index, side, uciLine(...sans));
  return steps.flatMap(({ opening }, n) =>
    opening === steps[n - 1]?.opening ? [] : [`${opening} ${n}`],
  );
};

describe('guidePath', () => {
  it("names another lesson where a line's moves lead to a position only that one has", () => {
    const named = (...sans: string[]) => openingsAlong(MEETING_INDEX, 'white', ...sans);
    expect(named(...MEETING_LINE)).toEqual(['boden-kieseritzky 4', 'italian 6']);
    // In the usual order it was never in the other.
    expect(named('e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Nf6')).toEqual(['italian 4']);
    // A position no lesson has leaves the game in the one it was in.
    expect(named('e4', 'e5', 'Nf3', 'Nf6', 'a3')).toEqual(['boden-kieseritzky 4']);
    // Each lesson is its own side's.
    expect(openingsAlong(MEETING_INDEX, 'black', ...MEETING_LINE)).toEqual([]);
  });

  it('keeps the lesson the game came through where others have the position too', () => {
    const both = guideLesson('boden-kieseritzky', 'white', [
      'e4',
      'e5',
      'Nf3',
      'Nf6',
      'Bc4',
      'Nc6',
      'd3',
    ]);
    const index = lessonIndex([MEETING_LESSONS.italian, both]);
    const { steps } = guidePath(index, 'white', uciLine(...MEETING_LINE));
    expect(steps[6]).toMatchObject({
      guides: ['italian', 'boden-kieseritzky'],
      shared: true,
      opening: 'boden-kieseritzky',
    });
    expect(openingsAlong(index, 'white', ...MEETING_LINE)).toEqual([
      'boden-kieseritzky 4',
      'italian 7',
    ]);
  });

  it('names the lesson picked, whichever comes first among those with the position', () => {
    // 2.Bd2 takes two moves more to 2.Bf4 Nf6.
    const slow = ['d4', 'd5', 'Bd2', 'Nf6', 'Bg5', 'Ng8', 'Bf4', 'Nf6', 'Nf3'];
    const index = lessonIndex([
      guideLesson('fast', 'white', ['d4', 'd5', 'Bf4', 'Nf6', 'e3']),
      guideLesson('slow', 'white', slow),
    ]);
    const { steps } = guidePath(index, 'white', uciLine(...slow));
    expect(steps[7].guides).toEqual(['fast', 'slow']);
    expect(openingsAlong(index, 'white', ...slow).slice(0, 2)).toEqual(['slow 3', 'fast 7']);
  });

  it('stays in the guide the game was in after a move none has, until it is back to pick again', () => {
    // No guide has 3.a3 there.
    const off = uciLine('e4', 'e5', 'Nf3', 'Nf6', 'a3');
    const { steps } = guidePath(MEETING_INDEX, 'white', off);
    expect(steps[5]).toMatchObject({
      guides: ['boden-kieseritzky'],
      opening: 'boden-kieseritzky',
    });
    expect(steps[5].ends).toBeUndefined();
    const home = guidePath(
      MEETING_INDEX,
      'white',
      uciLine('e4', 'e5', 'Nf3', 'Nf6', 'Ng1', 'Ng8', 'a3'),
    );
    expect(home.steps[6]).toMatchObject({ picking: true, guides: [] });
    expect(home.steps[7].opening).toBeUndefined();
    // Before any guide there is none to stay in.
    expect(guidePath(MEETING_INDEX, 'white', uciLine('a3')).steps[1].opening).toBeUndefined();
  });

  it('gets to a lesson whose position the first moves reach by no line of it', () => {
    const french = guideLesson('french', 'black', ['e4', 'e6', 'd4', 'd5']);
    const index = lessonIndex([french, FIXTURE_LESSONS.slav, FIXTURE_LESSONS['anti-london']]);
    const line = uciLine('d4', 'e6', 'e4', 'd5');
    const path = guidePath(index, 'black', line);
    expect(openingsAlong(index, 'black', 'd4', 'e6', 'e4', 'd5')).toEqual(['french 3']);
    expect(lessonOf(index, 'black', line)).toBe('french');
    // 1.d4 e6 is off the lines that pick an opening, and in no guide.
    expect(path.steps[2]).toMatchObject({ picking: false, guides: [] });
    expect(lessonOf(index, 'black', line.slice(0, 2))).toBeUndefined();
    expect(pickingMoves(path)).toBe(3);
  });

  it('is picking by the position, whichever moves led there, also back from a guide', () => {
    const picking = (index: LessonIndex, side: Color, ...sans: string[]) =>
      guidePath(index, side, uciLine(...sans)).steps.at(-1)!.picking;
    expect(picking(INDEX, 'black')).toBe(true);
    expect(picking(INDEX, 'black', 'd4', 'd5')).toBe(true);
    expect(picking(INDEX, 'black', 'd4', 'd5', 'c4')).toBe(false);
    expect(picking(INDEX, 'black', 'c4')).toBe(false);
    expect(picking(INDEX, 'white', 'd4')).toBe(false);
    expect(picking(MEETING_INDEX, 'white', 'Nf3', 'Nf6', 'Ng1', 'Ng8', 'e4', 'e5')).toBe(true);
    expect(
      picking(MEETING_INDEX, 'white', 'e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Nb8', 'Bf1', 'a6'),
    ).toBe(false);
    expect(picking(MEETING_INDEX, 'white', 'e4', 'e5', 'Nf3', 'Nc6', 'Ng1', 'Nb8')).toBe(true);
  });

  it('goes on once an opening is picked, where its guide has a position others pick from', () => {
    const shipped = INDEX_FILE as LessonIndex<string>;
    const last = (side: Color, ...sans: string[]) =>
      guidePath(shipped, side, uciLine(...sans)).steps.at(-1)!;
    // 4.d3 is where the Lucchini Gambit parts from the Open Game.
    const openGame = ['e4', 'e5', 'Bc4', 'Bc5', 'Nf3', 'Nc6', 'd3'];
    for (const sans of [openGame.slice(0, 6), openGame])
      expect(last('black', ...sans)).toMatchObject({
        picking: false,
        opening: 'open-game',
        guides: ['open-game', 'lucchini'],
        shared: true,
      });
    // The Bc4 lesson's line ends where the Italian goes on.
    expect(last('white', 'e4', 'e5', 'Bc4', 'Nc6', 'Nf3')).toMatchObject({
      picking: false,
      opening: 'italian',
      ends: ['bc4-system'],
    });
    // Its guide doesn't have 2...Nc6, which the learner may still play.
    expect(last('black', 'e4', 'e5', 'Bc4', 'Nc6', 'Nf3', 'Bc5')).toMatchObject({
      picking: false,
      opening: 'open-game',
    });
    // The Tennison Gambit, picked by 1.Nf3, doesn't have the position.
    expect(last('white', 'Nf3', 'Nc6', 'e4', 'e5').picking).toBe(true);
    // By the moves that pick those openings, the same position still picks.
    expect(last('black', 'e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'd3').picking).toBe(true);
  });

  it('has picked an opening once only it and those that branch from it go on', () => {
    const shipped = INDEX_FILE as LessonIndex<string>;
    const last = (side: Color, ...sans: string[]) =>
      guidePath(shipped, side, uciLine(...sans)).steps.at(-1)!;
    // The Evans Gambit, picked by 4.b4, branches from the Italian.
    const italian = { picking: false, opening: 'italian', guides: ['italian', 'evans-gambit'] };
    const bc4 = ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4'];
    expect(last('white', ...bc4.slice(0, 4)).picking).toBe(true);
    expect(last('white', ...bc4)).toMatchObject(italian);
    expect(last('white', ...bc4, 'Bc5')).toMatchObject(italian);
    // The Albin's line ends where the London Mirror goes on.
    const mirror = { picking: false, opening: 'anti-london', ends: ['albin'] };
    expect(last('black', 'd4', 'd5', 'Nf3').picking).toBe(true);
    expect(last('black', 'd4', 'd5', 'Nf3', 'Nf6')).toMatchObject(mirror);
    expect(last('black', 'd4', 'Nf6', 'Nf3', 'd5')).toMatchObject(mirror);
  });

  it('keeps the lesson of each address, whichever others have its positions', () => {
    const shipped: LessonIndex = INDEX_FILE as LessonIndex<string>;
    // Its first position is an earlier guide's too: kings-indian, vienna-gambit and lucchini.
    for (const [id, { side, lines, variations }] of Object.entries(shipped)) {
      for (const { moves } of [...lines, ...variations]) {
        const path = guidePath(shipped, side, moves);
        expect([id, latestOpening(path)]).toEqual([id, id]);
        expect(goesThrough(path, id)).toBe(true);
      }
    }
  });

  it('gets to the shipped Italian by every order', () => {
    const shipped: LessonIndex = INDEX_FILE as LessonIndex<string>;
    const named = (...sans: string[]) => openingsAlong(shipped, 'white', ...sans).at(-1);
    expect(named('e4', 'e5', 'Nf3', 'Nf6', 'Bc4', 'Nc6')).toBe('italian 6');
    expect(named('e4', 'e5', 'Bc4', 'Nf6', 'Nf3', 'Nc6')).toMatch(/^italian /);
    expect(named('e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'd3')).toBe('italian 5');
  });
});

describe('openingAt and homeAt', () => {
  const path = guidePath(MEETING_INDEX, 'white', uciLine(...MEETING_LINE));

  it('names no opening while picking, but the one the next moves pick as the home of its lists', () => {
    expect([0, 3, 4, 6].map((ply) => openingAt(path, ply))).toEqual([
      undefined,
      undefined,
      'boden-kieseritzky',
      'italian',
    ]);
    expect([0, 4, 6].map((ply) => homeAt(path, ply))).toEqual([
      'boden-kieseritzky',
      'boden-kieseritzky',
      'italian',
    ]);
    expect(homeAt(guidePath(MEETING_INDEX, 'white', []), 0)).toBeUndefined();
  });

  it('keeps a named lesson past the picking, wherever the game goes', () => {
    const named = namedPath(path, 'boden-kieseritzky');
    expect(named).toBe(namedPath(path, 'boden-kieseritzky'));
    expect(openingAt(named, 3)).toBeUndefined();
    expect(latestOpening(named)).toBe('boden-kieseritzky');
  });

  it('names a lesson from the ply given on, or all along', () => {
    const later = namedPath(path, 'italian', 6);
    expect([4, 5, 6].map((ply) => openingAt(later, ply))).toEqual([
      'boden-kieseritzky',
      'boden-kieseritzky',
      'italian',
    ]);
    // Its opened guide stays, whichever move is shown.
    expect(homeAt(later, 4)).toBe('italian');
    const never = namedPath(guidePath(MEETING_INDEX, 'white', uciLine('a3')), 'italian');
    expect(openingAt(never, 1)).toBe('italian');
  });

  it('keeps a named lesson the latest where the game comes back to a position to pick from', () => {
    const home = [...MEETING_LINE.slice(0, 4), 'Ng1', 'Ng8'];
    const back = guidePath(MEETING_INDEX, 'white', uciLine(...home));
    expect(latestOpening(back)).toBeUndefined();
    expect(latestOpening(namedPath(back, 'boden-kieseritzky'))).toBe('boden-kieseritzky');
  });

  it('finds where the opening named began', () => {
    expect([3, 5, 8].map((ply) => namedSince(path, ply))).toEqual([0, 4, 6]);
  });
});

describe('pickingMoves', () => {
  it('counts the moves played where the openings are picked', () => {
    const picks = (side: Color, ...sans: string[]) =>
      pickingMoves(guidePath(INDEX, side, uciLine(...sans)));
    expect(picks('black', 'd4', 'd5', 'c4', 'c6')).toBe(3);
    expect(picks('black', 'e4', 'c6')).toBe(1);
    expect(picks('white', 'd4', 'd5')).toBe(1);
    expect(picks('black')).toBe(0);
    // 1...Nf6 leaves every Black lesson: a move of the learner's to judge.
    expect(picks('black', 'd4', 'Nf6')).toBe(1);
  });
});

describe('lessonsAfter', () => {
  it('lists the lessons a move leads to where the opening is picked', () => {
    expect(lessonsAfter(INDEX, 'black', keyAfter(), 'd2d4')).toEqual(['slav', 'anti-london']);
    expect(lessonsAfter(INDEX, 'black', keyAfter('d4', 'd5'), 'c2c4')).toEqual(['slav']);
    expect(lessonsAfter(INDEX, 'black', keyAfter(), 'c2c4')).toEqual([]);
    expect(lessonsAfter(INDEX, 'black', keyAfter('d4', 'd5', 'c4'), 'c7c6')).toEqual([]);
  });
});

describe('leadsTo', () => {
  it('holds for the lessons a game went through, and those its last position still leads to', () => {
    const leads = (id: 'slav' | 'anti-london', ...sans: string[]) =>
      leadsTo(INDEX, guidePath(INDEX, 'black', uciLine(...sans)), id);
    expect(leads('slav', 'd4', 'd5')).toBe(true);
    expect(leads('slav', 'd4', 'd5', 'c4', 'c6')).toBe(true);
    expect(leads('anti-london', 'd4', 'd5', 'c4', 'c6')).toBe(false);
  });

  it('holds for a lesson whose guide has a position the game got to in another', () => {
    const index = lessonIndex([...Object.values(FIXTURE_LESSONS), BOTVINNIK]);
    // In the Slav, on the way to the Botvinnik's 5.Bg5.
    const path = guidePath(index, 'black', uciLine('d4', 'd5', 'c4', 'c6', 'Nf3', 'Nf6', 'Nc3'));
    expect(goesThrough(path, 'botvinnik')).toBe(false);
    expect(leadsTo(index, path, 'botvinnik')).toBe(true);
    expect(guideStretch(path, 'botvinnik', 7)).toEqual({ from: firstGuidePly(path), to: 8 });
    expect(guideStretch(path, 'botvinnik', 0)).toEqual(guideStretch(path, 'botvinnik', 7));
  });

  it('tells each stretch of positions a guide has, until the board is past it', () => {
    const index = lessonIndex([...Object.values(FIXTURE_LESSONS), BOTVINNIK]);
    // 3.Nc3 leaves the Botvinnik, and 4.Nf3 gets to its position after 4.Nc3.
    const line = uciLine('d4', 'd5', 'c4', 'c6', 'Nc3', 'Nf6', 'Nf3');
    const path = guidePath(index, 'black', line);
    const first = guideStretch(path, 'botvinnik', 4);
    expect(first).toEqual({ from: firstGuidePly(path), to: 5 });
    expect(guideStretch(path, 'botvinnik', 5)).toEqual({ from: 7, to: 8 });
    const left = guidePath(index, 'black', line.slice(0, 6));
    expect(guideStretch(left, 'botvinnik', 4)).toEqual(first);
    expect(guideStretch(left, 'botvinnik', 6)).toBeUndefined();
  });

  it('holds for one the game has left since, which no longer names it', () => {
    const line = uciLine('e4', 'e5', 'Nf3', 'Nf6', 'Bc4', 'Nc6', 'Ng5');
    const path = guidePath(MEETING_INDEX, 'white', line);
    expect(leadsTo(MEETING_INDEX, path, 'boden-kieseritzky')).toBe(true);
    // Its line ends with 3...Nc6, where the Italian's goes on.
    const at = guideStretch(path, 'boden-kieseritzky', 6);
    expect(at).toEqual({ from: firstGuidePly(path), to: 7 });
    expect(guideStretch(path, 'boden-kieseritzky', line.length)).toBeUndefined();
  });

  it('ends where the game is back to pick an opening again', () => {
    const line = uciLine('e4', 'e5', 'Nf3', 'Nf6', 'Ng1', 'Ng8');
    const path = guidePath(MEETING_INDEX, 'white', line);
    expect(guideStretch(path, 'boden-kieseritzky', 4)).toEqual({
      from: firstGuidePly(path),
      to: 6,
    });
    expect(guideStretch(path, 'boden-kieseritzky', 6)).toBeUndefined();
  });
});

describe('lessonsFrom', () => {
  it('lists the lessons whose next move from the position leaves the square', () => {
    const start = keyAfter();
    expect(lessonsFrom(INDEX, 'black', start, 'e2')).toEqual(['caro-kann']);
    expect(lessonsFrom(INDEX, 'black', start, 'd2')).toEqual(['slav', 'anti-london']);
    expect(lessonsFrom(INDEX, 'black', keyAfter('d4', 'd5'), 'c1')).toEqual(['anti-london']);
    expect(lessonsFrom(INDEX, 'black', start, 'g1')).toEqual([]);
    expect(lessonsFrom(INDEX, 'white', start, 'd2')).toEqual(['london']);
  });
});

describe('openingsLesson', () => {
  it("lists the side's lessons' first moves in the index's order, and passes the checker", () => {
    const openings = openingsLesson(INDEX, 'black');
    expect(openings.side).toBe('black');
    expect(startMoves(openings)).toEqual(['e2e4', 'd2d4']);
    expect(checkLesson(openings)).toEqual([]);
    expect(startMoves(openingsLesson(INDEX, 'white'))).toEqual(['d2d4']);
  });

  it('is one lesson per side, so what is kept by lesson is found again', () => {
    expect(openingsLesson(INDEX, 'black')).toBe(openingsLesson(INDEX, 'black'));
  });

  it('lists the moves lessons share until a line picks one', () => {
    const { positions } = openingsLesson(INDEX, 'black');
    const ucis = (...sans: string[]) => positions[keyAfter(...sans)].moves.map(({ uci }) => uci);
    expect(ucis('d4')).toEqual(uciLine('d4', 'd5').slice(1));
    expect(ucis('d4', 'd5')).toEqual(['c2c4', 'c1f4', 'g1f3']);
    expect(positions[keyAfter('e4')]).toBeUndefined();
    expect(positions[keyAfter('d4', 'd5', 'c4')]).toBeUndefined();
  });

  it("books a learner's shared move a clean run goes on through", () => {
    const [d5] = openingsLesson(INDEX, 'black').positions[keyAfter('d4')].moves;
    expect(d5.book).toBe(true);
    const unpassable = {
      slav: { ...INDEX.slav, lines: [{ ...INDEX.slav.lines[0], lineEnds: [] }] },
      'anti-london': {
        ...INDEX['anti-london'],
        lines: INDEX['anti-london'].lines.map((line) => ({ ...line, lineEnds: [] })),
      },
    };
    const [unbooked] = openingsLesson(unpassable, 'black').positions[keyAfter('d4')].moves;
    expect(unbooked.book).toBeUndefined();
  });

  it('names each lesson a move leads to in its note, without crediting their sources', () => {
    const [, d4] = openingsLesson(INDEX, 'black').positions[keyAfter()].moves;
    expect(d4.notes).toEqual([{ text: 'Slav Defence' }, { text: 'Anti-London' }]);
  });

  it("credits the lessons' sources, a source two lessons share once", () => {
    const index = {
      ...INDEX,
      other: { ...INDEX.slav, sources: [study('Kampf'), study('Matkun')] },
    };
    expect(openingsLesson(index, 'black').sources).toEqual([
      study('Kampf'),
      study('Matkun'),
      study('Cold'),
    ]);
    // The other side's are another start's.
    expect(openingsLesson(index, 'white').sources).toEqual([study('Enjoyer')]);
  });
});

describe('variationLine', () => {
  it('opens a variation at its line, and none for an unknown one', () => {
    const slav = FIXTURE_INDEX.slav;
    expect(variationLine(slav, 'semi-slav')).toBe(
      slav.variations.find(({ id }) => id === 'semi-slav')!.moves,
    );
    expect(variationLine(slav, 'nope')).toBeUndefined();
    expect(variationLine(slav)).toBeUndefined();
  });
});

describe('variationHref', () => {
  it('opens a lesson at a variation, or at its start without one', () => {
    expect(variationHref('caro-kann', 'advance-variation')).toEqual({
      pathname: '/lesson/caro-kann',
      params: { variation: 'advance-variation' },
    });
    expect(variationHref('caro-kann')).toEqual({ pathname: '/lesson/caro-kann', params: {} });
  });
});
