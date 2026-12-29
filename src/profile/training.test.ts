import { describe, expect, it } from '@jest/globals';

import { newProfile, type ProfileGame, type ProfileId } from './profile';
import { game } from './profile.fixture';
import {
  newGames,
  parseTrained,
  planTraining,
  type Trained,
  trainedGuesses,
  trainedText,
} from './training';

const NED: ProfileId = { site: 'lichess', name: 'Ned' };
const NED_K: ProfileId = { site: 'chess.com', name: 'ned_k' };
const PLAYED = game('white', 'e4', 'e5');

/** `count` games that started at `from` and each second before, newest first. */
const games = (from: number, count: number): ProfileGame[] =>
  Array.from({ length: count }, (_, i) => ({ ...PLAYED, at: from - i }));
const account = (id: ProfileId, played: readonly ProfileGame[]) => ({
  ...newProfile(id),
  games: played,
});

const TRAINED: Trained = {
  network: 'trained-1',
  rating: 1500,
  games: 100,
  accounts: [{ ...NED, since: 901, until: 1000 }],
};

describe('newGames', () => {
  it("has an account's games since, and older ones loaded since", () => {
    expect(newGames([account(NED, games(1002, 104))], TRAINED).map(({ at }) => at)).toEqual([
      1002, 1001, 900, 899,
    ]);
  });

  it('has none past the newest 500, which are not learned', () => {
    const trained = { ...TRAINED, accounts: [{ ...NED, since: 501, until: 1000 }] };
    expect(newGames([account(NED, games(1000, 700))], trained)).toEqual([]);
  });

  it('has every game of an account joined since', () => {
    const accounts = [account(NED, games(1000, 100)), account(NED_K, games(500, 7))];
    expect(newGames(accounts, TRAINED)).toHaveLength(7);
  });
});

describe('planTraining', () => {
  it('starts from their level, on their newest 500 games', () => {
    const plan = planTraining([account(NED, games(1000, 700))], 1600);
    expect(plan).toMatchObject({
      from: undefined,
      rating: 1600,
      games: 500,
      accounts: [{ ...NED, since: 501, until: 1000 }],
      tuning: { passes: 2 },
    });
    expect(plan.tuning.games).toHaveLength(500);
    expect(plan.tuning.games[0]).toEqual({ side: 'white', moves: PLAYED.moves });
  });

  it('goes on from what is trained, with three older games to each new one', () => {
    const plan = planTraining([account(NED, games(1010, 110))], 1600, TRAINED);
    expect(plan).toMatchObject({
      from: TRAINED,
      // The network's own level, wherever theirs is by now.
      rating: 1500,
      games: 110,
      accounts: [{ ...NED, since: 901, until: 1010 }],
      tuning: { passes: 1 },
    });
    expect(plan.tuning.games).toHaveLength(40);
  });

  it('starts over once as many games are new as it learned from', () => {
    const plan = planTraining([account(NED, games(1100, 200))], 1600, TRAINED);
    expect(plan).toMatchObject({ from: undefined, rating: 1600, games: 200 });
  });

  it('starts over once all the games to learn are new, however many it learned from', () => {
    const trained = { ...TRAINED, games: 501, accounts: [{ ...NED, since: 500, until: 1000 }] };
    const plan = planTraining([account(NED, games(1501, 1002))], 1600, trained);
    expect(plan).toMatchObject({ from: undefined, games: 500 });
  });
});

it('has the likeliest move first', () => {
  expect(trainedGuesses({ a2a3: 0.1, e2e4: 0.7, d2d4: 0.2 }).map(({ uci }) => uci)).toEqual([
    'e2e4',
    'd2d4',
    'a2a3',
  ]);
});

it('knows an account whose games are all too old to learn as one it learned nothing of', () => {
  const accounts = [account(NED, games(1000, 500)), account(NED_K, games(100, 5))];
  expect(planTraining(accounts, 1600).accounts).toEqual([
    { ...NED, since: 501, until: 1000 },
    { ...NED_K, since: 0, until: 0 },
  ]);
});

describe('parseTrained', () => {
  it('reads what trainedText made', () => {
    expect(parseTrained(trainedText(TRAINED))).toEqual(TRAINED);
  });

  it.each([
    ['nothing', ''],
    ['another level', trainedText({ ...TRAINED, rating: 1234 as never })],
    ['no accounts', trainedText({ ...TRAINED, accounts: [] })],
    [
      'a damaged account',
      trainedText({ ...TRAINED, accounts: [{ ...NED, since: 1, until: 'x' as never }] }),
    ],
  ])('reads %s as nothing', (_, text) => {
    expect(parseTrained(text)).toBeUndefined();
  });
});
