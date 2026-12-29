import type { Lesson, LessonMove } from '@/lesson/lesson';
import type { SharedGuides } from '@/lesson/shared';

/** `lesson` as JSON with one position per line, so a rerun's diff shows only the positions that changed. */
export function lessonJson({ positions, ...rest }: Lesson): string {
  // The fields before `positions`, without the closing brace.
  const head = JSON.stringify(rest).slice(0, -1);
  const written = Object.fromEntries(
    Object.entries(positions).map(([key, entry]) => [
      key,
      { ...entry, moves: entry.moves.map(countsLast) },
    ]),
  );
  return `${head},"positions":${entryLines(written)}}\n`;
}

/** A side's shared file as JSON, with one position per line as in `lessonJson`. */
export const sharedJson = (shared: SharedGuides): string =>
  `${entryLines(shared, (guide) => entryLines(guide, (part) => entryLines(part)))}\n`;

/** `record` as a JSON object with an entry per line, each value written by `json`. */
function entryLines(record: object, json: (value: object) => string = JSON.stringify): string {
  const lines = Object.entries(record).map(
    ([key, value]) => `${JSON.stringify(key)}:${json(value)}`,
  );
  return lines.length ? `{\n${lines.join(',\n')}\n}` : '{}';
}

/** `move` with its counts last, where an import puts them, so a note written into the finished file lands where the next import writes it. */
const countsLast = ({ games, estimate, ...move }: LessonMove): LessonMove => ({
  ...move,
  games,
  estimate,
});
