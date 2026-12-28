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

import { playUnchecked, positionKey, readPositionKey } from '@/game/replay';

import { cached } from './cache';
import type { Lesson, PositionKey, SetupMove, SetupNode } from './lesson';

/**
 * The lines stored under `lesson`'s set-up at `key`, read on with each nested
 * set-up's own lines (see the file's comment). A line that comes back to a
 * set-up further up, whose lines it already reads, ends there, as a stored
 * line ends where it repeats a position. Worked out once per lesson and set-up.
 */
export function setupTree(lesson: Lesson, key: PositionKey): SetupNode | undefined {
  const read = (at: PositionKey, reading: ReadonlySet<PositionKey>): SetupNode | undefined => {
    const own = ownLines(lesson, at);
    if (!own) return undefined;
    const readOn = (node: SetupNode): SetupNode =>
      mapAnswers(node, (answer) => {
        const next = own.nested.get(answer);
        if (next === undefined) return withRest(answer, answer.then && readOn(answer.then));
        return withRest(
          answer,
          reading.has(next) ? undefined : read(next, new Set([...reading, next])),
        );
      });
    return own.nested.size ? readOn(own.lines) : own.lines;
  };
  return cached(trees, lesson, key, () => read(key, new Set([key])));
}
const trees = new WeakMap<Lesson, Map<PositionKey, SetupNode | undefined>>();

/** The lines `lesson` stores under its set-up at `key`, cut at each answer that reaches another set-up storing lines (`nestsAt`). */
export const endAtSetups = (lesson: Lesson, key: PositionKey): SetupNode | undefined =>
  ownLines(lesson, key)?.lines;

/**
 * Whether a line of `lesson`'s set-up at `key` that reaches `at` reaches a
 * nested set-up: another one storing lines. A line back to the set-up itself
 * keeps to its own stored node.
 */
export const nestsAt = (lesson: Lesson, key: PositionKey, at: PositionKey) =>
  at !== key && lesson.positions[at]?.setup?.lines !== undefined;

/** The lines a set-up stores, cut at each answer that reaches a nested set-up. */
interface OwnLines {
  readonly lines: SetupNode;
  /** The position of the nested set-up each of those answers reaches, by the answer's move in `lines`. */
  readonly nested: ReadonlyMap<SetupMove, PositionKey>;
}

/**
 * The own lines of `lesson`'s set-up at `key`. Worked out once per lesson and
 * set-up: many trees read one nested set-up's lines, and without a JIT
 * (Hermes) playing them out is most of what reading a tree costs.
 */
const ownLines = (lesson: Lesson, key: PositionKey): OwnLines | undefined =>
  cached(ownLinesOf, lesson, key, () => {
    const stored = lesson.positions[key]?.setup?.lines;
    if (!stored) return undefined;
    const nested = new Map<SetupMove, PositionKey>();
    const cut = (node: SetupNode, here: Chess): SetupNode =>
      mapAnswers(node, (answer, reply) => {
        const after = playUnchecked(here.clone(), reply.uci, answer.uci);
        const at = positionKey(after);
        if (!nestsAt(lesson, key, at))
          return withRest(answer, answer.then && cut(answer.then, after));
        const last = withRest(answer, undefined);
        nested.set(last, at);
        return last;
      });
    return { lines: cut(stored, readPositionKey(key)!), nested };
  });
const ownLinesOf = new WeakMap<Lesson, Map<PositionKey, OwnLines | undefined>>();

/** `node`, the opponent's turn, with the learner's answer to each reply that has one as `change` makes it: a new object, never the one it is given. */
const mapAnswers = (
  node: SetupNode,
  change: (answer: SetupMove, reply: SetupMove) => SetupMove,
): SetupNode => ({
  ...node,
  moves: node.moves.map((reply) => {
    const ours = reply.then;
    const [answer] = ours?.moves ?? [];
    return ours && answer ? { ...reply, then: { ...ours, moves: [change(answer, reply)] } } : reply;
  }),
});

/** `answer` with `then` after it in place of what it holds there. */
const withRest = ({ then: _, ...answer }: SetupMove, then: SetupNode | undefined): SetupMove => ({
  ...answer,
  ...(then && { then }),
});

/** Whether one person's games are counted (`personLesson`) anywhere on `node`'s lines. */
export const personOnLines = (node: SetupNode): boolean =>
  !!node.byPerson ||
  node.moves.some(({ then }) =>
    then?.moves.some((answer) => answer.then && personOnLines(answer.then)),
  );
