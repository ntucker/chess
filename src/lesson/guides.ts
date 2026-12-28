/**
 * A game that goes through more than one lesson's guide (`guidesOf` in
 * ./openings.ts): what each of its positions and moves is in the guide the
 * game was in there. Example: 1.e4 e5 2.Nf3 Nf6 3.Bc4 Nc6 4.Ng5 plays 3.Bc4
 * in the Boden-Kieseritzky, whose book move it is, and 4.Ng5 in the Italian.
 */
import type { BookLabels } from '@/analysis/quality';

import { type LinePlace, linePlace } from './cleanRun';
import { uniqueSources } from './credits';
import { shareImpliedEnds } from './impliedEnds';
import type { Lesson, PositionKey, Uci } from './lesson';
import { guideAt, guideIndexAt, isOpenings, sameLine } from './openings';
import { bookLabel, guideMove, lineKeys } from './select';

/** A guide a game goes through (`GuideStretch`), loaded: the lesson, from the position after its first `ply` moves on. */
export interface LessonStretch {
  readonly lesson: Lesson;
  readonly ply: number;
}

/**
 * The lesson of `guides[at]` with what the guides `line` was in before it say
 * of the positions it passed there, so what the screen says of the moves
 * that led here (the note on the last one, a trap they fell into) goes on
 * past the change of guide, with that guide's credits. The lesson itself where
 * the game was in no guide before, and the same object as the last asked for
 * of that lesson while the moves before it stay, since what is worked out of a
 * lesson is kept by lesson.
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
  const left = past.flatMap((guide) => (isOpenings(guide.lesson) ? [] : guide.lesson.sources));
  const joined = {
    ...lesson,
    positions: withPositions(lesson, past, moves),
    sources: uniqueSources([...lesson.sources, ...left]),
  };
  shareImpliedEnds(joined, lesson);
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

/**
 * `lesson`'s positions, with what the guides of `past` say of those `moves`
 * pass before their last: each it doesn't have, and in one it has, the move
 * played there if it doesn't have that. A game can get back to one it has
 * (3.Nf3 Ng8 4.Ng1 Nf6) and goes on by this guide there, so its own moves come
 * first and a move added is not book.
 */
function withPositions(lesson: Lesson, past: readonly LessonStretch[], moves: readonly Uci[]) {
  const passed = lineKeys(moves).slice(0, moves.length);
  const positions = { ...lesson.positions };
  // A position this guide doesn't have is in none of its lines: the opening itself, as the start is.
  const opening = lesson.positions[passed[0]].variation;
  for (const [n, key] of passed.entries()) {
    const guide = guideAt(past, n)?.lesson;
    if (!guide?.positions[key]) continue;
    const own = positions[key];
    const played = guideMove(guide, key, moves[n]);
    if (!own) positions[key] = { ...guide.positions[key], variation: opening };
    else if (played && !own.moves.some(({ uci }) => uci === played.uci))
      positions[key] = { ...own, moves: [...own.moves, { ...played, book: undefined }] };
  }
  return positions;
}

/**
 * Each move of `line`'s `bookLabel` in the one of `guides` it was played in,
 * undefined where it isn't a book move; `keys` are its positions'
 * (`lineKeys`), where the caller has them.
 */
export function bookMoves(
  guides: readonly LessonStretch[],
  line: readonly Uci[],
  keys: readonly PositionKey[] = lineKeys(line),
): BookLabels {
  return line.map((uci, n) => {
    const guide = guideAt(guides, n);
    return guide && bookLabel(guideMove(guide.lesson, keys[n], uci));
  });
}

/** Where a position stands in a lesson, named by its id. */
export interface PlaceIn {
  readonly lesson: string;
  readonly place: LinePlace;
}

/**
 * Where the position shown stands in each guide it is a position of: the one
 * the game is in there, and, where that begins there, the one before, whose
 * line ends there if its own move led to it.
 */
export function placesIn(
  guides: readonly LessonStretch[],
  line: readonly Uci[],
  { ply, keys }: { readonly ply: number; readonly keys: readonly PositionKey[] },
): PlaceIn[] {
  const at = guideIndexAt(guides, ply);
  if (at === -1) return [];
  const { lesson, ply: from } = guides[at];
  const ended = from === ply ? endedInto(guides, at, line, keys) : undefined;
  return [
    { lesson: lesson.id, place: linePlace(lesson, keys[ply]) },
    ...(ended ? [{ lesson: ended.id, place: 'end' as const }] : []),
  ];
}

/**
 * The lesson before `guides[at]`'s, where the game played its line to the end
 * and goes on in that one: its own move led there. None where the game left it,
 * or was in the openings before, which no line of ends.
 */
export function endedInto(
  guides: readonly LessonStretch[],
  at: number,
  line: readonly Uci[],
  keys: readonly PositionKey[],
): Lesson | undefined {
  const before = guides[at - 1]?.lesson;
  const { ply } = guides[at];
  return before && !isOpenings(before) && guideMove(before, keys[ply - 1], line[ply - 1])
    ? before
    : undefined;
}
