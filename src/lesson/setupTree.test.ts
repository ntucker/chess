import { describe, expect, it } from '@jest/globals';

import { checkLesson } from './check';
import type { SetupNode } from './lesson';
import { keyAfter, readShippedLesson, uciLine } from './lesson.fixture';
import { BC5, storingLines } from './opportunityGuide.fixture';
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

  it('ends a line where it comes back to a set-up it reads, and is the same tree asked again', () => {
    // 6.Nc3 Ng8 7.Nb1 Nf6 is 5…Bc5 again.
    const [nc3, ng8, nb1, nf6, h3] = uciLine(...BC5, 'Nc3', 'Ng8', 'Nb1', 'Nf6', 'h3').slice(
      BC5.length,
    );
    const back = { moves: [{ uci: nb1, then: { moves: [{ uci: nf6 }] } }] };
    const lesson = storingLines(STAFFORD, BC5, {
      moves: [
        {
          uci: nc3,
          then: {
            moves: [
              {
                uci: ng8,
                then: {
                  moves: [
                    { uci: nb1, then: { moves: [{ uci: nf6, then: { moves: [{ uci: h3 }] } }] } },
                  ],
                },
              },
            ],
          },
        },
      ],
    });
    const tree = setupTree(lesson, AT_BC5);
    expect(nodeAfter(tree, [nc3, ng8])).toEqual(back);
    expect(setupTree(lesson, AT_BC5)).toBe(tree);
  });
});

describe('endAtSetups', () => {
  it('cuts the copies of nested set-ups that a tree read back holds, which the checker refuses', () => {
    const copied = storingLines(STAFFORD, BC5, setupTree(STAFFORD, AT_BC5));
    const lines = `positions["${AT_BC5}"].setup.lines`;
    expect(
      checkLesson(copied).filter(
        ({ path, message }) =>
          path.startsWith(lines) && message.includes('a set-up that stores its own lines'),
      ).length,
    ).toBeGreaterThan(0);
    expect(endAtSetups(copied, AT_BC5)).toEqual(STAFFORD.positions[AT_BC5].setup!.lines);
  });
});
