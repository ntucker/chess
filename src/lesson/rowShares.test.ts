import { describe, expect, it } from '@jest/globals';
import { NED } from '@/profile/profile.fixture';

import { sourceShares } from '@/opportunity/saved';
import type { LiveShares } from '@/opportunity/walk';
import type { Guess } from '@/profile/habits';

import { keyAfter } from './lesson.fixture';
import type { SharedReply, TrapStep } from './opportunityGuide';
import { asksShares, rowShares } from './rowShares';
import { type Candidate, type LevelShare, moveCandidates } from './select';

const [nf6, d5, e5] = moveCandidates(keyAfter('e4', 'c6', 'Qh5'), ['g8f6', 'd7d5', 'e7e5']);
const counted = (row: Candidate, share: number): Candidate => ({ ...row, share });
const estimated = (row: Candidate, share: number) => ({
  ...counted(row, share),
  sharedBy: maia.source,
});
const lichess: LiveShares = { shares: { g8f6: 0.3 }, source: { from: 'lichess', band: 1400 } };
const maia: LiveShares = { shares: { g8f6: 0.2 }, source: { from: 'maia', rating: 1500 } };
const LICHESS = sourceShares(lichess.source);
const MAIA = sourceShares(maia.source);
/** d5 as a trap's reply, whose guide has `among` for the position. */
const d5Reply = (...among: SharedReply[]) =>
  new Map<string, TrapStep>([['d7d5', { kind: 'reply', among, mates: false, best: false }]]);
const D5 = { move: { uci: 'd7d5', san: 'd5', ply: 4 }, share: 0.05 };
const NF6 = { move: { uci: 'g8f6', san: 'Nf6', ply: 4 }, share: 0.55 };
const E5 = { move: { uci: 'e7e5', san: 'e5', ply: 4 }, share: 0.3 };
/** Its guide counts d5 in 5% of games. */
const D5_REPLY = d5Reply(D5);
/** Its guide counts all three. */
const ALL_COUNTED = d5Reply(NF6, D5, E5);
/** Its guide has Maia's estimates, of ...Nf6 as well. */
const D5_ESTIMATED = d5Reply({ ...D5, sharedBy: maia.source }, { ...NF6, sharedBy: maia.source });
/** Its guide has Maia's estimates of all three. */
const ALL_ESTIMATED = d5Reply(
  ...[NF6, D5, E5].map((reply) => ({ ...reply, sharedBy: maia.source })),
);

/** What every case leaves out unless it's about it: a list of the guide's rows alone. */
const LIST = {
  stepRows: [],
  rare: [],
  rareShown: false,
  steps: undefined,
  shareTip: 'guide',
  theirs: undefined,
};

