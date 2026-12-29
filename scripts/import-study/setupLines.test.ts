import { describe, expect, it } from '@jest/globals';

import { settledAnalysis } from '@/evaluation/evaluation';
import type { SetupNode } from '@/lesson/lesson';
import type { OurTurn, TheirTurn } from '@/opportunity/lines';
import { at as reached, emptyEstimate } from '@/opportunity/opportunity.fixture';
import { OPENING } from '@/opportunity/setups.fixture';
import { maiaReplies, repliesFrom, type SourceReplies } from '@/opportunity/walk';

import { choiceOrder, mergeLines, withAnswers, withBestDefence, withGames } from './setupLines';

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

  it('lets the next band choose where 1400 stopped open, as no choice', () => {
    const at1400: TheirTurn = { replies: [reply('a', open)] };
    const at1200: TheirTurn = { replies: [reply('a', ours('x', reply('p', open)))] };
    const { lines, differing } = mergeLines([undefined, at1200, at1400], ORDER);
    expect(lines).toEqual({
      moves: [{ uci: 'a', then: { moves: [{ uci: 'x', then: { moves: [{ uci: 'p' }] } }] } }],
    });
    expect(differing).toBe(0);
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

  it('counts a band that chose another move where the chosen line ends', () => {
    const won: OurTurn = { end: { kind: 'won', score: 0.9 }, uci: 'w' };
    const at1400: TheirTurn = { replies: [reply('a', won)] };
    const at1200: TheirTurn = { replies: [reply('a', ours('x', reply('p', open)))] };
    // 1000 stops with the same move, which is no other choice.
    const at1000: TheirTurn = { replies: [reply('a', { end: { kind: 'open' }, uci: 'w' })] };
    const { lines, differing } = mergeLines([at1000, at1200, at1400], ORDER);
    expect(lines).toEqual({ moves: [{ uci: 'a', then: { moves: [{ uci: 'w' }], end: 'won' } }] });
    expect(differing).toBe(1);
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

describe('withBestDefence', () => {
  const lines = { moves: [{ uci: 'a', then: { moves: [{ uci: 'x' }] } }, { uci: 'b' }] };
  const best = (uci: string) => settledAnalysis({ score: 0.6, pawns: 0.5 }, uci);

  it("puts White's best-play score after the full search's best defence", () => {
    expect(withBestDefence(lines, best('a')).moves[0]).toEqual({
      uci: 'a',
      then: { moves: [{ uci: 'x' }], bestPlay: 0.6 },
    });
  });

  it("adds the best defence where no band's walk played it", () => {
    expect(withBestDefence(lines, best('c')).moves).toEqual([
      ...lines.moves,
      { uci: 'c', then: { moves: [], bestPlay: 0.6 } },
    ]);
  });
});

// After 5.d3 Bc5: White's 6.Be2 and 6.Bg5, then 6...Nxe4 and White's 7.Bxd8.
const setup = { ...reached(`${OPENING} d3 Bc5`), reach: 1 };
const uciOf = (sans: string) => reached(`${OPENING} d3 Bc5 ${sans}`).line.at(-1)!;

describe('withGames', () => {
  type Answer = (node: { key: string }, band: number) => SourceReplies | undefined;
  /** `replies` as `withGames` asks them, with Maia's `estimate` (none, by default). */
  const counting = (replies: Answer, estimate: Answer = emptyEstimate) => ({
    replies,
    estimate,
  });
  const afterNxe4 = reached(`${OPENING} d3 Bc5 Bg5 Nxe4`).key;
  const lines = {
    moves: [
      {
        uci: uciOf('Bg5'),
        then: {
          moves: [{ uci: uciOf('Bg5 Nxe4'), then: { moves: [{ uci: uciOf('Bg5 Nxe4 Bxd8') }] } }],
        },
      },
      { uci: uciOf('Be2') },
    ],
  };
  // The first band plays 6.Bg5 300 times in 1,000, the second 50 times, too few to count after it.
  const answers = (key: string, band: number) =>
    key === setup.key
      ? repliesFrom(key, {
          counts: band
            ? { [uciOf('Be2')]: 500, [uciOf('Bg5')]: 50 }
            : { [uciOf('Be2')]: 700, [uciOf('Bg5')]: 300 },
          total: 1000,
        })
      : repliesFrom(key, { counts: { [uciOf('Bg5 Nxe4 Bxd8')]: 120 }, total: 300 });

  it("counts each band's games, the most played over every band first, asking only where enough of the band's games reach", () => {
    const asked: string[] = [];
    const known = new Set<string>();
    const asking =
      (kind: string, answer: (key: string, band: number) => SourceReplies): Answer =>
      ({ key }, band) => {
        const id = `${kind} ${band} ${key}`;
        if (known.has(id)) return answer(key, band);
        asked.push(id);
        return undefined;
      };
    const bxd8 = uciOf('Bg5 Nxe4 Bxd8');
    const counted = counting(
      asking('replies', answers),
      asking('estimate', () => maiaReplies({ [bxd8]: 0.4 }, 1500)),
    );
    const round = () => {
      const result = withGames(lines, setup, 2, counted);
      const ids = [...asked];
      ids.forEach((id) => known.add(id));
      asked.length = 0;
      return { result, ids };
    };
    // Each call answers the asks before it, a level of the tree at a time.
    expect(round()).toEqual({
      result: undefined,
      ids: [`replies 0 ${setup.key}`, `replies 1 ${setup.key}`],
    });
    // Only 50 games of the second band play 6.Bg5, under MIN_GAMES, so its games aren't asked after it:
    // Maia's estimate stands in.
    expect(round()).toEqual({
      result: undefined,
      ids: [`replies 0 ${afterNxe4}`, `estimate 0 ${afterNxe4}`, `estimate 1 ${afterNxe4}`],
    });
    expect(round().result).toEqual({
      games: [1000, 1000],
      moves: [
        { uci: uciOf('Be2'), games: [700, 500] },
        {
          uci: uciOf('Bg5'),
          games: [300, 50],
          then: {
            moves: [
              {
                uci: uciOf('Bg5 Nxe4'),
                then: {
                  games: [300, 0],
                  moves: [{ uci: bxd8, games: [120, 0], estimate: [0.4, 0.4] }],
                },
              },
            ],
          },
        },
      ],
    });
  });

  const answered = counting((node, band) => answers(node.key, band));

  it("drops the moves no band's games play, but the set-up's best defence", () => {
    const unplayed = {
      moves: [
        ...lines.moves,
        // Stockfish's 6.h3 finished a line, and its 6.Nc3 is the best defence; no game plays either.
        { uci: uciOf('h3'), then: { moves: [{ uci: uciOf('h3 Nxe4') }] } },
        { uci: uciOf('Nc3'), then: { moves: [], bestPlay: 0.5 } },
      ],
    };
    expect(withGames(unplayed, setup, 2, answered)?.moves.map(({ uci }) => uci)).toEqual(
      ['Be2', 'Bg5', 'Nc3'].map(uciOf),
    );
  });

  it('ends a line with the punishing move where no game plays a reply after it', () => {
    const unplayedAfter = {
      moves: [
        {
          uci: uciOf('Bg5'),
          then: {
            moves: [{ uci: uciOf('Bg5 Nxe4'), then: { moves: [{ uci: uciOf('Bg5 Nxe4 Be3') }] } }],
          },
        },
      ],
    };
    expect(withGames(unplayedAfter, setup, 2, answered)?.moves[0].then).toEqual({
      moves: [{ uci: uciOf('Bg5 Nxe4') }],
    });
  });

  it("reads Maia's estimate where too few of a band's games reach a position", () => {
    const bxd8 = uciOf('Bg5 Nxe4 Bxd8');
    const thin: Answer = ({ key }, band) =>
      key === setup.key
        ? answers(key, band)
        : repliesFrom(key, { counts: { [bxd8]: 12 }, total: 30 });
    const maia = (share: number) => counting(thin, () => maiaReplies({ [bxd8]: share }, 1500));
    // 7.Bxd8 is 12 games of 30, too few to judge: Maia's 30% keeps it, and its 1% drops it.
    expect(withGames(lines, setup, 2, maia(0.3))?.moves[1].then?.moves[0].then).toEqual({
      games: [30, 0],
      moves: [{ uci: bxd8, games: [12, 0], estimate: [0.3, 0.3] }],
    });
    expect(withGames(lines, setup, 2, maia(0.01))?.moves[1].then).toEqual({
      moves: [{ uci: uciOf('Bg5 Nxe4') }],
    });
  });

  // 6.Qe2 Qe7 7.Qd1 Qd8 comes back to the set-up.
  const shuffle = ['Qe2', 'Qe2 Qe7', 'Qe2 Qe7 Qd1', 'Qe2 Qe7 Qd1 Qd8'].map(uciOf);
  const everyone = counting((node) =>
    repliesFrom(node.key, {
      counts: Object.fromEntries(shuffle.map((uci) => [uci, 500])),
      total: 1000,
    }),
  );

  /** The line playing `ucis` one after another, ending with `end`. */
  const chain = ([uci, ...rest]: readonly string[], end?: SetupNode['end']): SetupNode =>
    rest.length
      ? { moves: [{ uci, then: chain(rest, end) }] }
      : { moves: [{ uci }], ...(end && { end }) };

  it('ends a line that comes back to a position it passed', () => {
    const [qe2, , , qd8] = shuffle;
    const ends = withGames(chain([...shuffle, qe2]), setup, 1, everyone)!.moves[0].then!.moves[0]
      .then!.moves[0];
    expect(ends.then).toEqual({ moves: [{ uci: qd8 }] });
  });

  it('ends a line with a win where every reply kept ends in one at once', () => {
    const [, qe7] = shuffle;
    expect(withGames(chain(shuffle, 'won'), setup, 1, everyone)!.moves[0].then).toEqual({
      moves: [{ uci: qe7 }],
      end: 'won',
    });
  });

  it('keeps the replies after a win where one is another mistake', () => {
    const [qe2, qe7, qd1, qd8] = shuffle;
    const mistaken: SetupNode = {
      moves: [{ uci: qe2, then: chain([qe7, qd1, qd8], 'won') }],
    };
    const [reply] = mistaken.moves[0].then!.moves[0].then!.moves;
    const withMistake = {
      moves: [
        { uci: qe2, then: { moves: [{ uci: qe7, then: { moves: [{ ...reply, cost: 0.3 }] } }] } },
      ],
    };
    const ours = withGames(withMistake, setup, 1, everyone)!.moves[0].then!;
    expect(ours.end).toBeUndefined();
    expect(ours.moves[0].then?.moves[0].cost).toBe(0.3);
  });
});

describe('withAnswers', () => {
  it('answers each mistake whose line stopped open with the reply that punishes it', () => {
    const lines = { moves: [{ uci: uciOf('Bg5'), cost: 0.5 }, { uci: uciOf('Be2') }] };
    expect(withAnswers(lines, setup, () => uciOf('Bg5 Nxe4'))).toEqual({
      moves: [
        { uci: uciOf('Bg5'), cost: 0.5, then: { moves: [{ uci: uciOf('Bg5 Nxe4') }] } },
        { uci: uciOf('Be2') },
      ],
    });
  });
  it('answers a mistake deeper in a line', () => {
    const [bg5, nxe4, bxd8, bxf2] = ['Bg5', 'Bg5 Nxe4', 'Bg5 Nxe4 Bxd8', 'Bg5 Nxe4 Bxd8 Bxf2+'].map(
      uciOf,
    );
    const deep = (then?: SetupNode) => ({
      moves: [
        {
          uci: bg5,
          then: {
            moves: [
              { uci: nxe4, then: { moves: [{ uci: bxd8, cost: 0.4, ...(then && { then }) }] } },
            ],
          },
        },
      ],
    });
    expect(withAnswers(deep(), setup, () => bxf2)).toEqual(deep({ moves: [{ uci: bxf2 }] }));
  });
});
