/**
 * A set-up's tree as its readers see it: one position stores one tree, so a
 * set-up's stored lines (`SetupMeasure.lines`) end at each learner's answer
 * that reaches another position storing a set-up's lines (`endAtSetups`, as
 * the importer writes them and the checker requires), and readers go on
 * there with that set-up's own lines (`setupTree`). Its walk started there,
 * so it goes deeper, and the guide above it agrees with its own guide and
 * list row. Example: 5.d3 Bc5 6.Be2 Ng4 7.O-O h5 8.h3 Qd6 is a set-up, so
 * 5…Bc5's lines stop at 8…Qd6 and read its lines below.
 */
import type { Chess } from 'chessops/chess';

import { playMove, positionKey, readPositionKey } from '@/game/replay';

import { cached } from './cache';
import type { Lesson, PositionKey, SetupMove, SetupNode } from './lesson';

/**
 * The lines stored under `lesson`'s set-up at `key`, read on with each nested
 * set-up's own lines (see the file's comment). A line that comes back to a
 * set-up it already reads ends there, as a stored line ends where it repeats
 * a position. Worked out once per lesson and set-up.
 */
export const setupTree = (lesson: Lesson, key: PositionKey): SetupNode | undefined =>
  cached(trees, lesson, key, () => readTree(lesson, key, new Set([key])));
const trees = new WeakMap<Lesson, Map<PositionKey, SetupNode | undefined>>();

const readTree = (
  lesson: Lesson,
  key: PositionKey,
  reading: ReadonlySet<PositionKey>,
): SetupNode | undefined =>
  bySetups(lesson, key, (next) =>
    reading.has(next) ? undefined : readTree(lesson, next, new Set([...reading, next])),
  );

/** The lines `lesson` stores under its set-up at `key`, cut at each answer that reaches another set-up storing lines. */
export const endAtSetups = (lesson: Lesson, key: PositionKey): SetupNode | undefined =>
  bySetups(lesson, key, () => undefined);

/** Whether `lesson` stores a set-up's lines at `key`. */
export const storesLines = (lesson: Lesson, key: PositionKey) =>
  lesson.positions[key]?.setup?.lines !== undefined;

/**
 * The lines `lesson` stores under its set-up at `key`, with the rest after
 * each learner's answer that reaches a position storing a set-up's lines
 * `next(position)` in place of what they hold there.
 */
function bySetups(
  lesson: Lesson,
  key: PositionKey,
  next: (key: PositionKey) => SetupNode | undefined,
): SetupNode | undefined {
  const visit = (node: SetupNode, here: Chess): SetupNode => ({
    ...node,
    moves: node.moves.map((move): SetupMove => {
      const [answer] = move.then?.moves ?? [];
      if (!answer) return move;
      const after = here.clone();
      playMove(after, move.uci);
      playMove(after, answer.uci);
      const at = positionKey(after);
      const then = storesLines(lesson, at) ? next(at) : answer.then && visit(answer.then, after);
      const { then: _, ...rest } = answer;
      return { ...move, then: { ...move.then!, moves: [{ ...rest, ...(then && { then }) }] } };
    }),
  });
  const lines = lesson.positions[key]?.setup?.lines;
  return lines && visit(lines, readPositionKey(key)!);
}
