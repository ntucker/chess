import { describe, expect, it } from '@jest/globals';

import { type Analysis, SKETCH_DEPTH } from '@/evaluation/evaluation';
import { keyTurn, lineSans, sanToUci } from '@/game/replay';
import type { SetupEnds } from '@/lesson/lesson';

import type { OurTurn, TheirTurn } from './lines';
import { at, emptyEstimate, type Lines, search, START } from './opportunity.fixture';
import {
  estimateSetups,
  findSetups,
  measureSetup,
  setupPayoff,
  type SetupResult,
  setupTrapped,
  setupWorth,
} from './setups';
import { answering, BE2, deeper, known, OPENING, stafford } from './setups.fixture';
import { type Answers, maiaReplies, personReplies, type Request, type Spot } from './walk';

/** The ends `lines` sum to, as `SetupEnds`: each line's chance is the product of the replies' weights on it. */
function endsOfLines(lines: TheirTurn): SetupEnds {
  let won = 0;
  let concrete = 0;
  let open = 0;
  let cost = 0;
  const walk = (turn: TheirTurn | OurTurn, chance: number, spent: number): void => {
    if ('end' in turn) {
      if (turn.end.kind === 'pending') throw new Error('A measured line is never pending');
      if (turn.end.kind === 'open') {
        open += chance;
        cost += chance * spent;
      } else {
        won += chance;
        concrete += chance * turn.end.score;
      }
    } else if ('replies' in turn) {
      for (const { weight, then } of turn.replies) walk(then, chance * weight, spent);
    } else walk(turn.then, chance, spent + turn.cost);
  };
  walk(lines, 1, 0);
  return { won, score: won ? concrete / won : 0, cost: open ? cost / open : 0 };
}

const run = (answers: Answers) =>
  findSetups({ start: START, line: at(OPENING).line, side: 'black', answers });

/**
 * `from`'s answers to the requests in `asked` (`answer` adds them), as a host
 * gives them: `searched` reads each search asked for, `full` or not.
 */
function answeringAsked(
  from: Answers,
  searched: (spot: Spot, full: boolean) => Analysis | undefined = (spot) => from.analysis(spot),
) {
  const asked = new Set<string>();
  const has = (kind: Request['kind'], { key }: Spot) => asked.has(`${kind} ${key}`);
  const answers: Answers = {
    replies: (spot) => (has('replies', spot) ? from.replies(spot) : undefined),
    estimate: from.estimate,
    analysis: (spot) =>
      has('full', spot) || has('sketch', spot) ? searched(spot, has('full', spot)) : undefined,
  };
  const answer = (requests: readonly Request[]) => {
    for (const { kind, spot } of requests) asked.add(`${kind} ${spot.key}`);
  };
  return { answers, answer };
}

/**
 * `walk` called again, answering what it asks for from `from`, until it asks
 * for nothing (or 50 rounds); a full search asked for comes from `fulls` where
 * it has one, as a host's deeper search replaces its sketch.
 */
function settle(
  walk: (answers: Answers) => SetupResult,
  from: Answers = known,
  fulls = new Map<string, Analysis>(),
): SetupResult {
  const { answers, answer } = answeringAsked(
    from,
    (spot, full) => (full && fulls.get(spot.key)) || from.analysis(spot),
  );
  let result = walk(answers);
  for (let round = 0; result.requests.length && round < 50; round++) {
    answer(result.requests);
    result = walk(answers);
  }
  return result;
}

/** The last move of `sans`. */
const uci = (sans: string) => at(sans).line.at(-1)!;

describe('setupPayoff and setupTrapped', () => {
  const ends = { won: 0.4, score: 0.9, cost: 0.02 };

  it('pays a gambit back before it counts: open lines at the set-up less our later costs, over the before score', () => {
    expect(setupPayoff(ends, { setup: 0.35, before: 0.5, board: 0.5 })).toBeCloseTo(0.058);
    expect(setupTrapped(ends, { before: 0.5, board: 0.5 })).toBe(0.4);
  });

  it('counts from the board where it stands higher than before the entering move', () => {
    expect(setupPayoff(ends, { setup: 0.35, before: 0.5, board: 0.55 })).toBeCloseTo(0.008);
    // Concrete lines that don't clear the baseline trap nothing.
    expect(setupTrapped(ends, { before: 0.5, board: 0.95 })).toBe(0);
  });
});

