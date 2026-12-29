import { describe, expect, it, jest } from '@jest/globals';

import type { GameOpponent } from '@/game/game';

import { guideAlone } from './guides';
import { MAIN, SAMPLE, uciLine } from './lesson.fixture';
import { freshReply, lessonOpponent } from './opponent';
import type { Candidate } from './select';

/** An engine that always answers `uci`, recording what it was asked. */
function engine(uci: string) {
  const reply = jest.fn(async (_line: readonly string[]) => uci);
  return { id: 'engine', name: 'Engine', reply } satisfies GameOpponent;
}

/** `lessonOpponent` for a game of `line` in the sample's guide alone. */
const sampleOpponent = (
  line: readonly string[],
  ...rest: Parameters<typeof lessonOpponent> extends [unknown, ...infer Rest] ? Rest : never
) => lessonOpponent(guideAlone(SAMPLE, line), ...rest);

describe('lessonOpponent', () => {
  it("plays the guide's most common move for the opponent's rating band", async () => {
    const beyond = engine('h2h3');
    const line = uciLine(...MAIN);
    expect(await sampleOpponent(line, 1100, beyond).reply(line)).toBe('e4d5');
    expect(await sampleOpponent(line, 1500, beyond).reply(line)).toBe('e4e5');
    expect(beyond.reply).not.toHaveBeenCalled();
  });

  it('reads the top band at the Stockfish step, and the main line on a tie', async () => {
    // Bb5 against c3: 26 to 26 games in the 1600 band, 26 to 28 in the 1800 band.
    const line = uciLine(...MAIN, 'e5', 'c5', 'dxc5', 'Nc6', 'Nf3', 'Bg4');
    const reply = (opponent: 1700 | 1900 | 'stockfish') =>
      sampleOpponent(line, opponent, engine('h2h3')).reply(line);
    expect(await reply(1700)).toBe('f1b5');
    expect(await reply(1900)).toBe('c2c3');
    expect(await reply('stockfish')).toBe('c2c3');
  });

  it('hands over to the engine beyond the guide and at a guide end', async () => {
    const beyond = engine('g1f3');
    const past = uciLine('e4', 'e5');
    const end = uciLine(...MAIN, 'e5', 'Bf5', 'Nf3', 'e6', 'Be2', 'c5', 'O-O', 'Nc6');
    for (const line of [past, end])
      expect(await sampleOpponent(line, 1500, beyond).reply(line)).toBe('g1f3');
    expect(beyond.reply.mock.calls).toEqual([[past], [end]]);
  });

  it("plays the reply a choice picks among the guide's moves, most played first", async () => {
    const offered: string[] = [];
    const line = uciLine(...MAIN);
    const last = sampleOpponent(line, 1500, engine('h2h3'), (replies) => {
      offered.push(...replies.map(({ move }) => move.uci));
      return replies.at(-1);
    });
    const reply = await last.reply(line);
    expect(offered[0]).toBe('e4e5');
    expect(offered.length).toBeGreaterThan(1);
    expect(reply).toBe(offered.at(-1));
    // A choice is another opponent: an answer chosen without it no longer fits.
    expect(last.id).not.toBe(sampleOpponent(line, 1500, engine('h2h3')).id);
  });

  it("hands over to the engine where a choice picks none of the guide's moves", async () => {
    const beyond = engine('h2h3');
    const line = uciLine(...MAIN);
    const none = sampleOpponent(line, 1500, beyond, () => undefined);
    expect(await none.reply(line)).toBe('h2h3');
    expect(beyond.reply.mock.calls).toEqual([[line]]);
  });

  it('is a different opponent for another lesson or engine', () => {
    const one = sampleOpponent([], 1500, engine('a2a3'));
    expect(one.id).toBe('caro-kann-sample:engine');
    expect(sampleOpponent([], 1500, { ...engine('a2a3'), id: '1900' }).id).not.toBe(one.id);
  });
});

describe('freshReply', () => {
  const reply = (next: string) => ({ next }) as Candidate;
  const [a, b] = [reply('a'), reply('b')];

  it("plays the first reply that doesn't come back to a position of the game", () => {
    expect(freshReply([a, b], ['start'])).toBe(a);
    expect(freshReply([a, b], ['start', 'a', 'x'])).toBe(b);
  });

  it('plays the first where every reply comes back', () => {
    expect(freshReply([a, b], ['a', 'b', 'x'])).toBe(a);
    expect(freshReply([], ['x'])).toBeUndefined();
  });
});

describe('lessonOpponent name', () => {
  it('names the opponent by its side, whether the guide or the engine plays', () => {
    // The Caro-Kann sample is Black's lesson.
    expect(sampleOpponent([], 1500, engine('h2h3')).name).toBe('White');
  });
});
