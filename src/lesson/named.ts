/**
 * Which moves a note gives away: those it names in its text or draws, and
 * those the learner's side plays next, which Practice tests. Practice holds
 * a note naming one of them until no longer (src/lesson/guidance.ts).
 * Moves are compared by UCI alone: a note that names the move from another
 * position, deeper in a line, still names it.
 */
import type { SquareName } from 'chessops/types';
import { parseSquare } from 'chessops/util';

import { keyTurn, lastStep, readPositionKey } from '@/game/replay';

import { cached } from './cache';
import { type Lesson, playsAsBook, type PositionKey, type Uci } from './lesson';
import { noteParts } from './mentions';
import type { BoardIdea, BoardNote } from './mistakes';
import type { NotePlace } from './view';

/**
 * The moves `shown` names or draws, either side's: a move its text names
 * where the idea card shows it as one (`noteParts`), a pawn move the learner
 * plays next to a square it names ("just keep playing d5"), and every move
 * its ideas draw as an arrow. Example: the Anti-Sicilian's note "you win on
 * the spot with a bishop sacrifice" that draws Bxh7+ names Bxh7+.
 */
export const namedMoves = (lesson: Lesson, shown: NotePlace): ReadonlySet<Uci> =>
  cached(named, shown.note, `${shown.after}|${shown.before ?? ''}`, () => {
    const pawnMoves = nextPawnMoves(lesson, shown.after);
    const text = noteParts(lesson, shown).flatMap((part) => {
      if (typeof part === 'string') return [];
      return part.kind === 'move' ? [part.uci] : (pawnMoves.get(part.lit[0]) ?? []);
    });
    return new Set([...text, ...(shown.note.ideas ?? []).flatMap(ideaMoves)]);
  });

const named = new WeakMap<BoardNote, Map<string, ReadonlySet<Uci>>>();

/** The moves `idea` draws as arrows (src/lesson/drawings.ts); what only plays back isn't drawn. */
function ideaMoves(idea: BoardIdea): readonly Uci[] {
  switch (idea.type) {
    case 'line':
      return idea.moves.slice(0, 1);
    case 'trap':
      // The tempting move and the reply that punishes it.
      return idea.moves.slice(0, 2);
    case 'threat':
      return idea.answer ? [idea.move, idea.answer] : [idea.move];
    case 'plan':
      return idea.routes.map(({ from, to }) => from + to);
    case 'purpose':
      return idea.targets.map((target) => idea.from + target);
    case 'structure':
      return idea.features.flatMap((feature) =>
        feature.kind === 'pawnBreak' ? [feature.move] : [],
      );
    default:
      return [];
  }
}

/**
 * The moves the learner's side plays next from `key` that Practice tests:
 * the guide's book moves (`playsAsBook`) there, or, with the other side to
 * move, after each of its guide moves. Example: after the Anti-Sicilian's
 * 1.e4 c5 2.Nf3 d6 3.Bc4, Bxf7+ is among them, the answer to 3...Bg4.
 */
export const nextMoves = (lesson: Lesson, key: PositionKey): ReadonlySet<Uci> =>
  cached(nexts, lesson, key, () => new Set(nextPlays(lesson, key).flatMap(({ moves }) => moves)));

/**
 * The learner's next moves (`nextMoves`) that move a pawn, by the square it
 * moves to. Example: after the Advance's 3.e5, c5 is c6c5.
 */
const nextPawnMoves = (lesson: Lesson, key: PositionKey): ReadonlyMap<SquareName, Uci[]> =>
  cached(pawnNexts, lesson, key, () => {
    const byTarget = new Map<SquareName, Uci[]>();
    for (const { at, moves } of nextPlays(lesson, key)) {
      const board = readPositionKey(at)?.board;
      for (const uci of moves) {
        if (board?.get(parseSquare(uci.slice(0, 2) as SquareName))?.role !== 'pawn') continue;
        const target = uci.slice(2, 4) as SquareName;
        byTarget.set(target, [...(byTarget.get(target) ?? []), uci]);
      }
    }
    return byTarget;
  });

/** Each position the learner's side plays next in from `key`, with its book moves there. */
function nextPlays(lesson: Lesson, key: PositionKey): { at: PositionKey; moves: Uci[] }[] {
  const booked = (at: PositionKey) => ({
    at,
    moves: (lesson.positions[at]?.moves ?? []).filter(playsAsBook).map(({ uci }) => uci),
  });
  if (keyTurn(key) === lesson.side) return [booked(key)];
  const pos = readPositionKey(key);
  if (!pos) return [];
  const replies = lesson.positions[key]?.moves ?? [];
  return replies.map(({ uci }) => booked(lastStep([uci], pos.clone()).key));
}

const nexts = new WeakMap<Lesson, Map<PositionKey, ReadonlySet<Uci>>>();
const pawnNexts = new WeakMap<Lesson, Map<PositionKey, ReadonlyMap<SquareName, Uci[]>>>();

/** Whether `names` holds one of `next`. */
export function namesAny(names: ReadonlySet<Uci>, next: ReadonlySet<Uci>): boolean {
  for (const uci of names) if (next.has(uci)) return true;
  return false;
}