describe('findSetups', () => {
  it('scores a set-up by reach × payoff, from the higher of the board and the move before', () => {
    const { setups, board, requests } = run(known);
    expect(requests).toEqual([]);
    expect(board).toBeCloseTo(0.4);
    expect(setups).toHaveLength(1);
    const [setup] = setups;
    expect(setup.line).toEqual(at(`${OPENING} d3 Bc5`).line.slice(-2));
    expect(setup.mistakes).toEqual([
      { uci: at(`${OPENING} d3 Bc5 Bg5`).line.at(-1), share: 0.3, cost: 0.55 },
    ]);
    // 30% of lines mate (1), 70% stay open at the set-up's 45%, over the 45% before 5...Bc5.
    expect(setup.reach).toBeCloseTo(0.6);
    expect(setup.ends).toEqual({ won: 0.3, score: 1, cost: 0 });
    expect(setup.payoff).toBeCloseTo(0.3 + 0.7 * 0.45 - 0.45);
    expect(setup.trapped).toBeCloseTo(0.3);
    expect(setup.trapped * setup.gain).toBeCloseTo(setup.payoff);
    expect(setup.score).toBeCloseTo(0.6 * setup.payoff);
  });

  it('asks for what it lacks and settles on the same set-ups', () => {
    const result = settle(run);
    expect(result.requests).toEqual([]);
    expect(result.setups).toEqual(run(known).setups);
  });

  it('reads Maia alone at a set-up too few games reach', () => {
    // 60 games reach 5...Bc5, where Maia has 30% of White players playing 6.Bg5.
    const { games, answers: counted } = answering(stafford);
    games(OPENING, { d3: 60, Nc3: 40 });
    const setup = at(`${OPENING} d3 Bc5`);
    const uci = (san: string) => sanToUci(setup.pos, san)!;
    const asked: string[] = [];
    const { setups } = run({
      ...counted,
      replies: (spot) => {
        asked.push(spot.key);
        return counted.replies(spot);
      },
      estimate: ({ key }) => ({
        shares: key === setup.key ? { [uci('Be2')]: 0.7, [uci('Bg5')]: 0.3 } : {},
      }),
    });
    expect(setups.map(({ mistakes }) => mistakes.map((mistake) => mistake.uci))).toEqual([
      [uci('Bg5')],
    ]);
    expect(asked).not.toContain(setup.key);
  });

  it('says it was cut short where the budget runs out on the lines, past the walk', () => {
    // The walk stops at the set-up, two plies on; its lines go on from there.
    const within = (sketches: number, sketched = new Set<string>()) => {
      const analysis = (spot: Spot) => {
        sketched.add(spot.key);
        return known.analysis(spot);
      };
      const { line } = at(OPENING);
      const answers = { ...known, analysis };
      const limits = { maxPlies: 2, sketches };
      return findSetups({ start: START, line, side: 'black', answers, limits });
    };
    const read = new Set<string>();
    expect(within(Infinity, read).setups).toHaveLength(1);
    // Every position read but the board's, whose full search the budget doesn't count.
    const enough = read.size - 1;
    expect(within(enough)).toMatchObject({ cut: false, setups: [expect.anything()] });
    expect(within(enough - 1)).toMatchObject({ cut: true, setups: [] });
  });

  it("judges a set-up's mistakes by the games once another way in lifts it past Maia's estimate", () => {
    // 1.Nf3 d5 2.d4 Nf6 is first reached with 60 games, where Maia sees only 3.c4;
    // 1.d4 d5 2.Nf3 brings 2,000, where 30% play 3.Bg5?, which walks into mate.
    const { games, lines, answers: counted } = answering();
    games('', { Nf3: 900, d4: 100 });
    games('Nf3 d5', { d4: 60, c4: 60 });
    games('d4 d5', { Nf3: 2000 });
    games('Nf3 d5 d4 Nf6', { c4: 700, Bg5: 300 });
    lines('', [['Nf3', 0.6]]);
    for (const sans of ['Nf3', 'd4']) lines(sans, [['d5', 0.55]]);
    lines('Nf3 d5 c4', [['e6', 0.55]]);
    lines('Nf3 d5 d4', [['Nf6', 0.55]]);
    lines('Nf3 d5 d4 Nf6', [['c4', 0.55]]);
    lines('Nf3 d5 d4 Nf6 Bg5', [['Ne4', '#-3']]);
    const setup = at('Nf3 d5 d4 Nf6');
    const answers: Answers = {
      ...counted,
      estimate: ({ key }) => ({
        shares: key === setup.key ? { [sanToUci(setup.pos, 'c4')!]: 1 } : {},
      }),
    };
    const { setups } = findSetups({ start: START, line: [], side: 'black', answers });
    expect(setups.map(({ mistakes }) => mistakes)).toEqual([
      [{ uci: sanToUci(setup.pos, 'Bg5'), share: 0.3, cost: 0.55 }],
    ]);

    // Walked under Maia's 3.e3 before the lift, a set-up no game reaches once the counts drop 3.e3.
    const e3 = 'Nf3 d5 d4 Nf6 e3';
    lines(e3, [['Bf5', 0.55]]);
    lines(`${e3} Bf5`, [['Bd3', 0.55]]);
    lines(`${e3} Bf5 Qd3`, [['Bxd3', '#-3']]);
    const share = (sans: string, played: Record<string, number>) =>
      Object.fromEntries(
        Object.entries(played).map(([san, n]) => [sanToUci(at(sans).pos, san)!, n]),
      );
    const maia: Record<string, Record<string, number>> = {
      [setup.key]: share('Nf3 d5 d4 Nf6', { c4: 0.5, e3: 0.5 }),
      [at(`${e3} Bf5`).key]: share(`${e3} Bf5`, { Bd3: 0.5, Qd3: 0.5 }),
    };
    const dropped = findSetups({
      start: START,
      line: [],
      side: 'black',
      answers: { ...counted, estimate: ({ key }) => ({ shares: maia[key] ?? {} }) },
    });
    expect(dropped.setups.map(({ mistakes }) => mistakes[0].uci)).toEqual([
      sanToUci(setup.pos, 'Bg5'),
    ]);
  });
});

describe('setupWorth', () => {
  it('keeps a set-up that traps something and pays over the floor, with its gain', () => {
    expect(setupWorth({ payoff: 0.06, trapped: 0.4 }, 0.01)).toEqual({
      payoff: 0.06,
      trapped: 0.4,
      gain: 0.06 / 0.4,
    });
    expect(setupWorth({ payoff: 0.06, trapped: 0 }, 0.01)).toBeUndefined();
    expect(setupWorth({ payoff: 0.01, trapped: 0.4 }, 0.01)).toBeUndefined();
  });
});

describe('the lines a set-up keeps', () => {
  const SETUP = `${OPENING} d3 Bc5`;

  it('keeps each reply walked from the set-up, with its share, its mistake and its end', () => {
    expect(run(known).setups[0].lines).toEqual({
      replies: [
        { uci: uci(BE2), share: 0.7, weight: 0.7, then: { end: { kind: 'open' } } },
        {
          uci: uci(`${SETUP} Bg5`),
          share: 0.3,
          weight: 0.3,
          cost: 0.55,
          then: { end: { kind: 'mate', score: 1 }, uci: uci(`${SETUP} Bg5 Nxe4`) },
        },
      ],
    });
  });

  it('keeps every mistake on a line, past the set-up too, with the move that answers each', () => {
    const [setup] = run(deeper).setups;
    expect(setup.lines).toMatchObject({
      replies: [
        {
          uci: uci(BE2),
          then: {
            uci: uci(`${BE2} h5`),
            cost: 0,
            then: {
              replies: [
                { uci: uci(`${BE2} h5 c3`), share: 0.6, then: { end: { kind: 'open' } } },
                {
                  uci: uci(`${BE2} h5 O-O`),
                  share: 0.4,
                  cost: 0.55,
                  then: { end: { kind: 'mate' }, uci: uci(`${BE2} h5 O-O Ng4`) },
                },
              ],
            },
          },
        },
        { uci: uci(`${SETUP} Bg5`), cost: 0.55 },
      ],
    });
    expect(setup.lines).not.toHaveProperty('replies.0.then.then.replies.0.cost');
  });

  it("plays the move whose lines score best, not the one our side's guide or Stockfish lists first", () => {
    // Stockfish and the guide both put 6...a6 first, but only 6...h5 sets the second trap.
    const guided: Answers = {
      ...deeper,
      analysis: (spot) =>
        spot.key === at(BE2).key
          ? search(BE2, [
              ['a6', 0.55],
              ['h5', 0.55],
            ])
          : deeper.analysis(spot),
      guideMoves: (spot) =>
        spot.key === at(BE2).key ? [uci(`${BE2} a6`), uci(`${BE2} h5`)] : undefined,
    };
    expect(run(guided).setups[0].lines).toHaveProperty('replies.0.then.uci', uci(`${BE2} h5`));
  });

  it("keeps the guide's move unless another does 5 points better", () => {
    // Without the second trap, 6...h5 and 6...a6 score alike: Stockfish lists 6...h5 first, the guide 6...a6.
    const guided: Answers = {
      ...known,
      analysis: (spot) =>
        spot.key === at(BE2).key
          ? search(BE2, [
              ['h5', 0.55],
              ['a6', 0.55],
            ])
          : known.analysis(spot),
      guideMoves: (spot) => (spot.key === at(BE2).key ? [uci(`${BE2} a6`)] : undefined),
    };
    expect(run(guided).setups[0].lines).toHaveProperty('replies.0.then.uci', uci(`${BE2} a6`));
    expect(run({ ...guided, guideMoves: undefined }).setups[0].lines).toHaveProperty(
      'replies.0.then.uci',
      uci(`${BE2} h5`),
    );
    // 6...h5 4 points better keeps the guide's 6...a6; 6 points better, it is played.
    const better = (h5: number): Answers => ({
      ...guided,
      analysis: (spot) =>
        spot.key === at(BE2).key
          ? search(BE2, [
              ['h5', 0.55 - h5],
              ['a6', 0.55],
            ])
          : known.analysis(spot),
    });
    expect(run(better(0.04)).setups[0].lines).toHaveProperty(
      'replies.0.then.uci',
      uci(`${BE2} a6`),
    );
    expect(run(better(0.06)).setups[0].lines).toHaveProperty(
      'replies.0.then.uci',
      uci(`${BE2} h5`),
    );
  });

  it('reads the full search where a mistake was confirmed, over the sketch', () => {
    // Confirming 7.O-O searches the position after it in full, and that search mates with 7...Qd4.
    const castled = `${BE2} h5 O-O`;
    const sketched: Answers = {
      ...deeper,
      analysis: (spot) =>
        spot.key === at(castled).key ? search(castled, [['Ng4', '#-4']]) : deeper.analysis(spot),
    };
    const fulls = new Map([[at(castled).key, search(castled, [['Qd4', '#-3']], true)]]);
    const { lines } = settle(run, sketched, fulls).setups[0];
    expect(lines).toHaveProperty('replies.0.then.then.replies.1.then.uci', uci(`${castled} Qd4`));
  });

  it("sums to the set-up's ends", () => {
    for (const answers of [known, deeper]) {
      const { ends, lines } = run(answers).setups[0];
      expect(lines && endsOfLines(lines)).toEqual(ends);
    }
  });

  it('asks for what it lacks and settles on the same lines', () => {
    expect(settle(run, deeper).setups).toEqual(run(deeper).setups);
  });
});

