/**
 * The notes a position is known by when its moves come in another order. A
 * note is kept on the move the guide plays last into a position, but what it
 * draws (a plan, a threat) holds in the position itself. Example: the
 * Anti-London notes 1.d4 Nf6 2.Bf4 d5 "White wants e3, c3, Nd2 and Bd3",
 * which holds as well after 1.d4 d5 2.Bf4 Nf6.
 */
import { playUnchecked, positionKey, readPositionKey } from '@/game/replay';
import { groupBy } from '@/group';

import { cached } from './cache';
import { type Lesson, type LessonMove, noteShows, type PositionKey, type Uci } from './lesson';

/** A guide move, and the position it is played in. */
interface PlayedIn {
  readonly before: PositionKey;
  readonly move: LessonMove;
  /** What the move leaves as it was (`untouched`): comparing it first spares playing the move. */
  readonly kept: string;
}

/** Whether a note draws something, which holds whichever move came last. */
export const isDrawn = (note: { readonly ideas?: readonly { readonly type: string }[] }) =>
  noteShows(note.ideas) === 'drawn';

/**
 * The latest earlier move of `line` which the guide plays last into
 * `after`, the position `line` leads to, with a drawn note on it. Only moves
 * the line played, so a note never tells of one that wasn't made.
 */
export function playedLastElsewhere(
  lesson: Lesson,
  line: readonly Uci[],
  after: PositionKey,
): PlayedIn | undefined {
  const moves = drawnMoves(lesson);
  // The same side's moves before the last.
  for (let ply = line.length - 2; ply > 0; ply -= 2) {
    const uci = line[ply - 1];
    const played = moves.get(uci);
    if (!played) continue;
    const kept = untouched(after, uci);
    const found = played.find((each) => each.kept === kept && leadsTo(each.before, uci, after));
    if (found) return found;
  }
  return undefined;
}

/** The guide's moves with a drawn note, by the move: looked up first, since most moves of a game are no such move. */
const drawnMoves = (lesson: Lesson): ReadonlyMap<Uci, readonly PlayedIn[]> =>
  cached(drawn, lesson, '', () =>
    groupBy(
      Object.entries(lesson.positions).flatMap(([before, { moves }]) =>
        moves
          .filter(({ notes }) => notes?.some(isDrawn))
          .map((move) => ({ before, move, kept: untouched(before, move.uci) })),
      ),
      ({ move }) => move.uci,
    ),
  );
const drawn = new WeakMap<Lesson, Map<string, ReadonlyMap<Uci, readonly PlayedIn[]>>>();

/** The ranks of `key`'s board that `uci` neither leaves nor lands on, which it doesn't change. */
function untouched(key: PositionKey, uci: Uci): string {
  const ranks = key.slice(0, key.indexOf(' ')).split('/');
  // A board is written from its eighth rank down.
  ranks[8 - Number(uci[1])] = ranks[8 - Number(uci[3])] = '';
  return ranks.join('/');
}

/** Whether the guide move `uci` leads from `before` to `after`. */
const leadsTo = (before: PositionKey, uci: Uci, after: PositionKey) =>
  positionKey(playUnchecked(readPositionKey(before)!, uci)) === after;
