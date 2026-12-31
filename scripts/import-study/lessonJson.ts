import type { FacingPart } from '@/lesson/facingPart';
import { mapMoves, type Lesson, type LessonMove } from '@/lesson/lesson';
import type { SharedGuides } from '@/lesson/shared';

/** `lesson` as JSON with one position per line, so a rerun's diff shows only the positions that changed. */
export function lessonJson(lesson: Lesson): string {
  const { positions: _, ...rest } = lesson;
  return `${withLines(rest, { positions: mapMoves(lesson, countsLast) })}\n`;
}

/** A side's shared file as JSON, with one position per line as in `lessonJson`. */
export const sharedJson = (shared: SharedGuides): string =>
  `${entryLines(shared, ({ positions, lineEnds, ...rest }) => withLines(rest, { positions, lineEnds }))}\n`;

/** What a lesson says to the other side as JSON, with one position per line as in `lessonJson`. */
export const facingJson = ({ positions, ...rest }: FacingPart): string =>
  `${withLines(rest, { positions })}\n`;

/** `fields` as a JSON object on one line, followed by each of `records` with an entry per line. */
function withLines(
  fields: object,
  records: Readonly<Record<string, Readonly<Record<string, object>>>>,
): string {
  // The fields without the closing brace.
  const head = JSON.stringify(fields).slice(0, -1);
  const parts = Object.entries(records).map(([name, record]) => `"${name}":${entryLines(record)}`);
  return `${[head, ...parts].join(',')}}`;
}

/** `record` as a JSON object with an entry per line, each value written by `json`. */
function entryLines<Value>(
  record: Readonly<Record<string, Value>>,
  json: (value: Value) => string = JSON.stringify,
): string {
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
