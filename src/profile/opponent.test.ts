import { describe, expect, it, jest } from '@jest/globals';

import type { GameOpponent } from '@/game/game';
import { keyAfter, uciLine } from '@/lesson/lesson.fixture';

import { playedAt } from './moves';
import { type PlayedPerson, playedPerson } from './person';
import { leastMet, pastTheirGames, profileOpponent } from './opponent';
import type { ProfileGame } from './profile';
import { game, profileOf } from './profile.fixture';

function engine(uci = 'a7a6') {
  const reply = jest.fn(async (_line: readonly string[]) => uci);
  return { id: 'engine', name: 'Engine', reply } satisfies GameOpponent;
}

/** No guess anywhere. */
const none = async () => [];

const E4 = uciLine('e4');

/** Ned with `games`, all of which count. */
const played = (...games: ProfileGame[]) => playedPerson(profileOf(...games));

describe('playedAt', () => {
  it('counts their own moves, most played first, a tie by the latest game', () => {
    const games = [
      game('black', 'e4', 'd5'),
      game('black', 'e4', 'c5', 'Nf3', 'd6'),
      game('black', 'e4', 'c5'),
      game('black', 'e4', 'e5'),
      // Theirs as White: 1.e4 is their move, the answer isn't.
      game('white', 'e4', 'g6'),
    ];
    expect(playedAt(games, keyAfter('e4'))).toEqual([
      { uci: 'c7c5', games: 2 },
      { uci: 'd7d5', games: 1 },
      { uci: 'e7e5', games: 1 },
    ]);
    expect(playedAt(games, keyAfter())).toEqual([{ uci: 'e2e4', games: 1 }]);
    expect(playedAt(games, keyAfter('d4'))).toEqual([]);
  });

  it('knows a position reached by another order of moves', () => {
    const games = [game('black', 'Nf3', 'd5', 'd4', 'c6')];
    expect(playedAt(games, keyAfter('d4', 'd5', 'Nf3'))).toEqual([{ uci: 'c7c6', games: 1 }]);
  });

  it('counts a game once where it comes back to a position, by its first move there', () => {
    const games = [game('white', 'Nf3', 'Nf6', 'Ng1', 'Ng8', 'e4')];
    expect(playedAt(games, keyAfter())).toEqual([{ uci: 'g1f3', games: 1 }]);
  });
});

