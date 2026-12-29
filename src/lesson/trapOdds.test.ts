import { describe, expect, it } from '@jest/globals';

import { gamesFrom } from '@/opportunity/walk';

import { keyAfter, uci } from './lesson.fixture';
import { type OddsMove, type Trapped, trapOdds } from './trapOdds';

/** Moves from the start in SAN: the learner plays Black in every test. */
type Line = readonly string[];

const move = (line: Line, san: string, share: number, chosen: boolean, trap?: string) => ({
  from: keyAfter(...line),
  to: keyAfter(...line, san),
  uci: uci(...line, san),
  share,
  guided: true,
  chosen,
  trap,
});
/** White's `san`, played in `share` of the games after `line`; a mistake where it names a `trap`. */
const reply = (line: Line, san: string, share: number, trap?: string) =>
  move(line, san, share, false, trap);
/** Black's `san`, which the learner chooses. */
const choice = (line: Line, san: string) => move(line, san, 1, true);

const round = (chance: number) => Math.round(chance * 1000) / 1000;
const trapped = ({ chance, traps }: Trapped) => ({
  chance: round(chance),
  traps: Object.fromEntries(traps.map((trap) => [trap.name, round(trap.chance)])),
});
/** What follows `line`'s next move `san`, chances rounded to thousandths; its branches where it splits. */
const oddsAfter = (line: Line, san: string, moves: readonly OddsMove[]) => {
  const { next, branches, more, ...all } = trapOdds(gamesFrom(keyAfter(...line), moves, 20)).get(
    uci(...line, san),
  )!;
  return {
    ...trapped(all),
    ...(next && { next }),
    ...(more && { more }),
    ...(branches.length && {
      branches: branches.map(({ reply, options }) => ({
        ...(reply && { after: reply.move, share: reply.share }),
        options: options.map((option) => ({
          ...(option.move && { move: option.move }),
          ...trapped(option),
        })),
      })),
    }),
  };
};

const E5 = ['e4', 'e5'];
const NF3 = [...E5, 'Nf3'];
const NC6 = [...NF3, 'Nc6'];