/** The replies on `lines` after `moves`, theirs and ours in turn. */
function repliesAfter(lines: TheirTurn, [theirs, ours, ...rest]: readonly string[]) {
  const replies = 'replies' in lines ? lines.replies : [];
  if (theirs === undefined) return replies;
  const next = replies.find((reply) => reply.uci === theirs)?.then;
  if (!next || !('then' in next) || next.uci !== ours) throw new Error(`No line by ${theirs}`);
  return repliesAfter(next.then, rest);
}

describe('measureSetup', () => {
  const SET_UP = at(`${OPENING} d3 Bc5`);
  const BG5 = uci(`${OPENING} d3 Bc5 Bg5`);
  const BE2_REPLY = uci(`${OPENING} d3 Bc5 Be2`);
  /** The Stafford's 5...Bc5 where Maia at 1500 expects the mistake 6.Bg5 at `share`, and 6.Be2 otherwise. */
  const expecting = (share: number) => {
    const answers: Answers = {
      ...known,
      replies: ({ key }) =>
        maiaReplies(key === SET_UP.key ? { [BE2_REPLY]: 1 - share, [BG5]: share } : {}, 1500),
    };
    const input = { start: START, side: 'black', answers } as const;
    return { setup: measureSetup({ ...input, line: SET_UP.line }).setup, input, line: SET_UP.line };
  };
  const measure = (sans: string) =>
    measureSetup({ start: START, line: at(sans).line, side: 'black', answers: known });

  it('measures the set-up a move enters, from the position before it', () => {
    const { setup, requests } = measure(`${OPENING} d3 Bc5`);
    expect(requests).toEqual([]);
    expect(setup?.ends).toEqual({ won: 0.3, score: 1, cost: 0 });
    expect(setup?.lines).toEqual(run(known).setups[0].lines);
    expect(setup?.reach).toBe(1);
    expect(setup?.payoff).toBeCloseTo(0.3 + 0.7 * 0.45 - 0.45);
  });

  it('measures a move Stockfish ranks below the gambit floor, and finds none where no reply is a mistake', () => {
    // 5...Be7's one reply, 6.Be2, gives nothing away; 5...h6 enters a position no one has played.
    expect(measure(`${OPENING} d3 Be7`).setup).toBeUndefined();
    expect(measure(`${OPENING} d3 h6`)).toEqual({ setup: undefined, whole: true, requests: [] });
  });

  it("counts the part of Maia's share of a mistake its players make, and the rest as the best defence", () => {
    const { setup, input, line } = expecting(0.3);
    // 1500-rated players make three quarters of the mistakes Maia expects of them.
    expect(setup?.mistakes.map(({ share }) => share)).toEqual([0.3 * 0.75]);
    expect(setup?.trapped).toBeCloseTo(0.225, 10);
    const { lines } = setup!;
    expect(
      'replies' in lines! && lines.replies.map(({ share, weight }) => [share, weight]),
    ).toEqual([
      [0.7, expect.closeTo(0.775, 10)],
      [0.3 * 0.75, expect.closeTo(0.225, 10)],
    ]);
    const { setups } = estimateSetups({ ...input, line: line.slice(0, -1) });
    expect(setups[0].trapped).toBeCloseTo(0.225, 10);
  });

  it("keeps a mistake by Maia's own share of it, before counting only a part", () => {
    expect(expecting(0.05).setup?.mistakes.map(({ share }) => share)).toEqual([0.05 * 0.75]);
    expect(expecting(0.049).setup).toBeUndefined();
  });

  /** The shares Maia gives 3...b6, a mistake, by each move order into the position before it. */
  it.each([
    { sicilian: 0.6, pirc: 0.2 },
    { sicilian: 0.04, pirc: 0.2 },
    { sicilian: 0.2, pirc: 0.04 },
  ])(
    'counts a mistake at the share of the move order it is on: $sicilian and $pirc',
    ({ sicilian, pirc }) => {
      const ORDERS = { 'e4 c5 Nf3 d6 d4': sicilian, 'e4 d6 Nf3 c5 d4': pirc };
      const { lines: searched, answers } = answering();
      searched('', [['e4', 0.55]]);
      searched('e4', [['c5', 0.55]]);
      searched('e4 g5', [['d4', '#3']]);
      for (const [sans, best] of [
        ['e4 c5', 'Nf3'],
        ['e4 d6', 'Nf3'],
        ['e4 c5 Nf3', 'd6'],
        ['e4 d6 Nf3', 'c5'],
        ['e4 c5 Nf3 d6', 'd4'],
        ['e4 c5 Nf3 d6 d4', 'cxd4'],
        ['e4 c5 Nf3 d6 d4 cxd4', 'Nxd4'],
        ['e4 c5 Nf3 d6 d4 cxd4 Nxd4', 'Nf6'],
      ])
        searched(sans, [[best, 0.55]]);
      searched('e4 c5 Nf3 d6 d4 b6', [['dxc5', '#3']]);
      const byLine = new Map(
        Object.entries<Record<string, number>>({
          e4: { c5: 0.4, d6: 0.4, g5: 0.2 },
          'e4 c5 Nf3': { d6: 1 },
          'e4 d6 Nf3': { c5: 1 },
          ...Object.fromEntries(
            Object.entries(ORDERS).map(([sans, b6]) => [sans, { cxd4: 1 - b6, b6 }]),
          ),
        }).map(([sans, shares]) => [
          at(sans).line.join(' '),
          Object.fromEntries(
            Object.entries(shares).map(([san, share]) => [uci(`${sans} ${san}`), share]),
          ),
        ]),
      );
      const { setup } = measureSetup({
        start: START,
        line: at('e4').line,
        side: 'white',
        answers: {
          ...answers,
          replies: ({ line }) => maiaReplies(byLine.get(line.join(' ')) ?? {}, 1500),
        },
      });
      const last = Object.entries(ORDERS).map(([sans, raw]) => ({
        raw,
        replies: repliesAfter(setup!.lines!, at(sans).line.slice(1)),
      }));
      for (const { raw, replies } of last) {
        const counted = raw < 0.05 ? 0 : raw * 0.75;
        const b6 = replies.find((reply) => reply.uci === uci('e4 c5 Nf3 d6 d4 b6'));
        expect([b6?.share ?? 0, b6?.weight ?? 0]).toEqual([
          expect.closeTo(counted, 10),
          expect.closeTo(counted, 10),
        ]);
        expect(replies.reduce((sum, { weight }) => sum + weight, 0)).toBeCloseTo(1, 10);
      }
    },
  );

  describe("with one person's games", () => {
    const BC5 = `${OPENING} d3 Bc5`;
    const { lines, answers } = answering(stafford);
    // 6.h3 h5 7.Bg5 and 6.Be2 h5 7.O-O get mated too, 7.c3 doesn't.
    for (const [sixth, score, falls] of [
      ['h3', 0.35, 'Bg5'],
      ['Be2', 0.55, 'O-O'],
    ] as const) {
      lines(`${BC5} ${sixth}`, [['h5', score]]);
      lines(`${BC5} ${sixth} h5`, [['c3', score]]);
      lines(`${BC5} ${sixth} h5 ${falls}`, [['Ng4', '#-4']]);
    }
    /** The set-up's Trapped and whether it rests on one game, by `theirs`, their games by line, and past them Maia's `guess`. */
    const trapped = (
      theirs: Record<string, Record<string, number>>,
      guess: Record<string, Record<string, number>> = {},
      walk: 'measured' | 'estimated' = 'measured',
    ) => {
      const { games, counts } = answering();
      for (const [sans, played] of Object.entries(theirs)) games(sans, played);
      const maia = new Map(
        Object.entries(guess).map(([sans, shares]) => {
          const { pos, key } = at(sans);
          const entries = Object.entries(shares).map(([san, n]) => [sanToUci(pos, san)!, n]);
          return [key, maiaReplies(Object.fromEntries(entries), 1500)];
        }),
      );
      const person: Answers = {
        ...answers,
        replies: ({ key }) =>
          personReplies(
            Object.entries(counts.get(key) ?? {}).map(([uci, n]) => ({ uci, games: n })),
          ),
        estimate: ({ key }) => maia.get(key) ?? emptyEstimate(),
      };
      const input = { start: START, side: 'black', answers: person } as const;
      const setup =
        walk === 'measured'
          ? measureSetup({ ...input, line: at(BC5).line }).setup
          : estimateSetups({ ...input, line: at(`${OPENING} d3`).line }).setups[0];
      return [Math.round(setup!.trapped * 1000) / 1000, setup!.trappedOnce];
    };

    it('says whether what they fall for rests on one of them', () => {
      for (const walk of ['measured', 'estimated'] as const) {
        expect(trapped({ [BC5]: { Bg5: 1, Nc3: 3 } }, {}, walk)).toEqual([0.25, true]);
        expect(trapped({ [BC5]: { Bg5: 2, Nc3: 2 } }, {}, walk)).toEqual([0.5, undefined]);
      }
      // Two mistakes, once each: 6.h3's line traps nobody unless they play 7.Bg5.
      const both = { [BC5]: { Bg5: 1, h3: 1, Nc3: 2 } };
      expect(trapped(both, {}, 'estimated')).toEqual([0.5, undefined]);
      expect(trapped(both)).toEqual([0.25, true]);
      expect(trapped({ ...both, [`${BC5} h3 h5`]: { Bg5: 1 } })).toEqual([0.5, undefined]);
    });

    it('counts what the best defence stands for, where they never played it', () => {
      // 6.Be2 has the weight of the two replies too rare to walk: 2 of 25 games.
      const theirs = {
        [BC5]: { Nc3: 21, h3: 2, a3: 1, a4: 1 },
        [`${BC5} h3 h5`]: { Bg5: 1, c3: 1 },
      };
      expect(trapped(theirs)).toEqual([0.04, true]);
      const castles = { [`${BC5} Be2 h5`]: { 'O-O': 0.5, c3: 0.5 } };
      // Maia's half castling counts at three quarters (`mistakesMade`).
      expect(trapped(theirs, castles)).toEqual([0.07, undefined]);
    });
  });

  it('finds none after a move that ends the game, or from a position where it is over', () => {
    expect(measure('f3 e5 g4 Qh4')).toEqual({ whole: true, requests: [] });
    const { line } = at('f3 e5 g4 Qh4');
    expect(
      measureSetup({ start: START, line: [...line, 'a2a3'], side: 'white', answers: known }),
    ).toEqual({ whole: true, requests: [] });
  });

  it("finds none where the move isn't the side's to play", () => {
    const line = at(`${OPENING} d3 Bc5`).line;
    expect(measureSetup({ start: START, line, side: 'white', answers: known })).toEqual({
      whole: true,
      requests: [],
    });
  });

  it('keeps a set-up that pays nothing, where the finder drops it', () => {
    // A 1% floor on the finder's list; here 30% mate against a board already worth 90%.
    const { lines, answers } = answering(stafford);
    lines(`${OPENING} d3`, [['Bc5', 0.1]]);
    const line = at(`${OPENING} d3 Bc5`).line;
    const { setup } = measureSetup({ start: START, line, side: 'black', answers });
    expect(setup?.payoff).toBeLessThan(0);
  });

  it('stops at the sketch budget it is given', () => {
    const line = at(`${OPENING} d3 Bc5`).line;
    const limits = { sketches: 0 };
    const input = { start: START, line, side: 'black', answers: known, limits } as const;
    expect(measureSetup(input)).toEqual({ whole: false, requests: [] });
  });

  it('asks for what it lacks and settles on the same measure', () => {
    const line = at(`${OPENING} d3 Bc5`).line;
    const walk = (answers: Answers) => {
      const { setup, requests } = measureSetup({ start: START, line, side: 'black', answers });
      return { setups: setup ? [setup] : [], requests, cut: false };
    };
    expect(settle(walk).setups[0]?.ends).toEqual({ won: 0.3, score: 1, cost: 0 });
  });

  it('ends a line that comes back to a position it went through, so a repeated one traps once', () => {
    // 6.Be3 Bb6 7.Bc1 Bc5 is the set-up again, where 30% would walk into mate again.
    const { games, lines, answers } = answering(stafford);
    const setUp = `${OPENING} d3 Bc5`;
    games(setUp, { Be3: 700, Bg5: 300 });
    lines(setUp, [['Be3', 0.55]]);
    lines(`${setUp} Be3`, [['Bb6', 0.55]]);
    games(`${setUp} Be3 Bb6`, { Bc1: 1000 });
    lines(`${setUp} Be3 Bb6`, [['Bc1', 0.55]]);
    lines(`${setUp} Be3 Bb6 Bc1`, [['Bc5', 0.55]]);
    const { line } = at(setUp);
    const { setup } = measureSetup({ start: START, line, side: 'black', answers });
    expect(setup?.ends).toEqual({ won: 0.3, score: 1, cost: 0 });
    expect(setup?.lines).toHaveProperty('replies.0.then.then.replies.0.then', {
      uci: 'b6c5',
      cost: 0,
      then: { end: { kind: 'open' } },
    });
  });

  it("leaves the guide's move for one that traps more, where the guide's only repeats", () => {
    // After 6.Be3 the guide's 6...Bb6 traps 8%, then 7.Bd2 Bd4 8.Be3 Bb6 is back; 6...Bd6 traps
    // 40%. Counted again each time round, the 8% would add up to within `GUIDE_MARGIN` of that.
    const { games, lines, answers } = answering(stafford);
    const setUp = `${OPENING} d3 Bc5`;
    games(setUp, { Be3: 920, Bg5: 80 });
    lines(setUp, [['Be3', 0.5]]);
    lines(`${setUp} Be3`, [
      ['Bd6', 0.5],
      ['Bb6', 0.5],
    ]);
    games(`${setUp} Be3 Bb6`, { Bd2: 920, Bg5: 80 });
    lines(`${setUp} Be3 Bb6`, [['Bd2', 0.5]]);
    lines(`${setUp} Be3 Bb6 Bg5`, [['Nxe4', '#-3']]);
    lines(`${setUp} Be3 Bb6 Bd2`, [['Bd4', 0.5]]);
    games(`${setUp} Be3 Bb6 Bd2 Bd4`, { Be3: 1000 });
    lines(`${setUp} Be3 Bb6 Bd2 Bd4`, [['Be3', 0.5]]);
    lines(`${setUp} Be3 Bb6 Bd2 Bd4 Be3`, [['Bb6', 0.5]]);
    games(`${setUp} Be3 Bd6`, { Be2: 600, Bg5: 400 });
    lines(`${setUp} Be3 Bd6`, [['Be2', 0.5]]);
    lines(`${setUp} Be3 Bd6 Bg5`, [['Nxe4', '#-3']]);
    const { line } = at(setUp);
    const fork = at(`${setUp} Be3`).key;
    const guideMoves = ({ key }: Spot) => (key === fork ? ['c5b6'] : []);
    const guided = { ...answers, guideMoves };
    const { setup } = measureSetup({ start: START, line, side: 'black', answers: guided });
    expect(setup?.lines).toHaveProperty('replies.0.then.uci', 'c5d6');
    expect(setup?.ends?.won).toBeCloseTo(0.08 + 0.92 * 0.4);
  });

  it('counts what follows a position by the line that reached it, where only one line went through it before', () => {
    // From 6.Be3 Bb6 7.Bd2 and 6.Bf4 Bb6 7.Bd2 alike, 7...Bc5 8.Be3 follows: back for the first
    // line, new for the second, which goes on to a last 30% of 9.Bg5.
    const { games, lines, answers } = answering(stafford);
    const setUp = `${OPENING} d3 Bc5`;
    games(setUp, { Be3: 350, Bf4: 350, Bg5: 300 });
    lines(setUp, [['Be3', 0.55]]);
    for (const bishop of ['Be3', 'Bf4']) {
      lines(`${setUp} ${bishop}`, [['Bb6', 0.55]]);
      games(`${setUp} ${bishop} Bb6`, { Bd2: 700, Bg5: 300 });
      lines(`${setUp} ${bishop} Bb6`, [['Bd2', 0.55]]);
    }
    lines(`${setUp} Be3 Bb6 Bg5`, [['Nxe4', '#-3']]);
    lines(`${setUp} Be3 Bb6 Bd2`, [['Bc5', 0.55]]);
    games(`${setUp} Be3 Bb6 Bd2 Bc5`, { Be3: 700, Bg5: 300 });
    lines(`${setUp} Be3 Bb6 Bd2 Bc5`, [['Be3', 0.55]]);
    const { line } = at(setUp);
    const { setup } = measureSetup({ start: START, line, side: 'black', answers });
    const back = 0.3 + 0.7 * 0.3;
    const on = 0.3 + 0.7 * (0.3 + 0.7 * 0.3);
    expect(setup?.ends?.won).toBeCloseTo(0.3 + 0.35 * back + 0.35 * on);
  });

  it('hands back its lines as far as the answers go, then the measured lines', () => {
    const line = at(`${OPENING} d3 Bc5`).line;
    // Searches only at the set-up and one reply past it: the lines stop after the learner's answers.
    const near: Answers = {
      ...deeper,
      analysis: (spot) => (spot.line.length <= line.length + 1 ? deeper.analysis(spot) : undefined),
    };
    const partial = measureSetup({ start: START, line, side: 'black', answers: near });
    expect(partial.setup).toBeUndefined();
    expect(partial.whole).toBe(false);
    expect(partial.walked?.defence).toBe(at(BE2).line.at(-1));
    const lines = partial.walked!.lines as Extract<TheirTurn, { replies: unknown }>;
    expect(lines.replies.map(({ uci, cost }) => [uci, cost !== undefined])).toEqual([
      [at(BE2).line.at(-1), false],
      [at(`${OPENING} d3 Bc5 Bg5`).line.at(-1), true],
    ]);
    // 6.Be2 h5: the learner's one move, then lines still waiting.
    expect(lines.replies[0].then).toMatchObject({ uci: at(`${BE2} h5`).line.at(-1) });
    expect(lines.replies[0].then).toMatchObject({ then: { end: { kind: 'pending' } } });
    const whole = measureSetup({ start: START, line, side: 'black', answers: deeper });
    expect(whole.walked).toEqual({ lines: whole.setup!.lines, defence: at(BE2).line.at(-1) });
    expect(JSON.stringify(whole.walked)).not.toContain('pending');
  });

  it("says which replies' shares are Maia's estimate, where too few games are counted", () => {
    const line = at(`${OPENING} d3 Bc5`).line;
    const thinAt = at(`${OPENING} d3 Bc5`).key;
    // The same replies at the set-up, but as Maia's estimate for too few games.
    const thin: Answers = {
      ...known,
      replies: (spot) =>
        spot.key === thinAt ? { shares: {}, games: 0, thin: true } : known.replies(spot),
      estimate: (spot) => {
        const counted = known.replies(spot);
        return counted && { shares: counted.shares };
      },
    };
    const estimatedIn = (answers: Answers) => {
      const { setup } = measureSetup({ start: START, line, side: 'black', answers });
      const { replies } = setup!.lines as Extract<TheirTurn, { replies: unknown }>;
      return [setup!.mistakes, replies].map((each) => each.map(({ estimated }) => estimated));
    };
    expect(estimatedIn(known).flat().some(Boolean)).toBe(false);
    expect(estimatedIn(thin).flat().every(Boolean)).toBe(true);
  });

  it('asks nothing past a position too few games reach', () => {
    // No game plays 6...h6 after 6.Be2, so the walk asks for the replies after 6...h6
    // but not for those after 7.O-O Bd6, deeper down the same line, not even to judge
    // their mistakes: Maia's estimate stands in there.
    const line = at(`${OPENING} d3 Bc5`).line;
    const sans = ['Be2', 'h6', 'O-O', 'Bd6', 'c3'];
    const lineTo = (n: number) => [`${OPENING} d3 Bc5`, ...sans.slice(0, n)].join(' ');
    const sketches = new Map(
      sans
        .slice(1)
        .map((next, n) => [at(lineTo(n + 1)).key, search(lineTo(n + 1), [[next, 0.55]], true)]),
    );
    const asked: string[] = [];
    const from: Answers = {
      replies: (spot) => {
        asked.push(spot.key);
        return known.replies(spot);
      },
      estimate: known.estimate,
      analysis: (spot) => sketches.get(spot.key) ?? known.analysis(spot),
    };
    const walk = (answers: Answers) => {
      const { setup, requests } = measureSetup({ start: START, line, side: 'black', answers });
      return { setups: setup ? [setup] : [], requests, cut: false };
    };
    expect(settle(walk, from).requests).toEqual([]);
    expect(asked).toContain(at(lineTo(2)).key);
    expect(asked).not.toContain(at(lineTo(4)).key);
  });
});

