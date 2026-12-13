/**
 * Which moves a note gives away: those it names in its text or draws, and
 * those the learner's side plays next, which Practice tests. Practice holds
 * a note naming one of them until it is played (src/lesson/guidance.ts).
 * Moves are compared by UCI alone: a note that names the move from another
 * position, deeper in a line, still names it.
 */
import { keyTurn, lastStep, readPositionKey } from '@/game/replay';

import { cached } from './cache';
import { type Lesson, playsAsBook, type PositionKey, type Uci } from './lesson';
import { noteParts } from './mentions';
import type { BoardIdea, BoardNote } from './mistakes';
import type { NotePlace } from './view';

/**
 * The moves `shown` names or draws, either side's: a move its text names
 * where the idea card shows it as one (`noteParts`), and every move its
 * ideas play, threaten, plan (a route's arrow) or break with. Example: the
 * Anti-Sicilian's note "you win on the spot with a bishop sacrifice" that
 * draws Bxh7+ names Bxh7+.
 */
export const namedMoves = (lesson: Lesson, shown: NotePlace): ReadonlySet<Uci> =>
  cached(named, shown.note, `${shown.after}|${shown.before ?? ''}`, () => {
    const text = noteParts(lesson, shown).flatMap((part) =>
      typeof part !== 'string' && part.kind === 'move' ? [part.uci] : [],
    );
    return new Set([...text, ...(shown.note.ideas ?? []).flatMap(ideaMoves)]);
  });

const named = new WeakMap<BoardNote, Map<string, ReadonlySet<Uci>>>();

function ideaMoves(idea: BoardIdea): readonly Uci[] {
  switch (idea.type) {
    case 'line':
    case 'trap':
      return idea.moves;
    case 'threat':
      return idea.answer ? [idea.move, idea.answer] : [idea.move];
    case 'plan':
      // Every route draws as an arrow from its start to its end.
      return idea.routes.map(({ from, to }) => from + to);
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
  cached(nexts, lesson, key, () => {
    const booked = (at: PositionKey) =>
      (lesson.positions[at]?.moves ?? []).filter(playsAsBook).map(({ uci }) => uci);
    if (keyTurn(key) === lesson.side) return new Set(booked(key));
    const pos = readPositionKey(key);
    if (!pos) return new Set();
    const replies = lesson.positions[key]?.moves ?? [];
    return new Set(replies.flatMap(({ uci }) => booked(lastStep([uci], pos.clone()).key)));
  });

const nexts = new WeakMap<Lesson, Map<PositionKey, ReadonlySet<Uci>>>();

/** Whether `names` holds one of `next`. */
export function namesAny(names: ReadonlySet<Uci>, next: ReadonlySet<Uci>): boolean {
  for (const uci of names) if (next.has(uci)) return true;
  return false;
}
