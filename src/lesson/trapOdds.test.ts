import { describe, expect, it } from '@jest/globals';

import { keyAfter, uci } from './lesson.fixture';
import { type OddsMove, trapOdds, type TrapOption } from './trapOdds';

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

/** The options after `line`'s next move `san`, chances rounded to thousandths. */
const optionsAfter = (line: Line, san: string, moves: readonly OddsMove[]) => {
  const round = (chance: number) => Math.round(chance * 1000) / 1000;
  return trapOdds(keyAfter(...line), moves, 20)
    .get(uci(...line, san))
    ?.map(({ choice, chance, traps }: TrapOption) => ({
      ...(choice && { move: choice.move }),
      ...(choice?.after && { after: choice.after }),
      chance: round(chance),
      traps: Object.fromEntries(traps.map((trap) => [trap.name, round(trap.chance)])),
    }));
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
    expect(optionsAfter(E5, 'Nf3', moves)).toEqual([
      { move: '...Nc6', chance: 0.21, traps: { A: 0.12, B: 0.09 } },
      { move: '...Nf6', chance: 0.15, traps: { C: 0.15 } },
    ]);
    // The traps read likeliest first.
    const [best] = trapOdds(keyAfter(...E5), moves, 20).get(uci(...NF3))!;
    expect(best.traps.map(({ name }) => name)).toEqual(['A', 'B']);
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
    expect(optionsAfter(E5, 'Nf3', moves)).toEqual([
      { move: '...Nf6', chance: 0.4, traps: { D: 0.4 } },
      { move: '...Nc6', chance: 0.1, traps: { A: 0.1 } },
    ]);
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
    expect(optionsAfter(NF3, 'Nc6', moves)).toEqual([{ chance: 0.7, traps: { A: 0.7 } }]);
  });

  it("splits the learner's own move by their answer to each reply, the rest played best", () => {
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
    expect(optionsAfter(NF3, 'Nc6', moves)).toEqual([
      // No one move of the learner's serves both replies, so the best line names none.
      { chance: 0.34, traps: { A: 0.3, C: 0.04 } },
      { move: '...Nf6', after: 'Bb5', chance: 0.19, traps: { B: 0.15, C: 0.04 } },
    ]);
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
    expect(optionsAfter(NF3, 'Nc6', moves)).toEqual([
      { move: '...Nf6', chance: 0.45, traps: { A: 0.3, B: 0.15 } },
    ]);
    // A reply next to no game plays has no say, though another move answers it best.
    const rarely = [
      ...moves,
      reply(NC6, 'a3', 0.004),
      choice([...NC6, 'a3'], 'd5'),
      reply([...NC6, 'a3', 'd5'], 'Nxe5', 0.5, 'R'),
    ];
    expect(optionsAfter(NF3, 'Nc6', rarely)).toEqual([
      { move: '...Nf6', chance: 0.452, traps: { A: 0.3, B: 0.15, R: 0.002 } },
    ]);
    // That reply's own answer still counts as named where it is the same move.
    const same = [
      ...moves,
      reply(NC6, 'a3', 0.004),
      choice([...NC6, 'a3'], 'Nf6'),
      reply([...NC6, 'a3', 'Nf6'], 'Ng5', 0.5, 'R'),
    ];
    const [best] = trapOdds(keyAfter(...NF3), same, 20).get(uci(...NC6))!;
    expect(best.choice?.at).toContain(keyAfter(...NC6, 'a3'));
    const sprung = [...moves, reply(NC6, 'd4', 0.1, 'C')];
    expect(optionsAfter(NF3, 'Nc6', sprung)).toEqual([
      { chance: 0.55, traps: { A: 0.3, B: 0.15, C: 0.1 } },
    ]);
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
    expect(optionsAfter(E5, 'Nf3', moves)).toEqual([
      { move: '...Nc6', chance: 0.3, traps: { A: 0.3 } },
    ]);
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
    expect([...trapOdds(keyAfter(...E5), moves, 20).keys()]).toEqual([uci(...NF3)]);
  });
});
