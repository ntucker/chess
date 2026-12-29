import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { type Color, COLORS } from '@/game/replay';
import { readLesson, type Lesson } from '@/lesson/lesson';
import { type LessonIndex, lessonIndex } from '@/lesson/openings';
import { sharedGuides, type SharedGuides } from '@/lesson/shared';

import { sharedJson } from './lessonJson';

/**
 * `source` (src/resources/lesson.ts) with lesson `id` in its `LESSONS`
 * registry, added unless it is there; throws when it has no registry, before
 * the importer writes anything. Writes and finds the key as Prettier formats
 * it: quoted only when it isn't an identifier.
 */
export function registered(source: string, id: string): string {
  const key = /^[A-Za-z_$][\w$]*$/.test(id) ? id : `'${id}'`;
  const [registry] = /export const LESSONS = \{\n(?:.*\n)*?(?=\};)/.exec(source) ?? [];
  if (!registry) throw new Error('Could not find LESSONS in the lesson registry');
  if (registry.includes(`\n  ${key}:`)) return source;
  const entry = `  ${key}: () => import('@/assets/lessons/${id}.lesson'),\n`;
  return source.replace(registry, () => registry + entry);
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
}

/** What `lessons`, all of them, give; throws where `lessonIndex` does. */
export function derive(lessons: readonly Lesson[]): Derived {
  const index = lessonIndex(lessons);
  return {
    index,
    shared: {
      white: sharedGuides(lessons, index, 'white'),
      black: sharedGuides(lessons, index, 'black'),
    },
  };
}

/** Writes the lesson index `file`, one lesson a line, and each side's shared file in the folder `shared` beside it. */
export function writeDerived(file: string, { index, shared }: Derived) {
  const lines = Object.entries(index).map(
    ([id, entry]) => `  ${JSON.stringify(id)}: ${JSON.stringify(entry)}`,
  );
  writeFileSync(file, `{\n${lines.join(',\n')}\n}\n`);
  const folder = join(dirname(file), 'shared');
  mkdirSync(folder, { recursive: true });
  for (const side of COLORS)
    writeFileSync(join(folder, `${side}.lesson`), sharedJson(shared[side]));
}

/** Writes what the lesson index `file`'s lessons give (`derive`), as their files are now. */
export const rederive = (file: string) => writeDerived(file, derive(indexedLessons(file)));
