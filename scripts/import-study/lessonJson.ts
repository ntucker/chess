import type { Lesson, LessonMove } from '@/lesson/lesson';

/** `lesson` as JSON with one position per line, so a rerun's diff shows only the positions that changed. */
export function lessonJson({ positions, ...rest }: Lesson): string {
  const lines = Object.entries(positions).map(
    ([key, entry]) =>
      `${JSON.stringify(key)}:${JSON.stringify({ ...entry, moves: entry.moves.map(countsLast) })}`,
  );
  // The fields before `positions`, without the closing brace.
  const head = JSON.stringify(rest).slice(0, -1);
  return `${head},"positions":{\n${lines.join(',\n')}\n}}\n`;
}

/** `move` with its counts last, where an import puts them, so a note written into the finished file lands where the next import writes it. */
const countsLast = ({ games, estimate, ...move }: LessonMove): LessonMove => ({
  ...move,
  games,
  estimate,
});