describe('rowShares', () => {
  type Case = Partial<Parameters<typeof rowShares>[0]> & {
    readonly candidates: readonly Candidate[];
    /** Each row's share, with whose they are on the first row that shows one. */
    readonly shows: readonly (readonly [share?: number, tip?: string])[];
    readonly heading?: string;
  };
  it.each<[string, Case]>([
    ['no share on a lone guide row', { candidates: [counted(nf6, 0.6)], shows: [[]] }],
    [
      "the guide's shares on its several rows",
      {
        candidates: [counted(nf6, 0.6), counted(d5, 0.4)],
        shows: [[0.6, 'guide'], [0.4]],
        heading: 'guide',
      },
    ],
    [
      "the one share counted among the guide's several rows",
      { candidates: [counted(nf6, 1), d5], shows: [[1, 'guide'], []], heading: 'guide' },
    ],
    [
      "no share on a lone guide row beside Stockfish's best, which has none",
      { candidates: [counted(nf6, 0.6)], engineBest: d5, shows: [[], []] },
    ],
    [
      "lichess's shares past the guide, 0 for a move nobody played",
      { candidates: [nf6, d5], live: lichess, shows: [[0.3, LICHESS], [0]], heading: LICHESS },
    ],
    [
      "lichess's shares on the guide's rows too, once they are in",
      {
        candidates: [counted(nf6, 0.6), counted(d5, 0.4)],
        engineBest: e5,
        live: lichess,
        shows: [[0.3, LICHESS], [0], [0]],
        heading: LICHESS,
      },
    ],
    [
      "Maia's estimate on every row, the guide's too, where too few games reach the position",
      {
        candidates: [counted(nf6, 0.6), counted(d5, 0.4)],
        live: maia,
        shows: [[0.2, MAIA], [0]],
        heading: MAIA,
      },
    ],
    [
      "lichess's share on a trap's reply too, which its guide estimates",
      {
        candidates: [d5, nf6],
        live: lichess,
        steps: D5_ESTIMATED,
        shows: [[0, LICHESS], [0.3]],
        heading: LICHESS,
      },
    ],
    [
      "a trap's reply beside the guide's rows, all counted in the lesson's games",
      {
        candidates: [counted(nf6, 0.6), counted(e5, 0.3)],
        stepRows: [d5],
        steps: D5_REPLY,
        shows: [[0.6, 'guide'], [0.3], [0.05]],
        heading: 'guide',
      },
    ],
    [
      "a lone guide row's count beside a trap's counted reply",
      {
        candidates: [counted(nf6, 0.6)],
        stepRows: [d5],
        steps: D5_REPLY,
        shows: [[0.6, 'guide'], [0.05]],
        heading: 'guide',
      },
    ],
    [
      "a trap's guide's counts alone, where they cover every row and the lesson's don't",
      {
        candidates: [counted(nf6, 0.6)],
        stepRows: [d5],
        steps: ALL_COUNTED,
        shows: [[0.55, 'guide'], [0.05]],
        heading: 'guide',
      },
    ],
    [
      "a trap's guide's estimates, where a lone count would compare with nothing",
      {
        candidates: [counted(nf6, 0.6)],
        stepRows: [d5],
        steps: D5_ESTIMATED,
        shows: [[0.55, MAIA], [0.05]],
        heading: MAIA,
      },
    ],
    [
      "the lesson's counts alone, where a trap's guide estimates more rows",
      {
        candidates: [counted(nf6, 0.6), counted(e5, 0.4)],
        stepRows: [d5],
        steps: ALL_ESTIMATED,
        shows: [[0.6, 'guide'], [0.4], []],
        heading: 'guide',
      },
    ],
    [
      "one guide's estimates, those of the more rows",
      {
        candidates: [estimated(nf6, 0.7), estimated(e5, 0.3)],
        stepRows: [d5],
        steps: ALL_ESTIMATED,
        shows: [[0.55, MAIA], [0.3], [0.05]],
        heading: MAIA,
      },
    ],
    [
      "one guide's estimates, those of the most games where the guides have as many",
      {
        candidates: [estimated(nf6, 0.06), estimated(e5, 0.02)],
        stepRows: [d5],
        steps: D5_ESTIMATED,
        shows: [[0.55, MAIA], [], [0.05]],
        heading: MAIA,
      },
    ],
    [
      "Maia's name on the guide's shares it estimates, where too few games reach the position",
      {
        candidates: [estimated(nf6, 0.6), estimated(d5, 0.4)],
        engineBest: e5,
        shows: [[0.6, MAIA], [0.4], []],
        heading: MAIA,
      },
    ],
    [
      "a lone trap reply's share, which the heading names",
      { candidates: [d5], steps: D5_REPLY, shows: [[0.05, 'guide']], heading: 'guide' },
    ],
  ])('shows %s', (_, { shows, heading, ...list }) => {
    const { rows, headingTip } = rowShares({
      ...LIST,
      ...list,
    });
    expect(rows.map(({ share, shareTip }) => [share, shareTip])).toEqual(
      shows.map(([share, tip]) => [share, tip]),
    );
    expect(headingTip).toBe(heading);
  });
});

