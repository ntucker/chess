import { describe, expect, it } from '@jest/globals';

import { checkLesson } from './check';
import type { SetupNode } from './lesson';
import { keyAfter, readShippedLesson, uciLine } from './lesson.fixture';
import { BC5, chain, storingLines } from './opportunityGuide.fixture';
import { endAtSetups, setupTree } from './setupTree';

const STAFFORD = readShippedLesson('stafford');
const AT_BC5 = keyAfter(...BC5);
/** 6.Be2 Ng4 7.O-O h5, a set-up on 5…Bc5's lines that stores its own. */
const H5 = [...BC5, 'Be2', 'Ng4', 'O-O', 'h5'];

/** The node of `lines` after `ucis`, the moves from its set-up. */
const nodeAfter = (lines: SetupNode | undefined, ucis: readonly string[]) =>
  ucis.reduce<SetupNode | undefined>(
    (node, uci) => node?.moves.find((move) => move.uci === uci)?.then,
    lines,
  );

describe('setupTree', () => {
  it("reads a nested set-up's own lines where 5…Bc5's stored lines end", () => {
    const path = uciLine(...H5).slice(BC5.length);
    const stored = STAFFORD.positions[AT_BC5].setup!.lines;
    expect(nodeAfter(stored, path.slice(0, -1))?.moves).toEqual([{ uci: path.at(-1) }]);
    const read = nodeAfter(setupTree(STAFFORD, AT_BC5), path);
    const own = STAFFORD.positions[keyAfter(...H5)].setup!.lines!;
    expect(read?.moves.map(({ uci }) => uci)).toEqual(own.moves.map(({ uci }) => uci));
    expect(read?.games).toEqual(own.games);
  });

  it('keeps to the stored node where a line comes back to its own set-up, which the checker accepts', () => {
    // 6.Nc3 Ng8 7.Nb1 Nf6 is 5…Bc5 again.
    const [nc3, ng8, nb1, nf6, h3] = uciLine(...BC5, 'Nc3', 'Ng8', 'Nb1', 'Nf6', 'h3').slice(
      BC5.length,
    );
    const lesson = storingLines(STAFFORD, BC5, chain(nc3, ng8, nb1, nf6, h3));
    const tree = setupTree(lesson, AT_BC5);
    expect(nodeAfter(tree, [nc3, ng8])).toEqual(chain(nb1, nf6, h3));
    expect(endAtSetups(lesson, AT_BC5)).toEqual(lesson.positions[AT_BC5].setup!.lines);
    expect(checkLesson(lesson).filter(({ message }) => message.includes('another set-up'))).toEqual(
      [],
    );
    expect(setupTree(lesson, AT_BC5)).toBe(tree);
  });

  it('ends a line that comes back to a set-up further up, though that set-up reads the same lines', () => {
    // 6.Nc3 Ng8 reaches a set-up whose 7.Nb1 Nf6 is 5…Bc5 again.
    const [nc3, ng8, nb1, nf6] = uciLine(...BC5, 'Nc3', 'Ng8', 'Nb1', 'Nf6').slice(BC5.length);
    const inner = [...BC5, 'Nc3', 'Ng8'];
    const entry = { ...STAFFORD.positions[AT_BC5], moves: [] };
    const positions = { ...STAFFORD.positions, [keyAfter(...inner)]: entry };
    const outer = storingLines({ ...STAFFORD, positions }, BC5, chain(nc3, ng8));
    const lesson = storingLines(outer, inner, chain(nb1, nf6));
    // Asked first, so the nested set-up's own lines are already worked out.
    expect(nodeAfter(setupTree(lesson, keyAfter(...inner)), [nb1, nf6])).toEqual(chain(nc3, ng8));
    expect(setupTree(lesson, AT_BC5)).toEqual(chain(nc3, ng8, nb1, nf6));
  });
});

describe('endAtSetups', () => {
  it('cuts the copies of nested set-ups that a tree read back holds, which the checker refuses', () => {
    const copied = storingLines(STAFFORD, BC5, setupTree(STAFFORD, AT_BC5));
    const lines = `positions["${AT_BC5}"].setup.lines`;
    expect(
      checkLesson(copied).filter(
        ({ path, message }) =>
          path.startsWith(lines) && message.includes('another set-up that stores its own lines'),
      ).length,
    ).toBeGreaterThan(0);
    expect(endAtSetups(copied, AT_BC5)).toEqual(STAFFORD.positions[AT_BC5].setup!.lines);
  });
});