describe('estimateSetups', () => {
  it('scores a set-up by what its likely mistakes give away, from sketches alone', () => {
    const { setups, board, requests } = estimateSetups({
      start: START,
      line: at(OPENING).line,
      side: 'black',
      answers: known,
    });
    expect(requests).toEqual([]);
    expect(board).toBeCloseTo(0.4);
    expect(setups).toHaveLength(1);
    const [setup] = setups;
    expect(setup.line).toEqual(at(`${OPENING} d3 Bc5`).line.slice(-2));
    // 6.Bg5 (30%) gives away 0.55 from the 45% before 5...Bc5, the higher baseline.
    expect(setup.payoff).toBeCloseTo(0.3 * 0.55);
    expect(setup.trapped).toBeCloseTo(0.3);
    expect(setup.score).toBeCloseTo(0.6 * 0.3 * 0.55);
  });

  it('tries a move that gives away a lot where it sacrifices a piece, and not otherwise', () => {
    // Either move costs Black 12 points and invites the same mistake, 6.Be2.
    const setupsAfter = (entering: string) => {
      const { games, lines, answers } = answering(stafford);
      const setUp = `${OPENING} d3 ${entering}`;
      lines(`${OPENING} d3`, [
        ['Be7', 0.5],
        [entering, 0.62],
      ]);
      games(setUp, { Nc3: 600, Be2: 400 });
      lines(setUp, [['Nc3', 0.62]]);
      lines(`${setUp} Be2`, [['Bc5', 0.1]]);
      const { line } = at(OPENING);
      const { setups } = estimateSetups({ start: START, line, side: 'black', answers });
      return setups.map((setup) => setup.line);
    };
    expect(setupsAfter('Nxe4')).toEqual([at(`${OPENING} d3 Nxe4`).line.slice(-2)]);
    expect(setupsAfter('h6')).toEqual([]);
  });

  it('takes what the entering move gives away from the sketch before it', () => {
    const { lines, answers } = answering(stafford);
    lines(`${OPENING} d3`, [
      ['Be7', 0.5],
      ['Bc5', 0.53],
    ]);
    const [setup] = estimateSetups({
      start: START,
      line: at(OPENING).line,
      side: 'black',
      answers,
    }).setups;
    expect(setup.before).toBeCloseTo(0.5);
    expect(setup.entering).toBeCloseTo(0.03);
    expect(setup.payoff).toBeCloseTo(0.3 * 0.55 - 0.03);
  });

  it("reads a reply the set-up's sketch doesn't list from a sketch after it", () => {
    // Its last listed move gives away 15 points, but 6.Bg5 below it walks into mate.
    const { lines, answers } = answering(stafford);
    lines(`${OPENING} d3 Bc5`, [
      ['Be2', 0.55],
      ['Nc3', 0.4],
    ]);
    const [setup] = estimateSetups({
      start: START,
      line: at(OPENING).line,
      side: 'black',
      answers,
    }).setups;
    expect(setup.mistakes.map(({ cost }) => cost)).toEqual([0.55]);
  });

  it("asks for the board's sketch first, which every payoff counts from", () => {
    // White to move at the board: the walk itself sketches only Black's positions.
    const { requests } = estimateSetups({
      start: START,
      line: at(OPENING).line,
      side: 'black',
      answers: { ...known, analysis: () => undefined },
    });
    expect(requests[0]).toEqual({
      kind: 'sketch',
      spot: { line: at(OPENING).line, key: at(OPENING).key },
    });
  });

  it("ranks the punishing side's sketches by `ourMoves`, and the board's by `boardMoves` too", () => {
    const board = at(`${OPENING} d3`);
    const spot = { line: board.line, key: board.key };
    const walk = (analysis: Answers['analysis']) =>
      estimateSetups({
        start: START,
        line: board.line,
        side: 'black',
        answers: { ...known, analysis },
        limits: { boardMoves: 5, ourMoves: 4 },
      }).requests;
    expect(walk(() => undefined)).toEqual([
      { kind: 'sketch', spot, ranks: 4 },
      { kind: 'sketch', spot, ranks: 5 },
    ]);
    // Each position's ranks: the punishing side's (Black's) `ourMoves`, the erring side's as
    // the host ranks them.
    const asked = new Map<string, Set<number | undefined>>();
    walk((at, ranks) => {
      asked.set(at.key, (asked.get(at.key) ?? new Set()).add(ranks));
      return known.analysis(at);
    });
    expect(asked.get(board.key)).toEqual(new Set([4, 5]));
    asked.delete(board.key);
    expect(asked.size).toBeGreaterThan(0);
    for (const [key, ranks] of asked)
      expect(ranks).toEqual(new Set([keyTurn(key) === 'black' ? 4 : undefined]));
  });

  it('stops at its sketch budget, asking for nothing past it, and says it was cut short', () => {
    const input = { start: START, line: at(OPENING).line, side: 'black' as const, answers: known };
    expect(estimateSetups(input).cut).toBe(false);
    // The board's sketch is the whole budget: no set-up position is sketched.
    const cut = estimateSetups({ ...input, limits: { sketches: 1 } });
    expect(cut).toMatchObject({ cut: true, setups: [] });
    expect(cut.board).toBeCloseTo(0.4);
    const none = estimateSetups({
      ...input,
      answers: { ...known, analysis: () => undefined },
      limits: { sketches: 1 },
    });
    expect(none.requests.filter(({ kind }) => kind === 'sketch')).toHaveLength(1);
  });

  it("grows its sketch budget with the board's candidates past `ourMoves`", () => {
    const sketchedWith = (ourMoves: number) => {
      const asked = new Set<string>();
      estimateSetups({
        start: START,
        line: at(`${OPENING} d3`).line,
        side: 'black',
        answers: {
          ...known,
          analysis: (spot) => {
            asked.add(spot.key);
            return known.analysis(spot);
          },
        },
        limits: { sketches: 3, ourMoves, boardMoves: 3 },
      });
      return asked.size;
    };
    expect(sketchedWith(3)).toBe(3);
    // One move past the board, so the board's candidates each take a budget's share.
    expect(sketchedWith(1)).toBeGreaterThan(3);
  });

  it('asks for nothing past the sketch where it was cut short', () => {
    const walk = (answers: Answers, sketches?: number) =>
      estimateSetups({
        start: START,
        line: at(OPENING).line,
        side: 'black',
        answers,
        limits: { sketches },
      });
    for (const sketches of [1, 2, 3, 4, 5, 6, 8]) {
      settle((answers) => {
        const result = walk(answers, sketches);
        // Up to the cut it asks what the whole walk asks, in the same order, and nothing after it.
        const whole = walk(answers).requests.slice(0, result.requests.length);
        expect({ sketches, requests: result.requests }).toEqual({ sketches, requests: whole });
        return result;
      });
    }
  });
});

