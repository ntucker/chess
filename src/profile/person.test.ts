import { describe, expect, it } from '@jest/globals';

import {
  choiceKey,
  gamesOfAll,
  hasAllWanted,
  isPersonChoice,
  isPersonId,
  loadedShare,
  parsePersonId,
  playedPerson,
} from './person';
import type { GameSite } from '@/game/origin';
import { newProfile, type ProfileGames } from './profile';
import { game } from './profile.fixture';

const account = (site: GameSite, ...times: number[]): ProfileGames => ({
  ...newProfile({ site, name: 'Ned' }),
  games: times.map((at) => ({ ...game('white', 'e4'), site, at })),
});

describe("a person's accounts", () => {
  it('count as one list of games, newest first, which is the same list while theirs are', () => {
    const lichess = account('lichess', 9, 5, 1);
    const chesscom = account('chess.com', 7, 6);
    const games = gamesOfAll([lichess, chesscom]);
    expect(games.map(({ at, site }) => [at, site])).toEqual([
      [9, 'lichess'],
      [7, 'chess.com'],
      [6, 'chess.com'],
      [5, 'lichess'],
      [1, 'lichess'],
    ]);
    expect(gamesOfAll([{ ...lichess, wanted: 1000 }, { ...chesscom }])).toBe(games);
    expect(gamesOfAll([lichess, account('chess.com', 7)])).toHaveLength(4);
    expect(gamesOfAll([lichess])).toBe(lichess.games);
    expect(gamesOfAll([])).toEqual([]);
  });

  it('are loaded once each has as many as wanted, or no more', () => {
    const some = { ...account('lichess', 3, 2, 1), wanted: 6 };
    const all = { ...account('chess.com', 1), complete: true };
    expect([hasAllWanted([some, all]), loadedShare([some, all])]).toEqual([false, 0.75]);
    expect([hasAllWanted([all]), loadedShare([all])]).toEqual([true, 1]);
    // Before the device answers.
    expect([hasAllWanted([]), loadedShare([])]).toEqual([false, 0]);
  });

  it('are read back each once, so that no game counts twice', () => {
    const ned = { site: 'lichess', name: 'Ned' };
    const other = { site: 'chess.com', name: 'ned_k' };
    const joined = { ...ned, also: [other] };
    expect([parsePersonId(joined), isPersonId(joined)]).toEqual([joined, true]);
    const twice = { ...ned, also: [{ ...ned, name: 'NED' }, other, other] };
    expect([parsePersonId(twice), isPersonId(twice)]).toEqual([joined, false]);
    expect(isPersonId({ ...ned, also: [{ site: 'chess.com' }] })).toBe(false);
    expect(isPersonId({ ...ned, also: 'ned_k' })).toBe(false);
    expect([isPersonId(ned), isPersonId(undefined)]).toEqual([true, false]);
  });
});

describe('a person played at one pace', () => {
  const blitz = game('white', 'e4');
  const rapid = { ...blitz, speed: 'rapid' } as const;
  const ned = { ...account('lichess'), games: [blitz, rapid] };

  it('counts those games alone, the same list each time, beside all of theirs', () => {
    const { games, whole } = playedPerson(ned, 'rapid');
    expect([games, whole]).toEqual([[rapid], ned]);
    expect(playedPerson({ ...ned }, 'rapid').games).toBe(games);
    expect(playedPerson(ned).games).toBe(ned.games);
    expect(playedPerson(ned, 'classical').games).toEqual([]);
  });

  it('is another choice, of a pace whose games are kept', () => {
    const at = (speed?: unknown) => ({ site: 'lichess', name: 'Ned', speed }) as const;
    expect(choiceKey(ned)).toBe('lichess/ned');
    expect(choiceKey(playedPerson(ned, 'rapid'))).toBe('lichess/ned rapid');
    expect([at(), at('rapid'), at('bullet'), at(1)].map(isPersonChoice)).toEqual([
      true,
      true,
      false,
      false,
    ]);
  });
});
