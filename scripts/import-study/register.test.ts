import { describe, expect, it } from '@jest/globals';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { COLORS } from '@/game/replay';
import { facingParts } from '@/lesson/facingPart';
import { SAMPLE } from '@/lesson/lesson.fixture';
import { lessonIndex } from '@/lesson/openings';
import { sharedGuides } from '@/lesson/shared';
import { LESSONS } from '@/resources/lesson';

import { derive, indexedWith, registered, writeDerived } from './register';

const tempFile = (name: string) => join(mkdtempSync(join(tmpdir(), 'register-')), name);

describe('registered', () => {
  /** Both registries with the lessons `ids`. */
  const registries = (...ids: string[]) =>
    ['LESSONS', 'FACING: Record<LessonId, FileImport>']
      .map((name, n) => {
        const entries = ids.map((id) => {
          const key = id.includes('-') ? `'${id}'` : id;
          return `  ${key}: () => import('@/assets/lessons/${n ? 'facing/' : ''}${id}.lesson'),\n`;
        });
        return `export const ${name} = {\n${entries.join('')}};\n`;
      })
      .join('');

  it('adds a lesson to LESSONS and FACING once, quoting its key only when Prettier would', () => {
    let source = registries('a');
    for (const id of ['b', 'c-d', 'b', 'c-d']) source = registered(source, id);
    expect(source).toBe(registries('a', 'b', 'c-d'));
  });

  it("adds a lesson with another object's key", () => {
    const shared = "export const SHARED = {\n  white: () => import('w'),\n};\n";
    const added = registered(shared + registries(), 'white');
    expect(added).toBe(shared + registries('white'));
    expect(registered(added, 'white')).toBe(added);
  });

  it('finds every lesson already in the formatted registry', () => {
    const source = readFileSync(join(__dirname, '../../src/resources/lesson.ts'), 'utf8');
    expect(Object.keys(LESSONS).reduce(registered, source)).toBe(source);
  });

  it('refuses a file without the registry', () => {
    expect(() => registered('export const OTHER = {};\n', 'b')).toThrow('Could not find LESSONS');
    expect(() => registered('export const LESSONS = {\n};\n', 'b')).toThrow(
      'Could not find FACING',
    );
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
      expect(JSON.parse(shared)).toEqual(sharedGuides([other, SAMPLE], side));
    }
    for (const [id, part] of Object.entries(facingParts([other, SAMPLE], index))) {
      const facing = readFileSync(join(dirname(file), 'facing', `${id}.lesson`), 'utf8');
      expect(JSON.parse(facing)).toEqual(JSON.parse(JSON.stringify(part)));
    }
  });
});
