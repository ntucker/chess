/**
 * What the guides of a side say of the positions more than one of them has
 * moves for, and of those where the opening is picked
 * (assets/lessons/<side>.guides, docs/plans/shared-guides.md): one small file
 * a side, so a position can show every guide's moves without loading their
 * lessons. Derived from the lesson files, which stay what the importer writes
 * and checks.
 */
import type { Color } from '@/game/replay';
import { playUnchecked, positionKey, readPositionKey } from '@/game/replay';
import { positionHash } from '@/progress/progress';

import { cleanLineEnds } from './cleanRun';
import type { Lesson, LessonMove, LessonPosition, PositionKey, Uci } from './lesson';
import { type LessonIndex, lessonsHaving, openingsLesson } from './openings';
import { isDrawn } from './otherOrder';

/** A side's shared file: what each of its lessons says of the shared positions, by lesson id. */
export type SharedGuides = Readonly<Record<string, SharedGuide>>;

/** What one lesson says of its side's shared positions. */
export interface SharedGuide {
  /** Its entry at each it has one for, as in the lesson (`Lesson.positions`). */
  readonly positions: Readonly<Record<PositionKey, LessonPosition>>;
  /**
   * The `positionHash` of every line end a clean Practice run can reach past
   * each move of `positions` (`cleanLineEnds`), sorted: what a row needs to be
   * passed, and the opponent to steer to a line not passed.
   */
  readonly lineEnds: Readonly<Record<PositionKey, Readonly<Record<Uci, readonly string[]>>>>;
  /**
   * Its moves with a drawn note into a shared position from one that isn't,
   * by the position they are played in: the note holds after another order too
   * (./otherOrder.ts). Example: the Bishop's System draws 3.Nc3 after 1.e4 e5
   * 2.Bc4 Nc6, a position of its own, and 2.Nc3 Nc6 3.Bc4 gets there too.
   */
  readonly leadIns: Readonly<Record<PositionKey, readonly LessonMove[]>>;
}

/** The shared file of `side`'s lessons among `lessons`, which `index` is the index of. */
export function sharedGuides(
  lessons: readonly Lesson[],
  index: LessonIndex,
  side: Color,
): SharedGuides {
  const ofSide = lessons.filter((lesson) => lesson.side === side);
  const several = [...lessonsHaving(ofSide)].filter(([, having]) => having.length > 1);
  const picking = Object.keys(openingsLesson(index, side).positions);
  const shared = new Set([...several.map(([key]) => key), ...picking]);
  return Object.fromEntries(ofSide.map((lesson) => [lesson.id, sharedGuide(lesson, shared)]));
}

/** What `lesson` says of the positions `shared`, in the order of its file. */
function sharedGuide(lesson: Lesson, shared: ReadonlySet<PositionKey>): SharedGuide {
  const entries = Object.entries(lesson.positions);
  const here = entries.filter(([key]) => shared.has(key));
  const leadIns = entries.flatMap(([key, { moves }]) => {
    if (shared.has(key)) return [];
    const into = moves.filter(
      ({ uci, notes }) => notes?.some(isDrawn) && shared.has(keyAfter(key, uci)),
    );
    return into.length ? [[key, into] as const] : [];
  });
  return {
    positions: Object.fromEntries(here),
    lineEnds: Object.fromEntries(
      here.map(([key, { moves }]) => [key, endsPast(lesson, key, moves)]),
    ),
    leadIns: Object.fromEntries(leadIns),
  };
}

/** `SharedGuide.lineEnds` at `key`, where `lesson` has `moves`. */
const endsPast = (lesson: Lesson, key: PositionKey, moves: readonly LessonMove[]) =>
  Object.fromEntries(
    moves.map(({ uci }) => [
      uci,
      cleanLineEnds(lesson, keyAfter(key, uci)).map(positionHash).sort(),
    ]),
  );

/** The position the guide move `uci` leads to from `key`. */
const keyAfter = (key: PositionKey, uci: Uci) =>
  positionKey(playUnchecked(readPositionKey(key)!, uci));