describe('trapOdds', () => {
  it("adds up the traps after one move of the learner's, and takes the better of two moves", () => {
    // 2...Nc6 traps 12% and 9% of games, 2...Nf6 another 15%.
    const moves = [
      reply(E5, 'Nf3', 0.3),
      choice(NF3, 'Nf6'),
      choice(NF3, 'Nc6'),
      reply([...NF3, 'Nf6'], 'Nxe5', 0.15, 'C'),
      reply(NC6, 'd4', 0.09, 'B'),
      reply(NC6, 'Bc4', 0.12, 'A'),
      reply(NC6, 'Bb5', 0.6),
    ];
    // 2.Nf3's own 30% is left out.
    expect(oddsAfter(E5, 'Nf3', moves)).toEqual({
      next: '...Nc6',
      chance: 0.21,
      traps: { A: 0.12, B: 0.09 },
      branches: [
        {
          options: [
            { move: '...Nc6', chance: 0.21, traps: { A: 0.12, B: 0.09 } },
            { move: '...Nf6', chance: 0.15, traps: { C: 0.15 } },
          ],
        },
      ],
    });
    // A choice that traps next to nobody is no option.
    const scarce = [...moves, choice(NF3, 'd6'), reply([...NF3, 'd6'], 'Bc4', 0.009, 'D')];
    expect(oddsAfter(E5, 'Nf3', scarce)).toEqual(oddsAfter(E5, 'Nf3', moves));
    // The traps read likeliest first.
    const { traps } = trapOdds(gamesFrom(keyAfter(...E5), moves, 20)).get(uci(...NF3))!;
    expect(traps.map(({ name }) => name)).toEqual(['A', 'B']);
  });

  it('steers by how often the mistake is played, not by how often its position comes up', () => {
    // 2...Nc6 always reaches a trap few fall into; 2...Nf6 reaches one in half the games, and most fall in.
    const moves = [
      reply(E5, 'Nf3', 1),
      choice(NF3, 'Nc6'),
      choice(NF3, 'Nf6'),
      reply(NC6, 'Bc4', 0.1, 'A'),
      reply([...NF3, 'Nf6'], 'Nc3', 0.5),
      choice([...NF3, 'Nf6', 'Nc3'], 'Nc6'),
      reply([...NF3, 'Nf6', 'Nc3', 'Nc6'], 'Bc4', 0.8, 'D'),
    ];
    expect(oddsAfter(E5, 'Nf3', moves)).toMatchObject({
      next: '...Nf6',
      chance: 0.4,
      branches: [
        {
          options: [
            { move: '...Nf6', chance: 0.4, traps: { D: 0.4 } },
            { move: '...Nc6', chance: 0.1, traps: { A: 0.1 } },
          ],
        },
      ],
    });
  });

  it("counts a game at the first trap it falls into, and one trap's mistakes as one", () => {
    const moves = [
      choice(NF3, 'Nc6'),
      reply(NC6, 'Bc4', 0.5, 'A'),
      reply(NC6, 'd4', 0.2, 'A'),
      // Past the mistake 3.Bc4, whose game already counts.
      choice([...NC6, 'Bc4'], 'Nf6'),
      reply([...NC6, 'Bc4', 'Nf6'], 'Ng5', 0.9, 'B'),
    ];
    expect(oddsAfter(NF3, 'Nc6', moves)).toEqual({ chance: 0.7, traps: { A: 0.7 } });
  });

  it("splits the learner's own move by the reply, each option counted from there on", () => {
    const afterBb5 = [...NC6, 'Bb5'];
    const afterBc4 = [...NC6, 'Bc4'];
    const moves = [
      choice(NF3, 'Nc6'),
      reply(NC6, 'Bb5', 0.6),
      reply(NC6, 'Bc4', 0.4),
      choice(afterBb5, 'a6'),
      choice(afterBb5, 'Nf6'),
      reply([...afterBb5, 'a6'], 'Bxc6', 0.5, 'A'),
      reply([...afterBb5, 'Nf6'], 'O-O', 0.25, 'B'),
      choice(afterBc4, 'Bc5'),
      reply([...afterBc4, 'Bc5'], 'O-O', 0.1, 'C'),
    ];
    // No one move of the learner's serves both replies, so none is named.
    expect(oddsAfter(NF3, 'Nc6', moves)).toEqual({
      chance: 0.34,
      traps: { A: 0.3, C: 0.04 },
      branches: [
        {
          after: 'Bb5',
          share: 0.6,
          options: [
            { move: '...a6', chance: 0.5, traps: { A: 0.5 } },
            { move: '...Nf6', chance: 0.25, traps: { B: 0.25 } },
          ],
        },
        {
          after: 'Bc4',
          share: 0.4,
          options: [{ move: '...Bc5', chance: 0.1, traps: { C: 0.1 } }],
        },
      ],
    });
  });

  it('names one next move that serves every reply, unless a reply is itself a trap', () => {
    const moves = [
      choice(NF3, 'Nc6'),
      reply(NC6, 'Bb5', 0.6),
      reply(NC6, 'Bc4', 0.3),
      choice([...NC6, 'Bb5'], 'Nf6'),
      choice([...NC6, 'Bc4'], 'Nf6'),
      reply([...NC6, 'Bb5', 'Nf6'], 'O-O', 0.5, 'A'),
      reply([...NC6, 'Bc4', 'Nf6'], 'Ng5', 0.5, 'B'),
    ];
    const together = { next: '...Nf6', chance: 0.45, traps: { A: 0.3, B: 0.15 } };
    expect(oddsAfter(NF3, 'Nc6', moves)).toEqual(together);
    // A reply next to no game plays is only counted, but the trap that another move sets after it
    // never reads as that one's.
    const rarely = [
      ...moves,
      reply(NC6, 'a3', 0.004),
      choice([...NC6, 'a3'], 'd5'),
      reply([...NC6, 'a3', 'd5'], 'Nxe5', 0.5, 'R'),
    ];
    const byReply = [
      { after: 'Bb5', share: 0.6, options: [{ move: '...Nf6', chance: 0.5, traps: { A: 0.5 } }] },
      { after: 'Bc4', share: 0.3, options: [{ move: '...Nf6', chance: 0.5, traps: { B: 0.5 } }] },
    ];
    expect(oddsAfter(NF3, 'Nc6', rarely)).toEqual({
      chance: 0.452,
      traps: { A: 0.3, B: 0.15, R: 0.002 },
      branches: byReply,
      more: 1,
    });
    // Where every reply traps next to none, all are told, but one nobody plays still has none.
    const scarcely = (bc4: number) => [
      choice(NF3, 'Nc6'),
      reply(NC6, 'Bb5', 0.005),
      reply(NC6, 'Bc4', bc4),
      choice([...NC6, 'Bb5'], 'a6'),
      choice([...NC6, 'Bc4'], 'Bc5'),
      reply([...NC6, 'Bb5', 'a6'], 'Bxc6', 1, 'A'),
      reply([...NC6, 'Bc4', 'Bc5'], 'O-O', 1, 'C'),
    ];
    expect(oddsAfter(NF3, 'Nc6', scarcely(0))).toEqual({
      next: '...a6',
      chance: 0.005,
      traps: { A: 0.005 },
    });
    expect(oddsAfter(NF3, 'Nc6', scarcely(0.004))).toEqual({
      chance: 0.009,
      traps: { A: 0.005, C: 0.004 },
      branches: [
        { after: 'Bb5', share: 0.005, options: [{ move: '...a6', chance: 1, traps: { A: 1 } }] },
        { after: 'Bc4', share: 0.004, options: [{ move: '...Bc5', chance: 1, traps: { C: 1 } }] },
      ],
    });
    const sprung = [...moves, reply(NC6, 'd4', 0.1, 'C')];
    expect(oddsAfter(NF3, 'Nc6', sprung)).toEqual({
      chance: 0.55,
      traps: { A: 0.3, B: 0.15, C: 0.1 },
      branches: [{ options: [{ chance: 0.1, traps: { C: 0.1 } }] }, ...byReply],
    });
    // Beside a trap sprung now, replies that trap next to none split nothing: one list holds them all.
    expect(oddsAfter(NF3, 'Nc6', [...scarcely(0.004), reply(NC6, 'd4', 0.1, 'C')])).toEqual({
      chance: 0.109,
      traps: { A: 0.005, C: 0.104 },
    });
  });

  it("says which chances rest on one of a person's games", () => {
    /** White's `san`, played in `games` of the person's 9 games from there. */
    const theirs = (line: Line, san: string, games: number, trap?: string) => ({
      ...reply(line, san, games / 9, trap),
      ofGames: 9,
      once: games === 1,
    });
    const after = (moves: readonly OddsMove[]) =>
      trapOdds(gamesFrom(keyAfter(...NF3), [choice(NF3, 'Nc6'), ...moves], 20)).get(uci(...NC6))!;
    const onceOf = ({ once, traps }: Trapped) => [once, ...traps.map((trap) => trap.once)];

    expect(onceOf(after([theirs(NC6, 'Bc4', 1, 'A')]))).toEqual([true, true]);
    expect(onceOf(after([theirs(NC6, 'Bc4', 2, 'A')]))).toEqual([undefined, undefined]);
    // Two traps they fell for once each are two games.
    const two = [theirs(NC6, 'Bc4', 1, 'A'), theirs(NC6, 'd4', 1, 'B')];
    expect(onceOf(after(two))).toEqual([undefined, true, true]);
    // A band's share is of no one's games.
    expect(onceOf(after([reply(NC6, 'Bc4', 1 / 9, 'A')]))).toEqual([undefined, undefined]);

    // The way there was played once, however others go on from it.
    const afterBb5 = [...NC6, 'Bb5'];
    const afterA6 = [...afterBb5, 'a6'];
    const way = [theirs(NC6, 'Bb5', 1), choice(afterBb5, 'a6'), choice(afterBb5, 'Nf6')];
    const later = after([
      ...way,
      reply(afterA6, 'Bxc6', 0.5, 'A'),
      reply(afterA6, 'O-O', 0.25, 'B'),
      reply(afterA6, 'Ba4', 0.1, 'B'),
      reply([...afterBb5, 'Nf6'], 'O-O', 0.25, 'C'),
    ]);
    expect(onceOf(later)).toEqual([true, true, true]);
    // Two moves of the learner's trap as often, one of them without that game, in either order.
    const once = [choice(afterBb5, 'a6'), theirs([...afterBb5, 'a6'], 'Bxc6', 1, 'A')];
    const often = [choice(afterBb5, 'Nf6'), reply([...afterBb5, 'Nf6'], 'O-O', 1 / 9, 'C')];
    for (const choices of [
      [...once, ...often],
      [...often, ...once],
    ]) {
      const { chance, once: rests } = after([reply(NC6, 'Bb5', 1), ...choices]);
      expect([round(chance), rests]).toEqual([0.111, undefined]);
    }
    expect(after([reply(NC6, 'Bb5', 1), ...once]).once).toBe(true);
    // As often but for rounding, which favors ...Nf6 at 1/103 and ...a6 at 1/123: the trap told is
    // the one the move named leads to, and nothing rests on one game, as ...Nf6 traps without it.
    const a6 = (share: number) => [
      choice(afterBb5, 'a6'),
      { ...reply(afterA6, 'Bxc6', share, 'A'), once: true },
    ];
    const nf6 = (games: number) => [
      choice(afterBb5, 'Nf6'),
      reply([...afterBb5, 'Nf6'], 'O-O', 1 / games, 'C'),
      reply([...afterBb5, 'Nf6'], 'd3', 2 / games, 'C'),
    ];
    for (const [one, other, told] of [
      [a6(1 / 103), nf6(309), ['...Nf6', ['C']]],
      [a6(1 / 123), nf6(369), ['...a6', ['A']]],
    ] as const) {
      for (const choices of [
        [...one, ...other],
        [...other, ...one],
      ]) {
        const { next, traps, once: rests } = after([reply(NC6, 'Bb5', 1), ...choices]);
        expect([next, traps.map(({ name }) => name), rests]).toEqual([...told, undefined]);
      }
    }
    // A reply nobody plays changes nothing.
    const none = [reply(NC6, 'd4', 0, 'A'), reply(afterA6, 'Bxc6', 0.5, 'A')];
    expect(onceOf(after([...way, ...none]))).toEqual([true, true]);
    // Counted from the reply on, whose heading says it was played once.
    expect(later.branches[0].options.map(onceOf)).toEqual([
      [undefined, undefined, undefined],
      [undefined, undefined],
    ]);
  });

  it('counts a check the learner can repeat once', () => {
    // The Stafford after 8.Kg1: 8...Qd4+ 9.Kh2 Qe5+ 10.Kg1 Qd4+ goes round, and 10.g3 is the trap.
    const kg1 = [
      ...['e4', 'e5', 'Nf3', 'Nf6', 'Nxe5', 'Nc6', 'Nxc6', 'dxc6', 'd3', 'Bc5', 'h3', 'Bxf2+'],
      ...['Kxf2', 'Nxe4+', 'Kg1'],
    ];
    const qd4 = [...kg1, 'Qd4+'];
    const kh2 = [...qd4, 'Kh2'];
    const qe5 = [...kh2, 'Qe5+'];
    const moves = [
      choice(kg1, 'Qd4+'),
      reply(qd4, 'Kh2', 1),
      choice(kh2, 'Qe5+'),
      reply(qe5, 'g3', 0.06, 'A'),
      reply(qe5, 'Kg1', 0.94),
      choice([...qe5, 'Kg1'], 'Qd4+'),
    ];
    // 10...Qd4+ is the position after 8...Qd4+ again.
    expect(keyAfter(...qe5, 'Kg1', 'Qd4+')).toBe(keyAfter(...qd4));
    const once = { chance: 0.06, traps: { A: 0.06 } };
    expect(oddsAfter(kg1, 'Qd4+', moves)).toEqual({ next: '...Qe5+', ...once });
    expect(oddsAfter(qd4, 'Kh2', moves)).toEqual({ next: '...Qe5+', ...once });
    // 10.Kg1 passes up the trap, and goes round only to where White passed it up.
    expect(trapOdds(gamesFrom(keyAfter(...qe5), moves, 20)).size).toBe(0);
  });

  it("leaves a choice further on than the learner's next move to best play", () => {
    const deep = [...NC6, 'Bb5', 'a6', 'Ba4'];
    const moves = [
      reply(E5, 'Nf3', 1),
      choice(NF3, 'Nc6'),
      reply(NC6, 'Bb5', 1),
      choice([...NC6, 'Bb5'], 'a6'),
      reply([...NC6, 'Bb5', 'a6'], 'Ba4', 1),
      choice(deep, 'Nf6'),
      choice(deep, 'b5'),
      reply([...deep, 'Nf6'], 'O-O', 0.3, 'A'),
      reply([...deep, 'b5'], 'Bb3', 0.2, 'B'),
    ];
    expect(oddsAfter(E5, 'Nf3', moves)).toEqual({
      next: '...Nc6',
      chance: 0.3,
      traps: { A: 0.3 },
    });
  });

  it('gives a move no games play its odds, and none to a mistake or a move after which nobody falls in', () => {
    const moves = [
      reply(E5, 'Nf3', 0),
      reply(E5, 'Bc4', 0.5),
      reply(E5, 'Qh5', 0.1, 'Q'),
      choice(NF3, 'Nc6'),
      reply(NC6, 'Bc4', 0.2, 'A'),
      choice([...E5, 'Bc4'], 'Nc6'),
      reply([...E5, 'Bc4', 'Nc6'], 'Nf3', 0, 'B'),
    ];
    expect([...trapOdds(gamesFrom(keyAfter(...E5), moves, 20)).keys()]).toEqual([uci(...NF3)]);
  });
});
