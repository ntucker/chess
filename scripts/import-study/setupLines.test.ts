import { describe, expect, it } from '@jest/globals';

import type { OurTurn, TheirTurn } from '@/opportunity/setups';
import { at as reached } from '@/opportunity/opportunity.fixture';
import { OPENING } from '@/opportunity/setups.fixture';
import { repliesFrom } from '@/opportunity/walk';

import { choiceOrder, erringNodes, mergeLines, withGames } from './setupLines';

const RATINGS = [1000, 1200, 1400, 1600, 1800];
const ORDER = choiceOrder(RATINGS);

/** A reply of the erring side's walked at `share`, then `then`. */
const reply = (uci: string, then: OurTurn, cost?: number) => ({
  uci,
  share: 0.5,
  weight: 0.5,
  ...(cost !== undefined && { cost }),
  then,
});
const open: OurTurn = { end: { kind: 'open' } };
/** Our move `uci`, then the erring side's `replies`. */
const ours = (uci: string, ...replies: ReturnType<typeof reply>[]): OurTurn => ({
  uci,
  cost: 0,
  then: { replies },
});

describe('choiceOrder', () => {
  it('puts 1400 first, then the nearest bands, the lower of two as near', () => {
    expect(ORDER.map((band) => RATINGS[band])).toEqual([1400, 1200, 1600, 1000, 1800]);
  });
});

describe('mergeLines', () => {
  it("keeps 1400's move where bands choose differently, and only the bands that agree below it", () => {
    const at1400: TheirTurn = { replies: [reply('a', ours('x', reply('p', open)))] };
    const at1800: TheirTurn = { replies: [reply('a', ours('y', reply('q', open)))] };
    // 1000 agrees with 1400 and walks a reply 1400 doesn't.
    const at1000: TheirTurn = {
      replies: [reply('a', ours('x', reply('r', open))), reply('b', open)],
    };
    const { lines, differing } = mergeLines([at1000, undefined, at1400, undefined, at1800], ORDER);
    expect(lines).toEqual({
      moves: [
        {
          uci: 'a',
          then: { moves: [{ uci: 'x', then: { moves: [{ uci: 'p' }, { uci: 'r' }] } }] },
        },
        { uci: 'b' },
      ],
    });
    // 1800's 'y' and the 'q' only it walked are left out.
    expect(differing).toBe(1);
  });

  it("takes the nearest band's move where 1400's walk never reached the position", () => {
    const at1800: TheirTurn = { replies: [reply('a', ours('y', reply('q', open)))] };
    const at1400: TheirTurn = { replies: [reply('b', open)] };
    const { lines } = mergeLines([undefined, undefined, at1400, undefined, at1800], ORDER);
    expect(lines?.moves[1]).toEqual({
      uci: 'a',
      then: { moves: [{ uci: 'y', then: { moves: [{ uci: 'q' }] } }] },
    });
  });

  it('keeps a concrete end with the move that takes it, and stops where the board tells or the line is open', () => {
    // After our 'k' the game is over: the board tells.
    const mates: OurTurn = { uci: 'k', cost: 0, then: { end: { kind: 'mate', score: 1 } } };
    const walk: TheirTurn = {
      replies: [
        reply('mated', { end: { kind: 'mate', score: 1 }, uci: 'm' }, 0.6),
        reply('won', { end: { kind: 'won', score: 0.9 }, uci: 'w' }, 0.3),
        reply('cut', open),
        reply('over', mates),
      ],
    };
    expect(mergeLines([undefined, undefined, walk], ORDER).lines).toEqual({
      moves: [
        { uci: 'mated', cost: 0.6, then: { moves: [{ uci: 'm' }], end: 'mate' } },
        { uci: 'won', cost: 0.3, then: { moves: [{ uci: 'w' }], end: 'won' } },
        { uci: 'cut' },
        { uci: 'over', then: { moves: [{ uci: 'k' }] } },
      ],
    });
  });

  it('merges identical walks into that walk', () => {
    const walk: TheirTurn = {
      replies: [reply('a', ours('x', reply('p', open), reply('q', open)))],
    };
    const one = mergeLines([undefined, undefined, walk], ORDER).lines;
    expect(
      mergeLines(
        RATINGS.map(() => walk),
        ORDER,
      ),
    ).toEqual({ lines: one, differing: 0 });
  });
});

describe('withGames', () => {
  // After 5.d3 Bc5: White's 6.Be2 and 6.Bg5, and Black's 6...Nxe4 after 6.Bg5.
  const setup = { ...reached(`${OPENING} d3 Bc5`), reach: 1 };
  const uciOf = (sans: string) => reached(`${OPENING} d3 Bc5 ${sans}`).line.at(-1)!;
  const lines = {
    moves: [
      { uci: uciOf('Bg5'), then: { moves: [{ uci: uciOf('Bg5 Nxe4') }] } },
      { uci: uciOf('Be2') },
    ],
  };

  it("lists the erring side's positions only", () => {
    expect(erringNodes(lines, setup).map(({ key }) => key)).toEqual([setup.key]);
  });

  it("counts each band's games there, the most played over every band first", () => {
    const counts = [
      { [uciOf('Be2')]: 70, [uciOf('Bg5')]: 30 },
      { [uciOf('Be2')]: 20, [uciOf('Bg5')]: 60 },
    ];
    const replies = counts.map((games) => repliesFrom(setup.key, games, 0, 100));
    expect(withGames(lines, setup, () => replies)).toEqual({
      games: [100, 100],
      moves: [
        { uci: uciOf('Bg5'), games: [30, 60], then: { moves: [{ uci: uciOf('Bg5 Nxe4') }] } },
        { uci: uciOf('Be2'), games: [70, 20] },
      ],
    });
  });
});
