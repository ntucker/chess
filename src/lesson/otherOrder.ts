/**
 * The notes a position is known by when its moves come in another order. A
 * note is kept on the move the guide plays last into a position, but what it
 * draws (a plan, a threat) holds in the position itself. Example: the
 * Anti-London notes 1.d4 Nf6 2.Bf4 d5 "White wants e3, c3, Nd2 and Bd3",
 * which holds as well after 1.d4 d5 2.Bf4 Nf6.
 */
import { positionKey, readPositionKey } from '@/game/replay';
import { parseUci } from 'chessops/util';

import { cached } from './cache';
import { type Lesson, type LessonMove, noteShows, type PositionKey, type Uci } from './lesson';

/** A guide move, and the position it is played in. */
interface PlayedIn {
  readonly before: PositionKey;
  readonly move: LessonMove;
}

/** A guide move into the line's position which the line played earlier: its move `ply`. */
interface EarlierMove extends PlayedIn {
  readonly ply: number;
}

/** Whether a move has a note that draws something, which holds whichever move came last. */
export const hasDrawnNote = (move: LessonMove | undefined) =>
  move?.notes?.some(({ ideas }) => noteShows(ideas) === 'drawn') ?? false;

/**
 * The latest earlier move of `line` which the guide plays last into
 * `after`, the position `line` leads to, with a drawn note on it. Only moves
 * the line played, so a note never tells of one that wasn't made.
 */
export function playedLastElsewhere(
  lesson: Lesson,
  line: readonly Uci[],
  after: PositionKey,
): EarlierMove | undefined {
  // The same side's moves before the last.
  for (let ply = line.length - 2; ply > 0; ply -= 2) {
    const uci = line[ply - 1];
    const found = cached(lastMoves, lesson, `${uci} ${after}`, () =>
      drawnMoves(lesson)
        .get(untouched(after, uci))
        ?.find(({ before }) => leadsTo(before, uci, after)),
    );
    if (found) return { ...found, ply };
  }
  return undefined;
}

const lastMoves = new WeakMap<Lesson, Map<string, PlayedIn | undefined>>();

/** The guide's moves with a drawn note, by what they leave as it was (`untouched`), so few need playing. */
function drawnMoves(lesson: Lesson): ReadonlyMap<string, readonly PlayedIn[]> {
  let found = drawn.get(lesson);
  if (!found) {
    drawn.set(lesson, (found = new Map()));
    for (const [before, { moves }] of Object.entries(lesson.positions)) {
      for (const move of moves) {
        if (!hasDrawnNote(move)) continue;
        const left = untouched(before, move.uci);
        const same = found.get(left);
        if (same) same.push({ before, move });
        else found.set(left, [{ before, move }]);
      }
    }
  }
  return found;
}

const drawn = new WeakMap<Lesson, Map<string, PlayedIn[]>>();

/** `uci` with the ranks of `key`'s board it neither leaves nor lands on, which it doesn't change. */
function untouched(key: PositionKey, uci: Uci): string {
  const ranks = key.slice(0, key.indexOf(' ')).split('/');
  // A board is written from its eighth rank down.
  ranks[8 - Number(uci[1])] = ranks[8 - Number(uci[3])] = '';
  return `${uci} ${ranks.join('/')}`;
}

/** Whether the guide move `uci` leads from `before` to `after`. */
function leadsTo(before: PositionKey, uci: Uci, after: PositionKey): boolean {
  const pos = readPositionKey(before)!;
  pos.play(parseUci(uci)!);
  return positionKey(pos) === after;
}