describe("a mistake's share", () => {
  /** d5 as a mistake in a trap that counts it at `share`, corrected as the finder's are unless `raw`. */
  const trap = (
    share: number,
    { sharedBy = maia.source, raw, cost = 0.3 }: Partial<SharedReply> & TrapOptions = {},
  ) =>
    new Map<string, TrapStep>([
      [
        'd7d5',
        {
          kind: 'reply',
          among: [
            { ...NF6, share: 0.8, sharedBy },
            { ...D5, share, sharedBy, ...(!raw && { corrected: true }) },
          ],
          cost: cost ?? undefined,
          mates: false,
          best: false,
        },
      ],
    ]);
  interface TrapOptions {
    readonly raw?: true;
    /** Null where d5 is no mistake. */
    readonly cost?: number | null;
  }
  const live: LiveShares = { ...maia, shares: { g8f6: 0.8, d7d5: 0.2 } };
  const own = [estimated(nf6, 0.8), estimated(d5, 0.2)];
  const byLichess = { ...live, source: lichess.source };

  it.each<[string, Partial<Parameters<typeof rowShares>[0]>, readonly number[]]>([
    ['the part the trap counts, of the live estimate', { live, steps: trap(0.15) }, [0.8, 0.15]],
    [
      "the part the trap counts, of the guide's own estimate",
      { candidates: own, steps: trap(0.15) },
      [0.8, 0.15],
    ],
    [
      'corrected once where the trap has the only estimates',
      { candidates: [d5], stepRows: [nf6], steps: trap(0.15) },
      [0.15, 0.8],
    ],
    [
      'rounded as the trap rounds it, so both read 23%',
      { live: { ...live, shares: { g8f6: 0.7, d7d5: 0.2998 } }, steps: trap(0.225) },
      [0.7, 0.225],
    ],
    [
      "never the trap's own, estimated by another move order",
      { live, steps: trap(0.45) },
      [0.8, 0.15],
    ],
    ['whole where it is no mistake', { live, steps: trap(0.2, { cost: null }) }, [0.8, 0.2]],
    [
      "whole where the trap is a lesson's, which counts it whole",
      { candidates: own, steps: trap(0.139, { raw: true }) },
      [0.8, 0.2],
    ],
    [
      "whole where the trap's estimate is at another rating",
      { live, steps: trap(0.15, { sharedBy: { from: 'maia', rating: 1700 } }) },
      [0.8, 0.2],
    ],
    [
      "lichess's live count, whatever an older trap of the same band counted",
      { live: byLichess, steps: trap(0.3, { sharedBy: lichess.source, raw: true }) },
      [0.8, 0.2],
    ],
  ])('is %s', (_, list, shares) => {
    const { rows } = rowShares({ ...LIST, candidates: [nf6, d5], ...list });
    expect(rows.map(({ share }) => share)).toEqual(
      shares.map((share) => expect.closeTo(share, 10)),
    );
  });
});

