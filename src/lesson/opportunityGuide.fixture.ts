// For tests only: lessons with a set-up's stored lines (`SetupMeasure.lines`)
// replaced or removed, including lines made from a lesson's own moves in the
// importer's shape (docs/plans/opportunity-guide.md, piece 5) but walked a
// fixed depth, past the ends where the importer stops.
import { parseUci } from 'chessops/util';

import { keyTurn, positionKey, readPositionKey } from '@/game/replay';

import type { Lesson, PositionKey, SetupMove, SetupNode } from './lesson';
import { keyAfter } from './lesson.fixture';
import { bandShare } from './share';

/** The Stafford Gambit to 4...dxc6. */
export const START = ['e4', 'e5', 'Nf3', 'Nf6', 'Nxe5', 'Nc6', 'Nxc6', 'dxc6'];
/** 5.d3 Bc5: Black's bishop aims at f2, a set-up the Stafford measures. */
export const BC5 = [...START, 'd3', 'Bc5'];

/** The position after `uci` at `key`. */
function after(key: PositionKey, uci: string): PositionKey {
  const pos = readPositionKey(key)!;
  pos.play(parseUci(uci)!);
  return positionKey(pos);
}

/**
 * The lines stored under the set-up at `key`, as the importer writes them
 * (plan, piece 5), read from the lesson's own moves down to `plies`: at the
 * opponent's turn every reply played 5% or more in some band, a marked
 * mistake, and the best defence (the reply after which the learner's score is
 * lowest), with its `bestPlay`; at the learner's, the first book move.
 */
export function storedLines(lesson: Lesson, key: PositionKey, plies: number): SetupNode {
  const entry = lesson.positions[key];
  if (!entry || plies <= 0) return { moves: [] };
  if (keyTurn(key) === lesson.side) {
    const book = entry.moves.find((move) => move.book);
    if (!book) return { moves: [] };
    const next = storedLines(lesson, after(key, book.uci), plies - 1);
    return { moves: [{ uci: book.uci, ...(next.moves.length && { then: next }) }] };
  }
  const scoreAfter = (uci: string) => {
    const white = lesson.positions[after(key, uci)]?.bestPlay;
    return white === undefined ? undefined : lesson.side === 'white' ? white : 1 - white;
  };
  const scored = entry.moves.filter((move) => scoreAfter(move.uci) !== undefined);
  const best = scored.reduce<(typeof scored)[number] | undefined>(
    (low, move) => (!low || scoreAfter(move.uci)! < scoreAfter(low.uci)! ? move : low),
    undefined,
  );
  const bands = lesson.popularity!.ratingBands.length;
  const kept = entry.moves.filter(
    (move) =>
      move.mistake ||
      move === best ||
      Array.from({ length: bands }, (_, b) => bandShare(entry, b)(move) ?? 0).some(
        (share) => share >= 0.05,
      ),
  );
  return {
    games: entry.games,
    moves: kept.map((move): SetupMove => {
      const then = storedLines(lesson, after(key, move.uci), plies - 1);
      return {
        uci: move.uci,
        games: move.games,
        ...(move.mistake?.cost !== undefined && { cost: move.mistake.cost }),
        then:
          move === best
            ? { ...then, bestPlay: lesson.positions[after(key, move.uci)].bestPlay }
            : then,
      };
    }),
  };
}

/** Lines of one line only: `ucis` in turn, the first the erring side's. */
export const chain = (...ucis: string[]): SetupNode => ({
  moves: ucis.length
    ? [{ uci: ucis[0], ...(ucis.length > 1 && { then: chain(...ucis.slice(1)) }) }]
    : [],
});

/** `lesson` with `lines` stored under the set-up after `sans`, or none where undefined. */
export function storingLines(lesson: Lesson, sans: string[], lines: SetupNode | undefined): Lesson {
  const key = keyAfter(...sans);
  const entry = lesson.positions[key];
  return {
    ...lesson,
    positions: { ...lesson.positions, [key]: { ...entry, setup: { ...entry.setup!, lines } } },
  };
}

/** `lesson` with the fixture's lines (`storedLines`, 8 plies) under the set-up after `sans`. */
export const withLines = (lesson: Lesson, sans: string[]): Lesson =>
  storingLines(lesson, sans, storedLines(lesson, keyAfter(...sans), 8));

/** `lesson` with no set-up storing lines, as a lesson imported before set-ups stored them. */
export const withoutStoredLines = (lesson: Lesson): Lesson => ({
  ...lesson,
  positions: Object.fromEntries(
    Object.entries(lesson.positions).map(([key, entry]) => {
      if (!entry.setup) return [key, entry];
      const { lines: _, ...setup } = entry.setup;
      return [key, { ...entry, setup }];
    }),
  ),
});