/**
 * What a run asks for is part of what the finder does: a host answers in
 * this order, and a budget cuts it off partway. So each round's requests are
 * pinned whole; a change here changes how long a learner waits for a set-up.
 */
describe('the order the finders ask in', () => {
  /**
   * Each round's requests until `walk` asks for nothing, the first `answered`
   * of them answered before the next round: each by its kind and its moves
   * after `OPENING`.
   */
  function rounds(
    walk: (answers: Answers) => { readonly requests: readonly Request[] },
    answered = Infinity,
  ) {
    // A sketch until a full search is asked for.
    const { answers, answer } = answeringAsked(deeper, (spot, full) => {
      const analysis = deeper.analysis(spot)!;
      return full ? analysis : { ...analysis, final: false, depth: SKETCH_DEPTH };
    });
    const named = ({ kind, spot }: Request) =>
      [kind, ...lineSans(spot.line).slice(at(OPENING).line.length)].join(' ');
    const all: string[][] = [];
    // Far more rounds than any run here takes, so a request asked again once answered fails.
    while (all.length < 100) {
      const { requests } = walk(answers);
      if (!requests.length) return all;
      all.push(requests.map(named));
      answer(requests.slice(0, answered));
    }
    throw new Error(`Still asking for ${all.at(-1)}`);
  }
  const from = (sans: string, answers: Answers) =>
    ({ start: START, line: at(sans).line, side: 'black', answers }) as const;

  it('finds set-ups in one order', () => {
    expect(rounds((answers) => findSetups(from(OPENING, answers)))).toEqual([
      ['full', 'replies'],
      ['sketch d3', 'sketch Nc3'],
      ['replies d3 Bc5', 'sketch d3 Bc5', 'replies d3 Be7', 'sketch d3 Be7'],
      ['sketch d3 Bc5 Bg5', 'sketch d3 Be7 Be2', 'sketch d3 Bc5 Be2'],
      [
        'full d3 Bc5',
        'replies d3 Bc5 Be2 h5',
        'sketch d3 Bc5 Be2 h5',
        'replies d3 Bc5 Bg5 Nxe4',
        'sketch d3 Bc5 Bg5 Nxe4',
      ],
      ['full d3 Bc5 Bg5', 'sketch d3 Bc5 Be2 h5 O-O', 'sketch d3 Bc5 Be2 h5 c3'],
      [
        'full d3 Bc5 Be2 h5',
        'replies d3 Bc5 Be2 h5 O-O Ng4',
        'sketch d3 Bc5 Be2 h5 O-O Ng4',
        'full d3',
      ],
      ['full d3 Bc5 Be2 h5 O-O'],
      ['full d3 Bc5 Be2'],
    ]);
  });

  it("asks for a set-up's full searches before its lines past the walk", () => {
    const walk = (answers: Answers) =>
      findSetups({ ...from(OPENING, answers), limits: { maxPlies: 2 } });
    expect(rounds(walk)).toEqual([
      ['full', 'replies'],
      ['sketch d3', 'sketch Nc3'],
      ['replies d3 Bc5', 'sketch d3 Bc5', 'replies d3 Be7', 'sketch d3 Be7'],
      ['sketch d3 Bc5 Bg5'],
      ['full d3 Bc5'],
      ['full d3 Bc5 Bg5'],
      ['full d3', 'sketch d3 Bc5 Be2'],
      ['replies d3 Bc5 Be2 h5', 'sketch d3 Bc5 Be2 h5'],
      ['sketch d3 Bc5 Be2 h5 O-O', 'sketch d3 Bc5 Be2 h5 c3'],
      ['full d3 Bc5 Be2 h5'],
      ['full d3 Bc5 Be2 h5 O-O'],
    ]);
  });

  it('estimates them nearest first, up to its budget', () => {
    const limits = { sketches: 5 };
    const walk = (answers: Answers) => estimateSetups({ ...from(OPENING, answers), limits });
    // One answer at a time: 5.Nc3, one ply away, stays ahead of the likelier 5.d3's set-ups.
    expect(rounds(walk, 1)).toEqual([
      ['sketch', 'replies'],
      ['replies'],
      ['sketch d3', 'sketch Nc3'],
      ['sketch Nc3', 'replies d3 Bc5', 'sketch d3 Bc5', 'replies d3 Be7', 'sketch d3 Be7'],
      ['replies d3 Bc5', 'sketch d3 Bc5', 'replies d3 Be7', 'sketch d3 Be7'],
      ['sketch d3 Bc5', 'replies d3 Be7', 'sketch d3 Be7'],
      ['sketch d3 Bc5 Bg5', 'replies d3 Be7'],
      ['replies d3 Be7'],
    ]);
  });

  it('measures one in one order', () => {
    const walk = (answers: Answers) => measureSetup(from(`${OPENING} d3 Bc5`, answers));
    expect(rounds(walk)).toEqual([
      ['full d3', 'replies d3 Bc5', 'sketch d3 Bc5'],
      ['sketch d3 Bc5 Bg5'],
      ['full d3 Bc5'],
      ['full d3 Bc5 Bg5'],
      ['sketch d3 Bc5 Be2'],
      ['replies d3 Bc5 Be2 h5', 'sketch d3 Bc5 Be2 h5'],
      ['sketch d3 Bc5 Be2 h5 O-O', 'sketch d3 Bc5 Be2 h5 c3'],
      ['full d3 Bc5 Be2 h5'],
      ['full d3 Bc5 Be2 h5 O-O'],
    ]);
  });
});

