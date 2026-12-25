/**
 * Walking a lesson: its start, its lines and moves, the positions a learner
 * reaches, its notes, and a line's moves in SAN; and the step such walks
 * take, one move played on a copy of the position.
 */
import type { Chess } from 'chessops/chess';

import {
  lineSans,
  numberedLine,
  parsePosition,
  parsePositionKey,
  playMove,
  playUnchecked,
  positionKey,
} from '@/game/replay';
import type { Lesson, LessonMove, Note, PositionKey, Uci, VariationId } from '@/lesson/lesson';

import { nextPly } from './text';

/** The lesson's start position, one a study was read from. */
export const startOf = (lesson: Lesson): Chess => parsePosition(lesson.start)!;

/** The first line (UCI) found to each position the lesson reaches, and the position. */
export function linesTo(lesson: Lesson): Map<PositionKey, { line: Uci[]; pos: Chess }> {
  const start = startOf(lesson);
  const found = new Map([[positionKey(start), { line: [] as Uci[], pos: start }]]);
  const queue = [...found.values()];
  for (let next = queue.shift(); next; next = queue.shift()) {
    for (const { uci } of lesson.positions[positionKey(next.pos)]?.moves ?? []) {
      const pos = played(next.pos, uci);
      const key = positionKey(pos);
      if (found.has(key)) continue;
      const at = { line: [...next.line, uci], pos };
      found.set(key, at);
      queue.push(at);
    }
  }
  return found;
}

/**
 * The positions a learner reaches playing only book moves, against any
 * opponent move the guide lists, from each of `from`: the lesson's start
 * unless given.
 */
export function bookReach(
  lesson: Lesson,
  from: readonly Chess[] = [startOf(lesson)],
): Set<PositionKey> {
  const reached = new Set(from.map(positionKey));
  const queue = [...from];
  for (let pos = queue.shift(); pos; pos = queue.shift()) {
    for (const { uci, book } of lesson.positions[positionKey(pos)]?.moves ?? []) {
      if (pos.turn === lesson.side && !book) continue;
      const after = played(pos, uci);
      const key = positionKey(after);
      if (reached.has(key)) continue;
      reached.add(key);
      queue.push(after);
    }
  }
  return reached;
}

/** Every move in `lesson`, with its position, whether the learner plays it, and the position it reaches. */
export function* allMoves<I>(lesson: Lesson<I>): Generator<{
  key: PositionKey;
  move: LessonMove<I>;
  learner: boolean;
  after: PositionKey;
}> {
  for (const [key, position] of Object.entries(lesson.positions)) {
    const pos = parsePositionKey(key)!;
    for (const move of position.moves)
      yield {
        key,
        move,
        learner: pos.turn === lesson.side,
        after: positionKey(played(pos, move.uci)),
      };
  }
}

/**
 * Each note of `lesson` with the position its ideas hold in: a position's own
 * at that position, a move's at the position it leads to. Every position's
 * notes come before any move's. `variation` is that of the position the note
 * is written at: for a move's note, the one the move is played from.
 */
export function* placedNotes<I>(
  lesson: Lesson<I>,
): Generator<{ at: PositionKey; variation: VariationId; note: Note<I> }> {
  for (const [at, { variation, notes }] of Object.entries(lesson.positions))
    for (const note of notes ?? []) yield { at, variation, note };
  for (const { key, move, after } of allMoves(lesson))
    for (const note of move.notes ?? [])
      yield { at: after, variation: lesson.positions[key].variation, note };
}

/** A copy of `pos` after the legal move `uci`: a lesson holds only moves read or found by playing them. */
export const played = (pos: Chess, uci: Uci): Chess => playUnchecked(pos.clone(), uci);

export const san = (pos: Chess, uci: Uci) => playMove(pos.clone(), uci)!.san;

/** `line` from the lesson's start in SAN, like "1.d4 d5 2.c4". */
export function sans(lesson: Lesson, line: readonly Uci[]): string {
  return numberedLine(lineSans(line, startOf(lesson)), startPly(lesson));
}

/** The number of the lesson's first move as a ply (1 is White's first move). */
export const startPly = (lesson: Lesson) => nextPly(startOf(lesson));