describe('a person’s games', () => {
  const theirs = { name: 'Ned', games: 9, rated: '1800–1999' };
  const listOf = (...candidates: Candidate[]) =>
    rowShares({
      ...LIST,
      candidates,
      engineBest: e5,
      live: lichess,
      steps: D5_REPLY,
      theirs,
    });

  it("counts an opened guide's reply in the games of the person it was found against", () => {
    const { rows } = rowShares({
      ...LIST,
      candidates: [d5],
      steps: d5Reply({ ...D5, share: 1, ofGames: 1, sharedBy: NED }),
    });
    expect(rows[0]).toMatchObject({
      share: 1,
      ofGames: 1,
      shareTip: sourceShares(NED),
    });
  });

  it('counts every row in them, whoever else counts its move', () => {
    const { rows, headingTip } = listOf(
      { ...nf6, theirGames: 8, share: 8 / 9 },
      { ...d5, theirGames: 1, share: 1 / 9 },
    );
    expect(rows.map(({ share, ofGames }) => [share, ofGames])).toEqual([
      [8 / 9, 9],
      [1 / 9, 9],
      [0, 9],
    ]);
    expect(headingTip).toBe(
      'How often Ned played each move, in their 9 games from here. The ticks: how often players at their level do.',
    );
    expect(rows.map(({ shareTip }) => shareTip)).toEqual([
      'Played in 8 of their 9 games',
      'Played in 1 of their 9 games',
      'Played in none of their 9 games',
    ]);
  });

  describe('beside what players at their level do', () => {
    const listed = (atLevel: LevelShare) =>
      rowShares({
        ...LIST,
        candidates: [
          { ...nf6, theirGames: 8, share: 8 / 9, atLevel },
          { ...d5, theirGames: 1, share: 1 / 9, atLevel },
        ],
        engineBest: e5,
        theirs: { ...theirs, level: lichess },
      });

    it("sets each row's own share, else the one asked for", () => {
      const { rows } = listed({ share: 0.3, sharedBy: undefined });
      expect(rows.map(({ level }) => level)).toEqual([0.3, 0.3, lichess.shares[e5.move.uci] ?? 0]);
    });

    it("still says the person's own on a row whose level isn't counted yet", () => {
      const { rows } = listOf(
        { ...nf6, theirGames: 8, share: 8 / 9, atLevel: { share: 0.3, sharedBy: undefined } },
        { ...d5, theirGames: 1, share: 1 / 9 },
      );
      expect(rows[1].shareTip).toBe('Played in 1 of their 9 games');
    });

    it('gives both numbers on every row, and says when one is an estimate', () => {
      const tips = (atLevel: LevelShare) => listed(atLevel).rows.map(({ shareTip }) => shareTip);
      expect(tips({ share: 0.3, sharedBy: undefined }).slice(0, 2)).toEqual([
        'Played in 8 of their 9 games, and in 30% of lichess games at 1800–1999',
        'Played in 1 of their 9 games, and in 30% of lichess games at 1800–1999',
      ]);
      expect(tips({ share: 0.3, sharedBy: maia.source })[0]).toBe(
        'Played in 8 of their 9 games, and in about 30% of games at 1500, as Maia estimates',
      );
    });
  });

  describe('where they have no game', () => {
    const guess = (row: Candidate, share: number, level: number, played = 0, expected = 0) => ({
      uci: row.move.uci,
      share,
      level,
      similar: { played, expected },
    });
    const listed = (...guesses: Guess[]) =>
      rowShares({
        ...LIST,
        candidates: [nf6, d5],
        engineBest: e5,
        steps: D5_REPLY,
        theirs: { name: 'Ned', speed: 'rapid', rated: 'about 1800', rating: 1800, guesses },
      });

    it("guesses how likely every row's move is, beside players at their level", () => {
      const { rows, headingTip } = listed(
        guess(nf6, 0.34, 0.07, 5.3, 1.2),
        guess(d5, 0.3, 0.4),
        guess(e5, 0.02, 0.01),
      );
      expect(rows.map(({ share, level, guessed }) => [share, level, guessed])).toEqual([
        [0.34, 0.07, true],
        [0.3, 0.4, true],
        [0.02, 0.01, true],
      ]);
      expect(rows[0].shareTip).toBe(
        'A guess: Ned plays this 34% of the time, against 7% for players rated about 1800, as Maia estimates',
      );
      expect(headingTip).toMatch(/^Ned has no rapid game from here\. The bars guess/);
    });

    it('keeps the rows without a share until the guesses are in', () => {
      const { rows } = listed();
      expect(rows.map(({ share, shareTip }) => [share, shareTip])).toEqual(
        Array(3).fill([undefined, undefined]),
      );
    });

    it('says why, of a likely move at least twice as likely as for their level', () => {
      const habits = (...guesses: Guess[]) =>
        listed(...guesses).rows.map(({ guessedFrom }) => guessedFrom?.tip);
      expect(
        habits(
          guess(nf6, 0.34, 0.07, 5.3, 1.2),
          guess(d5, 0.3, 0.16, 5, 3),
          guess(e5, 0.09, 0.01, 1, 0),
        ),
      ).toEqual([
        'In similar positions Ned played this about 5 times. Players rated about 1800 would have about once.',
        undefined,
        undefined,
      ]);
      const unclear = [guess(d5, 0.2, 0.05, 0.3, 0.1), guess(e5, 0.2, 0.1, 3.4, 2.8)];
      expect(habits(guess(nf6, 0.2, 0.1, 1, 0.4), ...unclear)).toEqual([
        'In similar positions Ned played this about once. Players rated about 1800 would have less than once.',
        'Ned plays this more often than players rated about 1800',
        'Ned plays this more often than players rated about 1800',
      ]);
    });

    it('says that a trained network guesses, where one does', () => {
      const move = { uci: nf6.move.uci, share: 0.4, level: 0.1 };
      const { rows, headingTip } = rowShares({
        ...LIST,
        candidates: [nf6],
        theirs: { name: 'Ned', rated: 'about 1800', rating: 1800, trainedOn: 60, guesses: [move] },
      });
      expect(headingTip).toContain('by Maia, trained on 60 games of theirs');
      expect(rows[0].guessedFrom).toEqual({
        from: 'training',
        tip: 'From their games Maia learned that Ned plays this more often than players rated about 1800',
      });
    });
  });

  it('asks lichess for nothing', () => {
    expect(asksShares([{ ...nf6, theirGames: 8 }, e5], { theirs })).toBe(false);
  });
});

