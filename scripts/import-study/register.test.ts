import { describe, expect, it } from '@jest/globals';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { COLORS } from '@/game/replay';
import { SAMPLE } from '@/lesson/lesson.fixture';
import { lessonIndex } from '@/lesson/openings';
import { sharedGuides } from '@/lesson/shared';
import { LESSONS } from '@/resources/lesson';

import { derive, indexedWith, registered, writeDerived } from './register';

const tempFile = (name: string) => join(mkdtempSync(join(tmpdir(), 'register-')), name);

describe('registered', () => {
  it('adds a lesson to LESSONS once, quoting its key only when Prettier would', () => {
    let source = "export const LESSONS = {\n  a: () => import('@/assets/lessons/a.lesson'),\n};\n";
    for (const id of ['b', 'c-d', 'b', 'c-d']) source = registered(source, id);
    expect(source).toBe(
      "export const LESSONS = {\n  a: () => import('@/assets/lessons/a.lesson'),\n  b: () => import('@/assets/lessons/b.lesson'),\n  'c-d': () => import('@/assets/lessons/c-d.lesson'),\n};\n",
    );
  });

  it("adds a lesson with another object's key", () => {
    const shared = "export const SHARED = {\n  white: () => import('w'),\n};\n";
    const lessons = 'export const LESSONS = {\n};\n';
    const added = registered(shared + lessons, 'white');
    expect(added).toBe(
      `${shared}export const LESSONS = {\n  white: () => import('@/assets/lessons/white.lesson'),\n};\n`,
    );
    expect(registered(added, 'white')).toBe(added);
  });

  it('finds every lesson already in the formatted registry', () => {
    const source = readFileSync(join(__dirname, '../../src/resources/lesson.ts'), 'utf8');
    expect(Object.keys(LESSONS).reduce(registered, source)).toBe(source);
  });

  it('refuses a file without the registry', () => {
    expect(() => registered('export const OTHER = {};\n', 'b')).toThrow('Could not find LESSONS');
  });
});

describe('indexedWith and writeDerived', () => {
  it('adds the lesson to those its index lists, read from their files beside it', () => {
    const file = tempFile('index.json');
    // White's lesson on the same moves, its own moves booked so they pick it.
    const positions = Object.fromEntries(
      Object.entries(SAMPLE.positions).map(([key, here]) => [
        key,
        { ...here, moves: here.moves.map((move) => ({ ...move, book: true })) },
      ]),
    );
    // Without counts, as `--no-popularity` leaves it.
    const { popularity: _, ...uncounted } = SAMPLE;
    const other = {
      ...uncounted,
      id: 'other',
      title: 'Other',
      side: 'white' as const,
      positions,
    };
    writeFileSync(join(dirname(file), 'other.lesson'), JSON.stringify(other));
    writeFileSync(file, JSON.stringify({ other: {} }));
    writeDerived(file, derive(indexedWith(file, SAMPLE)));
    // Indexed again, it takes the lesson's place rather than adding it twice.
    expect(indexedWith(file, SAMPLE)).toEqual([other, SAMPLE]);
    const index = lessonIndex([other, SAMPLE]);
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual(index);
    for (const side of COLORS) {
      const shared = readFileSync(join(dirname(file), 'shared', `${side}.lesson`), 'utf8');
      expect(JSON.parse(shared)).toEqual(sharedGuides([other, SAMPLE], index, side));
    }
  });
});
