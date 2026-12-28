/**
 * A game that goes through more than one lesson's guide (`guidesOf` in
 * ./openings.ts): what each of its positions and moves is in the guide the
 * game was in there. Example: 1.e4 e5 2.Nf3 Nf6 3.Bc4 Nc6 4.Ng5 plays 3.Bc4
 * in the Boden-Kieseritzky, whose book move it is, and 4.Ng5 in the Italian.
 */
import type { BookLabels } from '@/analysis/quality';

import type { Lesson, PositionKey, Uci } from './lesson';
import { guideAt, sameLine } from './openings';
import { bookLabel, guideMove, lineKeys } from './select';

/** A guide a game goes through (`GuideStretch`), loaded: the lesson, from the position after its first `ply` moves on. */
export interface LessonStretch {
  readonly lesson: Lesson;
  readonly ply: number;
}

/**
 * The lesson of `guides[at]` with each position `line` passed before it as
 * the guide it was in there has it, so what the screen says of the moves
 * that led here (the note on the last one, a trap they fell into) goes on
 * past the change of guide. The lesson itself where the game was in no guide
 * before, and the same object as the last asked for of that lesson while the
 * moves before it stay, since what is worked out of a lesson is kept by lesson.
 */
export function withPast(
  guides: readonly LessonStretch[],
  at: number,
  line: readonly Uci[],
): Lesson {
  const { lesson, ply } = guides[at];
  const past = guides.slice(0, at);
  if (!past.length) return lesson;
  const moves = line.slice(0, ply);
  const last = lastWithPast.get(lesson);
  if (last && sameLine(last.moves, moves) && sameGuides(last.past, past)) return last.lesson;
  const joined = { ...lesson, positions: withPositions(lesson, past, moves) };
  lastWithPast.set(lesson, { past, moves, lesson: joined });
  return joined;
}
const lastWithPast = new WeakMap<
  Lesson,
  {
    readonly past: readonly LessonStretch[];
    readonly moves: readonly Uci[];
    readonly lesson: Lesson;
  }
>();

const sameGuides = (a: readonly LessonStretch[], b: readonly LessonStretch[]) =>
  a.length === b.length &&
  a.every(({ lesson, ply }, n) => lesson === b[n].lesson && ply === b[n].ply);

/** `lesson`'s positions, with those `moves` pass before their last from the guides of `past`. */
function withPositions(lesson: Lesson, past: readonly LessonStretch[], moves: readonly Uci[]) {
  const passed = lineKeys(moves).slice(0, moves.length);
  const positions = { ...lesson.positions };
  // A position this guide doesn't have is in none of its lines: the opening itself, as the start is.
  const opening = lesson.positions[passed[0]].variation;
  for (const [n, key] of passed.entries()) {
    const entry = guideAt(past, n)?.lesson.positions[key];
    if (entry) positions[key] = { ...entry, variation: positions[key]?.variation ?? opening };
  }
  return positions;
}

/** `bookMoves` of a `line` through `guides`: each move's label in the guide it was played in. */
export function bookAlong(
  guides: readonly LessonStretch[],
  line: readonly Uci[],
  keys: readonly PositionKey[] = lineKeys(line),
): BookLabels {
  return line.map((uci, n) => {
    const guide = guideAt(guides, n);
    return guide && bookLabel(guideMove(guide.lesson, keys[n], uci));
  });
}

/**
 * The lesson before `guides[at]`'s whose line ends at the position shown:
 * its guide's move led there, where the game goes on in the next guide. So
 * the position earns its mark in both. None elsewhere, or where the move that
 * led there isn't that guide's.
 */
export function lineEndedIn(
  guides: readonly LessonStretch[],
  at: number,
  line: readonly Uci[],
  { ply, keys }: { readonly ply: number; readonly keys: readonly PositionKey[] },
): string | undefined {
  if (at === 0 || ply !== guides[at].ply) return undefined;
  const { lesson } = guides[at - 1];
  return guideMove(lesson, keys[ply - 1], line[ply - 1]) && lesson.id;
}
