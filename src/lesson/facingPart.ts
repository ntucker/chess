/**
 * What a lesson says to a learner of the other side (assets/lessons/facing/<id>.lesson): the
 * Anti-London's part is what someone playing the London reads of it (./facing.ts). One small file a
 * lesson, since a whole one is megabytes. Derived from the lesson files, which stay what the
 * importer writes and checks.
 */
import { type Color, keyPast, keyTurn, opposite } from '@/game/replay';

import type { GuidePages, Lesson, LessonPosition, PositionKey, Uci } from './lesson';
import { namesMistake } from './mistakes';
import { type LessonIndex, openingsLesson } from './openings';
import { mostPlayedFirst } from './share';
import { withLines } from './shared';

/** One lesson's part, as the other side reads it: its `positions` are the lesson's, without counts and set-ups. */
export interface FacingPart extends GuidePages {
  readonly facing: true;
}

/** Each lesson's part, by its id. */
export type FacingParts = Readonly<Record<string, FacingPart>>;

/**
 * How many more plies a part goes on after a move of the reader's that no guide of theirs has, so
 * the reader sees what it runs into without every line of the lesson's: the answer to it and their
 * moves then, each with its answer, as any move of theirs has.
 */
const PLIES_OFF_GUIDE = 2;

/** The parts of `lessons`, all of them, which `index` indexes. */
export function facingParts(lessons: readonly Lesson[], index: LessonIndex): FacingParts {
  const readers = {
    white: readerOf(index, lessons, 'white'),
    black: readerOf(index, lessons, 'black'),
  };
  return Object.fromEntries(
    lessons.map((lesson) => [lesson.id, facingPart(lesson, readers[opposite(lesson.side)])]),
  );
}

/** What a learner of one side has guides for. */
interface Reader {
  /** The moves their guides have at each position. */
  readonly moves: ReadonlyMap<PositionKey, ReadonlySet<Uci>>;
  /** Whether they pick an opening at `key`. */
  readonly picksAt: (key: PositionKey) => boolean;
}

function readerOf(index: LessonIndex, lessons: readonly Lesson[], side: Color): Reader {
  const moves = new Map<PositionKey, Set<Uci>>();
  for (const { positions } of lessons.filter((lesson) => lesson.side === side))
    for (const [key, entry] of Object.entries(positions)) {
      const here = moves.get(key) ?? new Set();
      entry.moves.forEach(({ uci }) => here.add(uci));
      if (here.size) moves.set(key, here);
    }
  const picked = openingsLesson(index, side).positions;
  return { moves, picksAt: (key) => key in picked };
}

function facingPart(lesson: Lesson, reader: Reader): FacingPart {
  const { id, title, side, variations } = lesson;
  const read = positionsRead(lesson, reader);
  // In the order of the lesson's file.
  const keys = Object.keys(lesson.positions).filter((key) => read.has(key));
  return {
    id,
    title,
    side,
    facing: true,
    variations,
    positions: Object.fromEntries(keys.map((key) => [key, readEntry(lesson, key)])),
  };
}

/**
 * The positions of `lesson` that a game of the `reader`'s gets to: those their guides have moves at
 * too, and all that the lesson goes on with from there, past their guides' end, but after a move of
 * theirs that their guides have others for (`PLIES_OFF_GUIDE`). Of a position where they are still
 * picking an opening, only itself and what follows their moves so, or a part would hold most of its lesson.
 */
function positionsRead({ positions, side }: Lesson, reader: Reader): ReadonlySet<PositionKey> {
  /** How many plies it goes on for from each position. */
  const goesOnFor = new Map<PositionKey, number>();
  const queue = Object.keys(positions)
    .filter((key) => positions[key].moves.length && reader.moves.has(key))
    .map((key) => ({ key, plies: reader.picksAt(key) ? 0 : Infinity }));
  for (let at = queue.pop(); at; at = queue.pop()) {
    const { key, plies } = at;
    if (!(key in positions) || plies <= (goesOnFor.get(key) ?? -1)) continue;
    goesOnFor.set(key, plies);
    const readersTurn = keyTurn(key) !== side;
    const known = reader.moves.get(key);
    for (const { uci, notes } of positions[key].moves) {
      const left = readersTurn && known && !known.has(uci) ? PLIES_OFF_GUIDE : plies;
      // Each move of the reader's has its answer. The mark a note names is a move of the position
      // after its own, which draws it.
      const least = readersTurn || notes?.some(namesMistake) ? 0 : -1;
      const next = Math.max(left - 1, least);
      if (next >= 0) queue.push({ key: keyPast(key, uci), plies: next });
    }
  }
  return new Set(goesOnFor.keys());
}

/**
 * `lesson`'s position `key` without what only its own learner's list and opportunities read, its
 * moves most played first, which nothing in the part tells any more.
 */
function readEntry(lesson: Lesson, key: PositionKey): LessonPosition {
  const { variation, notes, moves } = lesson.positions[key];
  return {
    variation,
    ...(notes && { notes }),
    moves: withLines(lesson, key, [...moves].sort(mostPlayedFirst)).map(
      ({ games: _games, estimate: _estimate, mistake, ...move }) => {
        if (!mistake) return move;
        const { gain: _gain, ...mark } = mistake;
        return { ...move, mistake: mark };
      },
    ),
  };
}
