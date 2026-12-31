import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { type Color, COLORS } from '@/game/replay';
import { type FacingParts, facingParts } from '@/lesson/facingPart';
import { readLesson, type Lesson } from '@/lesson/lesson';
import { type LessonIndex, lessonIndex } from '@/lesson/openings';
import { sharedGuides, type SharedGuides } from '@/lesson/shared';

import { facingJson, sharedJson } from './lessonJson';

/** The registries of src/resources/lesson.ts with a file for each lesson, and the folder of assets/lessons it is in. */
const REGISTRIES = { LESSONS: '', FACING: 'facing/' };

/**
 * `source` (src/resources/lesson.ts) with lesson `id` in its `LESSONS` and `FACING`
 * registries, added unless it is there; throws when it lacks one, before
 * the importer writes anything. Writes and finds the key as Prettier formats
 * it: quoted only when it isn't an identifier.
 */
export function registered(source: string, id: string): string {
  const key = /^[A-Za-z_$][\w$]*$/.test(id) ? id : `'${id}'`;
  return Object.entries(REGISTRIES).reduce((before, [name, folder]) => {
    const start = new RegExp(`export const ${name}\\b.* = \\{\\n(?:.*\\n)*?(?=\\};)`);
    const [registry] = start.exec(before) ?? [];
    if (!registry) throw new Error(`Could not find ${name} in the lesson registry`);
    if (registry.includes(`\n  ${key}:`)) return before;
    const entry = `  ${key}: () => import('@/assets/lessons/${folder}${id}.lesson'),\n`;
    return before.replace(registry, () => registry + entry);
  }, source);
}

/** The lesson in the file `path` (JSON), checked as `readLesson` checks it. */
export const readLessonFile = (path: string) => readLesson(JSON.parse(readFileSync(path, 'utf8')));

/** The ids the lesson index `file` (assets/lessons/index.json) lists, in its order. */
const indexedIds = (file: string): string[] =>
  existsSync(file) ? Object.keys(JSON.parse(readFileSync(file, 'utf8'))) : [];

/** Lesson `id`, read from its file beside the lesson index `file`. */
const readIndexed = (file: string, id: string) =>
  readLessonFile(join(dirname(file), `${id}.lesson`));

/** The lessons the lesson index `file` lists, in its order, read from the files beside it. */
export const indexedLessons = (file: string) => indexedIds(file).map((id) => readIndexed(file, id));

/**
 * The lessons the lesson index `file` lists, with `lesson` in place of its
 * file or added at the end: indexing them rewrites every entry, since one
 * lesson's first moves can change which moves pick another of its side.
 */
export function indexedWith(file: string, lesson: Lesson): Lesson[] {
  const ids = [...new Set([...indexedIds(file), lesson.id])];
  return ids.map((id) => (id === lesson.id ? lesson : readIndexed(file, id)));
}

/** What the app reads beside the lesson files, worked out from all of them. */
export interface Derived {
  readonly index: LessonIndex;
  /** Each side's shared file. */
  readonly shared: Readonly<Record<Color, SharedGuides>>;
  /** What each lesson says to the other side. */
  readonly facing: FacingParts;
}

/** What `lessons`, all of them, give; throws where `lessonIndex` does. */
export function derive(lessons: readonly Lesson[]): Derived {
  const index = lessonIndex(lessons);
  return {
    index,
    shared: {
      white: sharedGuides(lessons, 'white'),
      black: sharedGuides(lessons, 'black'),
    },
    facing: facingParts(lessons, index),
  };
}

/**
 * Writes the lesson index `file`, one lesson a line, and in the folders beside it each side's
 * `shared` file and each lesson's `facing` one.
 */
export function writeDerived(file: string, { index, shared, facing }: Derived) {
  const lines = Object.entries(index).map(
    ([id, entry]) => `  ${JSON.stringify(id)}: ${JSON.stringify(entry)}`,
  );
  writeFileSync(file, `{\n${lines.join(',\n')}\n}\n`);
  const folder = (name: string) => {
    const path = join(dirname(file), name);
    mkdirSync(path, { recursive: true });
    return path;
  };
  const sharedFolder = folder('shared');
  for (const side of COLORS)
    writeFileSync(join(sharedFolder, `${side}.lesson`), sharedJson(shared[side]));
  const facingFolder = folder('facing');
  for (const [id, part] of Object.entries(facing))
    writeFileSync(join(facingFolder, `${id}.lesson`), facingJson(part));
}

/** Writes what the lesson index `file`'s lessons give (`derive`), as their files are now. */
export const rederive = (file: string) => writeDerived(file, derive(indexedLessons(file)));