describe("Patricia's candidates at the board", () => {
  // Black to move after 5.d3, where Stockfish's sketch lists only 5...Be7.
  const BOARD = `${OPENING} d3`;
  const board = at(BOARD);
  const onlyBe7 = search(BOARD, [['Be7', 0.6]]);
  /** `known`, with Stockfish listing only 5...Be7 at the board and Patricia's `moves` there (none elsewhere). */
  const answers = (moves?: Lines): Answers => ({
    ...known,
    analysis: (spot) => (spot.key === board.key ? onlyBe7 : known.analysis(spot)),
    ...(moves && {
      patricia: (spot, ranks) =>
        spot.key === board.key ? search(BOARD, moves.slice(0, ranks), true) : undefined,
    }),
  });
  const estimate = (from: Answers, line = board.line, patriciaMoves = 5) =>
    estimateSetups({ start: START, line, side: 'black', answers: from, limits: { patriciaMoves } });

  it("tries a move Stockfish doesn't list, where a sketch after it keeps it: 5...Bc5 sets up 6.Bg5", () => {
    expect(estimate(answers()).setups).toEqual([]);
    const { setups, requests } = estimate(
      answers([
        ['Bc5', 0.5],
        ['Be7', 0.6],
      ]),
    );
    expect(requests).toEqual([]);
    expect(setups.map(({ line }) => line)).toEqual([at(`${BOARD} Bc5`).line.slice(-1)]);
  });

  it("tries Stockfish's moves past `ourMoves` at the board the same way, from a search ranking `boardMoves`", () => {
    // It only names moves: what 5...Bc5 costs comes from the sketch after it, not the 0.64 here.
    const wide = search(BOARD, [
      ['Be7', 0.6],
      ['Bc5', 0.64],
    ]);
    const from: Answers = {
      ...known,
      analysis: (spot, ranks) =>
        spot.key !== board.key ? known.analysis(spot) : ranks === 2 ? wide : onlyBe7,
    };
    const walk = (boardMoves: number) =>
      estimateSetups({
        start: START,
        line: board.line,
        side: 'black',
        answers: from,
        limits: { boardMoves, ourMoves: 1 },
      });
    expect(walk(1).setups).toEqual([]);
    const [setup, ...others] = walk(2).setups;
    expect(setup.line).toEqual(at(`${BOARD} Bc5`).line.slice(-1));
    expect(setup.entering).toBe(0);
    expect(others).toEqual([]);
  });

  it('keeps none that gives away too much, nor any where it reads none', () => {
    // 5...h6 leaves Black 25%, under the gambit floor, and sacrifices nothing.
    expect(estimate(answers([['h6', 0.5]])).setups).toEqual([]);
    expect(estimate(answers([['Bc5', 0.5]]), board.line, 0).setups).toEqual([]);
    // White to move at the board: Patricia would rank the erring side's moves.
    const offTurn = estimate(answers([['Bc5', 0.5]]), at(OPENING).line);
    expect(offTurn.requests.filter(({ kind }) => kind === 'patricia')).toEqual([]);
  });

  it("asks for Patricia's search at the board beside Stockfish's, and waits for it to be final", () => {
    const missing: Answers = { ...answers(), patricia: () => undefined };
    const spot = { line: board.line, key: board.key };
    expect(estimate(missing).requests).toContainEqual({ kind: 'patricia', spot, ranks: 5 });
    // Asked before the board's own sketch, so both engines search at once.
    const { requests } = findSetups({
      start: START,
      line: board.line,
      side: 'black',
      answers: { ...missing, analysis: () => undefined },
      limits: { patriciaMoves: 5, boardMoves: 5 },
    });
    expect(requests.map(({ kind, ranks }) => [kind, ranks])).toEqual([
      ['full', undefined],
      ['sketch', 5],
      ['patricia', 5],
      ['sketch', 3],
    ]);
    const deepening: Answers = {
      ...answers(),
      patricia: () => search(BOARD, [['Bc5', 0.5]]),
    };
    expect(estimate(deepening).setups).toEqual([]);
  });
});

