/**
 * The line ends a lesson file keeps no entry for. The importer writes no
 * entry for a line's last position, so a position ends a line when one of
 * the guide's moves leads there and the file doesn't hold it. Knowing that
 * by the position alone, however the board got there (a transposition, or
 * a row of Stockfish's), means replaying every guide move: for the largest
 * lesson, about 0.75 s without a JIT, as on Android. So the lesson screen
 * replays them in short slices once a lesson opens (`walkImpliedEnds`), and
 * `impliedEnds` finishes whatever is left the moment it is asked.
 */
import { parseUci } from 'chessops/util';

import { parsePosition, positionKey } from '@/game/replay';

import type { Lesson, PositionKey, VariationId } from './lesson';

/**
 * Each line end the file keeps no entry for, with the variations of the
 * entries whose guide moves lead there. Six shipped ends are reached from
 * two variations, like the Slav's after 1.d4 d5 2.c4 c6 3.Nc3 Nf6 4.e3 e6,
 * from the Slav and the Semi-Slav.
 */
export type ImpliedEnds = ReadonlyMap<PositionKey, readonly VariationId[]>;

/** A lesson's ends found so far, and the walk that finds the rest until it is done. */
interface Walk {
  readonly ends: Map<PositionKey, VariationId[]>;
  rest?: Generator<void>;
}

/**
 * Each lesson's walk: a lesson never changes, so it is walked once. The one
 * the board plays with the learner's saved set-ups written in is another
 * object, walked anew when they change.
 */
const walks = new WeakMap<Lesson, Walk>();

/**
 * Gives `lesson`, which is `like` but for positions a game passed before it
 * (`withPast` in ./guides.ts), the line ends of `like`: those positions lead
 * elsewhere, so a walk from the start would miss lines, and one walk does for both.
 */
export function shareImpliedEnds(lesson: Lesson, like: Lesson) {
  walks.set(lesson, walkOf(like));
}

/** `lesson`'s walk, begun or not. */
function walkOf(lesson: Lesson): Walk {
  let walk = walks.get(lesson);
  if (!walk) {
    const ends = new Map<PositionKey, VariationId[]>();
    walks.set(lesson, (walk = { ends, rest: walkGuide(lesson, ends) }));
  }
  return walk;
}

/** Every line end `lesson`'s file keeps no entry for, replaying what is left of the walk now. */
export function impliedEnds(lesson: Lesson): ImpliedEnds {
  walkImpliedEnds(lesson, () => true);
  return walks.get(lesson)!.ends;
}

/**
 * Whether the guide knows `key`: the file keeps an entry for it, or a guide
 * move ends a line there (`impliedEnds`).
 */
export const guideKnows = (lesson: Lesson, key: PositionKey) =>
  key in lesson.positions || impliedEnds(lesson).has(key);

/**
 * Replays `lesson`'s guide moves for `impliedEnds` while `more` says so, so
 * a later read finds them done. Says whether any are left.
 */
export function walkImpliedEnds(lesson: Lesson, more: () => boolean): boolean {
  const walk = walkOf(lesson);
  while (walk.rest && more()) {
    // Done, the walk lets go of what it held.
    if (walk.rest.next().done) walk.rest = undefined;
  }
  return walk.rest !== undefined;
}

/**
 * Walks the guide from its start, a position per step, adding each line end
 * it meets to `ends`; check.ts proves every entry reachable from the start,
 * so it meets every guide move.
 */
function* walkGuide(lesson: Lesson, ends: Map<PositionKey, VariationId[]>): Generator<void> {
  const start = parsePosition(lesson.start)!;
  const visited = new Set<PositionKey>();
  const toVisit = [[positionKey(start), start] as const];
  for (let step = toVisit.pop(); step; step = toVisit.pop()) {
    const [key, pos] = step;
    if (visited.has(key)) continue;
    visited.add(key);
    const entry = lesson.positions[key];
    // A shipped lesson's moves are checked (check.ts), so this skips playMove's checks.
    for (const { uci } of entry?.moves ?? []) {
      const after = pos.clone();
      after.play(parseUci(uci)!);
      const next = positionKey(after);
      if (next in lesson.positions) {
        if (!visited.has(next)) toVisit.push([next, after]);
      } else {
        const reached = ends.get(next);
        if (!reached) ends.set(next, [entry.variation]);
        else if (!reached.includes(entry.variation)) reached.push(entry.variation);
      }
    }
    yield;
  }
}
