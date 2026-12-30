import { describe, expect, it } from '@jest/globals';

import { newProfile, type ProfileGame, type ProfileId } from './profile';
import { game } from './profile.fixture';
import {
  countNewGames,
  parseTrained,
  planTraining,
  type Trained,
  trainedGuesses,
  trainedText,
} from './training';

const NED: ProfileId = { site: 'lichess', name: 'Ned' };
const NED_K: ProfileId = { site: 'chess.com', name: 'ned_k' };
const PLAYED = game('white', 'e4', 'e5');
const NEWER = game('black', 'd4', 'd5');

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

describe('countNewGames', () => {
  it("counts an account's games since, and older ones loaded since", () => {
    expect(countNewGames([account(NED, games(1002, 104))], TRAINED)).toBe(4);
  });

  it('counts every game of an account joined since', () => {
    const accounts = [account(NED, games(1000, 100)), account(NED_K, games(500, 7))];
    expect(countNewGames(accounts, TRAINED)).toBe(7);
  });
});

describe('planTraining', () => {
  it('teaches all their games, and the newest 500 twice', () => {
    const accounts = [account(NED, games(1000, 700)), account(NED_K, games(2000, 100))];
    const plan = planTraining(accounts, 1600, TRAINED);
    expect(plan).toMatchObject({
      replaces: TRAINED,
      rating: 1600,
      games: 800,
      accounts: [
        { ...NED, since: 301, until: 1000 },
        { ...NED_K, since: 1901, until: 2000 },
      ],
    });
    expect(plan.tuning.games).toHaveLength(1300);
  });

  it('has the newest twice, whichever account had them', () => {
    const newest = Array.from({ length: 500 }, (_, i) => ({ ...NEWER, at: 2000 - i }));
    const accounts = [account(NED, games(1000, 100)), account(NED_K, newest)];
    const learned = planTraining(accounts, 1600).tuning.games;
    const timesOf = ({ side, moves }: ProfileGame) =>
      learned.filter((one) => one.side === side && one.moves === moves).length;
    expect([timesOf(NEWER), timesOf(PLAYED)]).toEqual([1000, 100]);
  });

  it('teaches a game by its side and moves alone', () => {
    const plan = planTraining([account(NED, games(1000, 1))], 1600);
    expect(plan.tuning.games[0]).toEqual({ side: 'white', moves: PLAYED.moves });
  });
});

it('has the likeliest move first', () => {
  expect(trainedGuesses({ a2a3: 0.1, e2e4: 0.7, d2d4: 0.2 }).map(({ uci }) => uci)).toEqual([
    'e2e4',
    'd2d4',
    'a2a3',
  ]);
});

it('knows an account without games as one it learned nothing of', () => {
  const accounts = [account(NED, games(1000, 60)), account(NED_K, [])];
  const plan = planTraining(accounts, 1600);
  expect(plan.accounts[1]).toEqual({ ...NED_K, since: 0, until: 0 });
  const trained = { ...TRAINED, accounts: plan.accounts };
  expect(countNewGames([accounts[0], account(NED_K, games(500, 7))], trained)).toBe(7);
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
