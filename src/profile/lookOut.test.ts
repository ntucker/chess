import { describe, expect, it } from '@jest/globals';

import type { Analysis } from '@/evaluation/evaluation';
import { uciLine } from '@/lesson/lesson.fixture';

import {
  costliestFirst,
  costlyMoves,
  judgeRepeated,
  openingAs,
  openingFamily,
  openingScores,
  type RepeatedMove,
  repeatedMoves,
  weakOpenings,
} from './lookOut';
import type { ProfileGame } from './profile';
import { game } from './profile.fixture';

const times = <T>(count: number, item: T): T[] => Array.from({ length: count }, () => item);

describe('repeatedMoves', () => {
  it('is what they played three times or more, the most played first, however they got there', () => {
    const games = [
      game('white', 'd4', 'Nf6', 'c4', 'e6', 'Nc3'),
      ...times(2, game('white', 'c4', 'Nf6', 'd4', 'e6', 'Nc3')),
      game('white', 'd4', 'Nf6', 'c4', 'e6', 'Nf3'),
    ];
    expect(repeatedMoves(games)).toMatchObject([
      // Their newest game's way there.
      { side: 'white', line: uciLine('d4', 'Nf6', 'c4', 'e6'), uci: 'b1c3', games: 3, of: 4 },
    ]);
  });

  it('gives the moves of one position one way there, which one search serves', () => {
    const games = [
      ...times(3, game('white', 'd4', 'Nf6', 'c4', 'e6', 'Nc3')),
      ...times(3, game('white', 'c4', 'Nf6', 'd4', 'e6', 'Nf3')),
    ];
    const line = uciLine('d4', 'Nf6', 'c4', 'e6');
    const there = repeatedMoves(games).filter(({ uci }) => ['b1c3', 'g1f3'].includes(uci));
    expect(there).toMatchObject([
      { line, uci: 'b1c3', played: [...line, 'b1c3'] },
      { line, uci: 'g1f3', played: [...line, 'g1f3'] },
    ]);
    // Each way there once, for the lessons only one of them leads to.
    const orders = [line, uciLine('c4', 'Nf6', 'd4', 'e6')];
    expect(there.map((move) => move.orders)).toEqual([orders, orders]);
  });

  it("leaves out the other side's moves", () => {
    expect(repeatedMoves(times(3, game('black', 'e4', 'c5')))).toMatchObject([
      { side: 'black', line: ['e2e4'], uci: 'c7c5', games: 3, of: 3 },
    ]);
  });
});

/** An analysis whose lines score White as given. */
const scored = (lines: Record<string, number>, depth = 12, final = false): Analysis => ({
  lines: Object.entries(lines).map(([uci, score]) => ({ uci, evaluation: { score, pawns: 0 } })),
  depth,
  final,
});

describe('judgeRepeated', () => {
  const LINE = ['e2e4', 'e7e5'];
  const moving = (uci: string) =>
    ({ line: LINE, uci, played: [...LINE, uci], side: 'white' }) as const;
  const KNIGHT = moving('g1f3');
  const QUEEN = moving('d1h5');
  const judge = (
    move: Pick<RepeatedMove, 'line' | 'uci' | 'played' | 'side'>,
    analyses: Record<string, Analysis>,
  ) => judgeRepeated(move, (line) => analyses[line.join(' ')]);
  const HERE = LINE.join(' ');
  const AFTER = `${HERE} d1h5`;

  it('lets a move go on a sketch that finds nothing wrong with it', () => {
    expect(judge(KNIGHT, {})).toEqual({ search: LINE });
    expect(judge(KNIGHT, { [HERE]: scored({ g1f3: 0.6 }, 8) })).toEqual({ search: LINE });
    expect(judge(KNIGHT, { [HERE]: scored({ f1c4: 0.6, g1f3: 0.59 }) })).toEqual({
      before: 0.6,
      loss: expect.closeTo(0.01),
      best: 'f1c4',
    });
  });

  it('searches one that looks costly to the end, and the position after it where unlisted', () => {
    const sketch = scored({ g1f3: 0.6 });
    const final = scored({ g1f3: 0.6 }, 19, true);
    expect(judge(QUEEN, { [HERE]: sketch })).toEqual({ search: [...LINE, 'd1h5'] });
    const after = scored({ b8c6: 0.4 });
    expect(judge(QUEEN, { [HERE]: sketch, [AFTER]: after })).toEqual({ search: LINE });
    expect(judge(QUEEN, { [HERE]: final, [AFTER]: after })).toEqual({
      search: [...LINE, 'd1h5'],
    });
    expect(judge(QUEEN, { [HERE]: final, [AFTER]: scored({ b8c6: 0.4 }, 19, true) })).toEqual({
      before: 0.6,
      loss: expect.closeTo(0.2),
      best: 'g1f3',
    });
  });
});