describe('profileOpponent', () => {
  it('plays their most played move, even one played once, then the engine past their games', async () => {
    const beyond = engine();
    const ned = profileOpponent(
      played(game('black', 'e4', 'c5', 'Nf3', 'e6'), game('black', 'e4', 'c5')),
      none,
      beyond,
    );
    expect(ned.name).toBe('Ned');
    expect(await ned.reply(E4)).toBe('c7c5');
    expect(await ned.reply(uciLine('e4', 'c5', 'Nf3'))).toBe('e7e6');
    expect(beyond.reply).not.toHaveBeenCalled();
    expect(await ned.reply(uciLine('d4'))).toEqual({ uci: 'a7a6', unguessed: 'lichess/ned' });
  });

  it('passes over a move that repeats the position while they played another', async () => {
    const shuffle = ['Nf3', 'Nf6', 'Ng1'];
    const back = game('black', ...shuffle, 'Ng8');
    const line = uciLine(...shuffle);
    const reply = (...games: ProfileGame[]) =>
      profileOpponent(played(...games), none, engine()).reply(line);
    expect(await reply(back, back, game('black', ...shuffle, 'd5'))).toBe('d7d5');
    expect(await reply(back)).toBe('f6g8');
  });

  it('meets each of their moves in turn in practice, the most played first', async () => {
    const games = played(
      game('black', 'e4', 'e5'),
      game('black', 'e4', 'c5'),
      game('black', 'e4', 'c5'),
    );
    const pick = leastMet()(games);
    // A new opponent each render, as a screen makes one, with the pick it keeps.
    const run = (line: readonly string[]) =>
      profileOpponent(games, none, engine(), pick).reply(line);
    const first = [...E4];
    expect(await run(first)).toBe('c7c5');
    expect(await run(first)).toBe('c7c5');
    expect(await run([...E4])).toBe('e7e5');
    expect(await run([...E4])).toBe('c7c5');
    expect(await run(uciLine('d4'))).toEqual({ uci: 'a7a6', unguessed: 'lichess/ned' });
  });

  it('meets each of their moves, also where two of them lead to one position', async () => {
    const start = ['e4', 'c6', 'd4', 'd5', 'e5', 'Bf5', 'Nf3'];
    const games = played(
      ...Array.from({ length: 4 }, () => game('black', ...start, 'e6', 'Be2', 'c5')),
      ...Array.from({ length: 2 }, () => game('black', ...start, 'c5', 'Be2', 'e6')),
      game('black', ...start, 'c5', 'Be2', 'Nc6'),
    );
    const pick = leastMet()(games);
    const run = (...sans: string[]) =>
      profileOpponent(games, none, engine(), pick).reply(uciLine(...start, ...sans));
    // Their two fourth moves in turn, with 5.Be2 after each: 4...e6 5.Be2 c5 comes
    // to the position of 4...c5 5.Be2 e6, which is still to be met.
    expect(await run()).toBe('e7e6');
    expect(await run('e6', 'Be2')).toBe('c6c5');
    expect(await run()).toBe('c6c5');
    expect(await run('c5', 'Be2')).toBe('e7e6');
    expect(await run('c5', 'Be2')).toBe('b8c6');
  });

  it('plays the likeliest guess past their games, and in practice each in turn', async () => {
    const ned = played(game('black', 'e4', 'c5'));
    const guess = async () => [{ uci: 'd7d5' }, { uci: 'g8f6' }];
    const D4 = uciLine('d4');
    const d5 = { uci: 'd7d5', guessed: 'lichess/ned' };
    expect(await profileOpponent(ned, guess, engine()).reply(E4)).toBe('c7c5');
    expect(await profileOpponent(ned, guess, engine()).reply(D4)).toEqual(d5);
    const pick = leastMet()(ned);
    const run = () => profileOpponent(ned, guess, engine(), pick).reply([...D4]);
    const Nf6 = { uci: 'g8f6', guessed: 'lichess/ned' };
    expect([await run(), await run(), await run()]).toEqual([d5, Nf6, d5]);
  });

  it('says whose move the engine plays where the guess fails', async () => {
    const failing = () => Promise.reject(new Error('No network'));
    const ned = profileOpponent(played(game('black', 'e4', 'c5')), failing, engine());
    expect(await ned.reply(uciLine('d4'))).toEqual({ uci: 'a7a6', unguessed: 'lichess/ned' });
  });

  it('asked the same again in practice, forgets a pick that is no longer among their moves', async () => {
    const pick = leastMet()(played());
    const D4 = uciLine('d4');
    const guess = async () => [{ uci: 'd7d5' }];
    const reply = (games: ProfileGame[], guessing = guess) =>
      profileOpponent(played(...games), guessing, engine(), pick).reply(D4);
    expect(await reply([])).toEqual({ uci: 'd7d5', guessed: 'lichess/ned' });
    expect(await reply([], none)).toEqual({ uci: 'a7a6', unguessed: 'lichess/ned' });
    // Their games came meanwhile.
    expect(await reply([game('black', 'd4', 'Nf6')])).toBe('g8f6');
  });

  it('leaves the move to the engine where the guess fails', async () => {
    const guess = () => Promise.reject(new Error('no network'));
    expect(await profileOpponent(played(), guess, engine()).reply(E4)).toEqual({
      uci: 'a7a6',
      unguessed: 'lichess/ned',
    });
  });

  it('is asked again as Practice starts, which picks another way', () => {
    const ned = played(game('black', 'e4', 'e5'));
    const id = (pick?: ReturnType<ReturnType<typeof leastMet>>) =>
      profileOpponent(ned, none, engine(), pick).id;
    expect(id(leastMet()(ned))).not.toBe(id());
  });

  it('is asked again as their first games load, and not for more', () => {
    const id = (...games: ProfileGame[]) => profileOpponent(played(...games), none, engine()).id;
    const e5 = game('black', 'e4', 'e5');
    expect(id(e5)).not.toBe(id());
    expect(id(e5, e5)).toBe(id(e5));
    // The first at any pace, which guesses learn from, then the first at the one chosen.
    const rapid = (...games: ProfileGame[]) =>
      profileOpponent(playedPerson(profileOf(...games), 'rapid'), none, engine()).id;
    const counted = { ...e5, speed: 'rapid' as const };
    expect(new Set([rapid(), rapid(e5), rapid(e5, counted)]).size).toBe(3);
    expect(rapid(e5, counted, counted)).toBe(rapid(e5, counted));
  });

  it("answers the same turn by the new person's moves once another is chosen", async () => {
    const pickFor = leastMet();
    const ned = played(game('black', 'e4', 'c5'));
    const anna = playedPerson({ ...profileOf(game('black', 'e4', 'e5')), name: 'anna' });
    const run = (person: PlayedPerson) =>
      profileOpponent(person, none, engine(), pickFor(person)).reply(E4);
    expect(await run(ned)).toBe('c7c5');
    expect(await run(anna)).toBe('e7e5');
    expect(await run(ned)).toBe('c7c5');
  });

  it('meets their moves in practice apart at each pace', async () => {
    const pickFor = leastMet();
    const e5 = game('black', 'e4', 'e5');
    const c5 = game('black', 'e4', 'c5');
    const all = profileOf(c5, c5, e5);
    // The most played move first at each, though the other has met it.
    for (const move of ['c7c5', 'e7e5']) {
      for (const person of [playedPerson(all), playedPerson(all, 'blitz')]) {
        const opponent = profileOpponent(person, none, engine(), pickFor(person));
        expect(await opponent.reply([...E4])).toBe(move);
      }
    }
  });
});

describe('pastTheirGames', () => {
  it('is whether they have no game from where they last replied, or reply next', () => {
    const ned = profileOf(game('black', 'e4', 'c5', 'Nf3', 'd6'));
    const past = (...sans: string[]) => pastTheirGames(ned, 'black', uciLine(...sans));
    expect(past()).toBe(false);
    expect(past('e4')).toBe(false);
    expect(past('e4', 'c5', 'Nf3')).toBe(false);
    expect(past('d4')).toBe(true);
    // Still so while the learner thinks over the engine's answer.
    expect(past('d4', 'd5')).toBe(true);
  });

  it('is so everywhere with no game that counts', () => {
    expect(pastTheirGames(profileOf(), 'black', E4)).toBe(true);
    // Before their first turn too.
    expect(pastTheirGames(profileOf(), 'black', [])).toBe(true);
  });
});
