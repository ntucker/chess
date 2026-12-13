/**
 * A set-up's tree as its readers see it: one position stores one tree, so a
 * set-up's stored lines (`SetupMeasure.lines`) end at each learner's answer
 * that reaches another position storing a set-up's lines (`endAtSetups`, as
 * the importer writes them and the checker requires), and readers go on
 * there with that set-up's own lines (`setupTree`). Its walk started there,
 * so it goes deeper, and the guide above it agrees with its own guide and
 * list row. Example: 5.d3 Bc5 6.Be2 Ng4 7.O-O h5 is a set-up, so 5…Bc5's
 * lines stop at 7…h5 and read its lines below.
 */
import type { Chess } from 'chessops/chess';
import { parseUci } from 'chessops/util';

import { positionKey, readPositionKey } from '@/game/replay';

import { cached } from './cache';
import type { Lesson, PositionKey, SetupMove, SetupNode } from './lesson';

/**
 * The lines stored under `lesson`'s set-up at `key`, read on with each nested
 * set-up's own lines (see the file's comment). A line that comes back to a
 * set-up further up, whose lines it already reads, ends there, as a stored
 * line ends where it repeats a position. Worked out once per lesson and set-up.
 */
export function setupTree(lesson: Lesson, key: PositionKey): SetupNode | undefined {
  const read = (at: PositionKey, reading: ReadonlySet<PositionKey>): SetupNode | undefined =>
    replaceAtSetups(lesson, at, (next) =>
      reading.has(next) ? undefined : read(next, new Set([...reading, next])),
    );
  return cached(trees, lesson, key, () => read(key, new Set([key])));
}
const trees = new WeakMap<Lesson, Map<PositionKey, SetupNode | undefined>>();

/** The lines `lesson` stores under its set-up at `key`, cut at each answer that reaches another set-up storing lines (`nestsAt`). */
export const endAtSetups = (lesson: Lesson, key: PositionKey): SetupNode | undefined =>
  replaceAtSetups(lesson, key, () => undefined);

/**
 * Whether a line of `lesson`'s set-up at `key` that reaches `at` reaches a
 * nested set-up: another one storing lines. A line back to the set-up itself
 * keeps to its own stored node.
 */
export const nestsAt = (lesson: Lesson, key: PositionKey, at: PositionKey) =>
  at !== key && lesson.positions[at]?.setup?.lines !== undefined;

/**
 * The lines `lesson` stores under its set-up at `key`, with the rest after
 * each learner's answer that reaches a nested set-up (`nestsAt`)
 * `next(position)` in place of what they hold there.
 */
function replaceAtSetups(
  lesson: Lesson,
  key: PositionKey,
  next: (key: PositionKey) => SetupNode | undefined,
): SetupNode | undefined {
  const visit = (node: SetupNode, here: Chess): SetupNode => ({
    ...node,
    moves: node.moves.map((move): SetupMove => {
      const ours = move.then;
      const [answer] = ours?.moves ?? [];
      if (!ours || !answer) return move;
      // Played unchecked, the checker having passed the stored moves: legality and SAN cost
      // most of a big lesson's walk without a JIT (Hermes).
      const after = here.clone();
      after.play(parseUci(move.uci)!);
      after.play(parseUci(answer.uci)!);
      const at = positionKey(after);
      const then = nestsAt(lesson, key, at) ? next(at) : answer.then && visit(answer.then, after);
      const { then: _, ...rest } = answer;
      return { ...move, then: { ...ours, moves: [{ ...rest, ...(then && { then }) }] } };
    }),
  });
  const lines = lesson.positions[key]?.setup?.lines;
  return lines && visit(lines, readPositionKey(key)!);
}