it('finds the moves that cost them, and ranks them by what each cost over all their games', () => {
  const move = (id: string, games: number) =>
    ({
      id,
      side: 'white',
      position: 'start',
      line: [],
      orders: [[]],
      uci: 'e2e4',
      played: ['e2e4'],
      games,
      of: games,
    }) as const;
  const moves = [move('often', 18), move('fine', 10), move('dear', 4), move('unjudged', 3)];
  const costs: Record<string, number> = { often: 0.07, fine: 0.04, dear: 0.36 };
  const judged = costlyMoves(moves, ({ id }) =>
    id in costs ? { before: 0.5, loss: costs[id], best: 'd2d4' } : undefined,
  );
  expect(judged.map(({ id }) => id)).toEqual(['often', 'dear']);
  expect(costliestFirst(judged).map(({ id }) => id)).toEqual(['dear', 'often']);
});

describe('weakOpenings', () => {
  const weakIn = (games: readonly ProfileGame[]) => weakOpenings(openingScores(games));
  const played = (count: number, about: Partial<ProfileGame>) =>
    times(count, { ...game('white', 'e4'), rating: 1500, against: 1500, ...about });

  it('is where they score below what the ratings predict, over enough games', () => {
    const french = { opening: 'French Defense: Advance Variation' };
    const games = [
      ...played(3, { ...french, result: '1-0' }),
      ...played(9, { ...french, result: '0-1', opening: 'French Defense' }),
      // To their level.
      ...played(5, { opening: 'Italian Game', result: '1-0' }),
      ...played(5, { opening: 'Italian Game', result: '0-1' }),
      // Too few, or saying too little.
      ...played(9, { opening: 'Vienna Game', result: '0-1' }),
      ...played(12, { opening: 'Ruy Lopez', result: '0-1', against: undefined }),
      ...played(12, { opening: 'Slav Defense' }),
    ];
    expect(weakIn(games)).toEqual([
      {
        name: 'French Defense',
        side: 'white',
        games: 12,
        score: 0.25,
        expected: 0.5,
        strays: expect.closeTo(0.144),
      },
    ]);
  });

  it('asks more of a gap over few games, which luck alone can make', () => {
    const french = (won: number, lost: number) => [
      ...played(won, { opening: 'French Defense', result: '1-0' }),
      ...played(lost, { opening: 'French Defense', result: '0-1' }),
    ];
    // 40% either way, where the ratings predict 50%.
    expect(weakIn(french(4, 6))).toEqual([]);
    expect(weakIn(french(40, 60))).toMatchObject([{ games: 100, score: 0.4 }]);
  });

  it('takes a gap of 5 points as one, however its numbers round', () => {
    const slight = [
      ...played(180, { opening: 'French Defense', result: '1-0' }),
      ...played(220, { opening: 'French Defense', result: '0-1' }),
    ];
    expect(weakIn(slight)).toMatchObject([{ games: 400, score: 0.45 }]);
  });

  it('puts less down to luck where the players were far apart', () => {
    const french = (won: number, lost: number, against: number) => [
      ...played(won, { opening: 'French Defense', result: '1-0', against }),
      ...played(lost, { opening: 'French Defense', result: '0-1', against }),
    ];
    // Three of ten where half are predicted: luck among equals, but not where five should be won and five lost.
    expect(weakIn(french(3, 7, 1500))).toEqual([]);
    expect(weakIn([...french(3, 2, 1100), ...french(0, 5, 1900)])).toMatchObject([
      { games: 10, score: 0.3, expected: expect.closeTo(0.5) },
    ]);
  });

  it('expects less against stronger players', () => {
    const lost = played(40, { opening: 'French Defense', result: '0-1', against: 1900 });
    expect(weakIn(lost)[0].expected).toBeCloseTo(0.09);
  });
});

it.each([
  ['Scandinavian Defense: Mieses-Kotroc Variation', 'Scandinavian Defense'],
  ["Queen's Gambit Declined: Exchange Variation", "Queen's Gambit Declined"],
  ['Ruy Lopez', 'Ruy Lopez'],
  ['Caro Kann Defense Advance Variation', 'Caro Kann Defense'],
  ['Queens Gambit Accepted Old Variation', 'Queens Gambit Accepted'],
  ['Italian Game Two Knights Defense', 'Italian Game'],
])('takes %s for the %s', (name, family) => {
  expect(openingFamily(name)).toBe(family);
});

it('names an opening as they meet it', () => {
  expect(openingAs({ name: 'Scandinavian Defense', side: 'white' })).toBe(
    'Against the Scandinavian',
  );
  expect(openingAs({ name: 'Scandinavian Defense', side: 'black' })).toBe(
    'Scandinavian Defense, as Black',
  );
  expect(openingAs({ name: 'Italian Game', side: 'white' })).toBe('Italian Game, as White');
});