describe('asksShares', () => {
  it('asks where more than one row is listed and some has no share', () => {
    expect(asksShares([nf6, d5])).toBe(true);
    expect(asksShares([counted(nf6, 0.6), d5])).toBe(true);
  });

  it('asks only where the answer would show', () => {
    const lone = { candidates: [counted(nf6, 0.6)], engineBest: d5, stepRows: [], rare: [] };
    const rows = [...lone.candidates, d5];
    const shares = (live?: LiveShares) =>
      rowShares({
        ...LIST,
        ...lone,
        live,
      }).rows.map(({ share }) => share);
    expect(asksShares(rows)).toBe(true);
    expect(shares()).toEqual([undefined, undefined]);
    expect(shares(lichess)).toEqual([0.3, 0]);
  });

  it('asks nothing for a lone row, or where every row is counted', () => {
    expect(asksShares([nf6])).toBe(false);
    expect(asksShares([counted(nf6, 0.6), counted(d5, 0.4)])).toBe(false);
  });

  it("asks nothing where its guide counts a trap's reply beside counted rows", () => {
    const rows = [counted(nf6, 0.6), counted(e5, 0.3), d5];
    expect(asksShares(rows, { steps: D5_REPLY })).toBe(false);
    expect(asksShares(rows, { steps: d5Reply({ ...D5, share: undefined }) })).toBe(true);
  });

  it("asks where a trap's guide only estimates its reply beside counted rows", () => {
    const rows = [counted(nf6, 0.6), counted(e5, 0.3), d5];
    expect(asksShares(rows, { steps: D5_ESTIMATED })).toBe(true);
  });

  it('asks where the guides only estimate shares, though each row has one', () => {
    expect(asksShares([d5, nf6], { steps: D5_ESTIMATED })).toBe(true);
    expect(asksShares([estimated(nf6, 0.6), estimated(d5, 0.4)])).toBe(true);
  });

  it("asks nothing where a lone guide row is counted beside a trap's counted reply", () => {
    expect(asksShares([counted(nf6, 0.6), d5], { steps: D5_REPLY })).toBe(false);
  });
});