describe('the best sacrifices as candidates', () => {
  const NO_SACRIFICE: Analysis = { lines: [], depth: 0, final: true };
  // The position after 5.d3 again, one of ours past the board: Stockfish lists 5...Be7 alone.
  const OURS = `${OPENING} d3`;
  const spot = { line: at(OURS).line, key: at(OURS).key };
  const onlyBe7 = search(OURS, [['Be7', 0.6]], true);
  /** `known` with `found` the search of the sacrifices there, and none elsewhere. */
  const answers = (found?: Analysis): Answers => ({
    ...known,
    analysis: (asked) => (asked.key === spot.key ? onlyBe7 : known.analysis(asked)),
    sacrifices: ({ key }) => (key === spot.key ? found : NO_SACRIFICE),
  });
  const estimate = (from: Answers, sacrifices = 2, sketches = Infinity) =>
    estimateSetups({
      start: START,
      line: at(OPENING).line,
      side: 'black',
      answers: from,
      limits: { sacrifices, sketches },
    });
  const names = (score: number, final = true) => search(OURS, [['Bc5', score]], final);

  it("tries one Stockfish's top moves leave out, past the board too, judged by a sketch after it", () => {
    expect(estimate(answers(search(OURS, [], true))).setups).toEqual([]);
    const { setups, requests } = estimate(answers(names(0.65)));
    expect(requests).toEqual([]);
    expect(setups.map(({ line }) => line)).toEqual([at(`${OURS} Bc5`).line.slice(-2)]);
    // The sketch after it says what it gives away, not the search that named it (0.65).
    expect(setups[0].entering).toBe(0);
  });

  it('asks for them only where its side moves, once that position is sketched, and waits for the search to be final', () => {
    const asked = (from: Answers) =>
      estimate(from).requests.filter(({ kind }) => kind === 'sacrifices');
    const request = { kind: 'sacrifices', spot, ranks: 2 };
    expect(asked(answers())).toEqual([request]);
    expect(asked(answers(names(0.65, false)))).toEqual([request]);
    expect(asked({ ...answers(), analysis: () => undefined })).toEqual([]);
    expect(estimate(answers(), 0).requests).toEqual([]);
  });

  it('takes no place in the budget from the rest', () => {
    // Stockfish lists 5...Bc5, a set-up; 5...Nxe4 gives up the knight, and its sketch comes before 5...Bc5's lines.
    const run = (sacrifices: number, sketches: number) => {
      const read = new Set<string>();
      const from: Answers = {
        ...known,
        analysis: (asked) => {
          read.add(asked.key);
          return known.analysis(asked);
        },
        sacrifices: ({ key }) =>
          key === spot.key ? search(OURS, [['Nxe4', 0.6]], true) : NO_SACRIFICE,
      };
      return { ...estimate(from, sacrifices, sketches), read: [...read] };
    };
    const rows: number[] = [];
    for (const sketches of [1, 2, 3, 4, 5, 6, 8]) {
      const without = run(0, sketches);
      const tried = run(2, sketches);
      expect(tried.read).toEqual(expect.arrayContaining(without.read));
      for (const { line, score } of without.setups) {
        expect(tried.setups.find((kept) => `${kept.line}` === `${line}`)?.score).toBe(score);
      }
      rows.push(without.setups.length);
    }
    expect(Math.max(...rows)).toBeGreaterThan(0);
    // The sacrifice is searched beside the rest.
    expect(run(2, 8).read).toContain(at(`${OURS} Nxe4`).key);
  });

  it('asks by each line the two walks reach a position by', () => {
    // 3.Bc4 and 4.Nxe5 meet 3.Nxe5 and 4.Bc4, the likelier way, which only the sacrifices open.
    const board = 'e4 e5 Nf3 Nc6';
    const [usual, sacrificed] = [`${board} Bc4 a6 Nxe5`, `${board} Nxe5 a6 Bc4`];
    const { games, lines, answers: from } = answering();
    lines(board, [['Bc4', 0.55]]);
    games(`${board} Bc4`, { a6: 200, h6: 800 });
    lines(`${board} Bc4 a6`, [['Nxe5', 0.55]]);
    lines(`${board} Nxe5`, [['a6', 0.4]]);
    games(`${board} Nxe5`, { a6: 600, h6: 400 });
    lines(`${board} Nxe5 a6`, [['Bc4', 0.55]]);
    const meets = at(usual).key;
    const { requests } = estimateSetups({
      start: START,
      line: at(board).line,
      side: 'white',
      answers: {
        ...from,
        analysis: (asked) => (asked.key === meets ? undefined : from.analysis(asked)),
        sacrifices: ({ key }) =>
          key === at(board).key ? search(board, [['Nxe5', 0.4]], true) : NO_SACRIFICE,
      },
      limits: { sacrifices: 2 },
    });
    expect(at(sacrificed).key).toBe(meets);
    expect(requests.map(({ kind, spot }) => [kind, spot.line])).toEqual([
      ['sketch', at(sacrificed).line],
      ['sketch', at(usual).line],
    ]);
  });

  it('sketches none that gives away too much', () => {
    // 5...Bc5 leaving Black 25%: under the gambit floor.
    const read = new Set<string>();
    const from = answers(names(0.75));
    estimate({
      ...from,
      analysis: (asked) => {
        read.add(asked.key);
        return from.analysis(asked);
      },
    });
    expect(read).toContain(spot.key);
    expect(read).not.toContain(at(`${OURS} Bc5`).key);
  });
});
