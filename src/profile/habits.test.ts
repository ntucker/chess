import { describe, expect, it } from '@jest/globals';

import type { GameSite } from '@/game/origin';
import { keyAfter, uciLine } from '@/lesson/lesson.fixture';
import { positionHash } from '@/progress/progress';

import {
  type AccountHabits,
  guesses,
  guessRating,
  habitRating,
  habitsOfAll,
  habitsText,
  isTheirOwn,
  levelRatings,
  likely,
  parseHabits,
  partRead,
  positionsLike,
  sharesInOrder,
  unread,
  withReadings,
} from './habits';
import { game, profileOf } from './profile.fixture';

const UNREAD: AccountHabits = { site: 'lichess', name: 'Ned', rating: undefined, readings: {} };

/** A fingerprint that points mostly along `axis`, and `lean` of the way along the next one. */
const pointing = (axis: number, lean = 0) =>
  Float32Array.from({ length: 64 }, (_, i) => (i === axis ? 1 : i === axis + 1 ? lean : 0));

const at = (...sans: string[]) => positionHash(keyAfter(...sans));

/** Someone with a game at each of `ratings`. */
const rated = (ratings: readonly number[], site: GameSite = 'lichess') =>
  profileOf(...ratings.map((rating) => ({ ...game('black', 'e4', 'c5'), site, rating })));

describe('unread', () => {
  const ned = profileOf(game('black', 'e4', 'c5', 'Nf3', 'd6'), game('black', 'e4', 'e5'));

  it('gives each position they moved in once, with a line to it, until it is read', () => {
    expect(unread(ned, UNREAD, 1500)).toEqual([
      { position: at('e4'), side: 'black', line: uciLine('e4') },
      { position: at('e4', 'c5', 'Nf3'), side: 'black', line: uciLine('e4', 'c5', 'Nf3') },
    ]);
    const expected = { shares: { c7c5: 1 }, fingerprint: pointing(0) };
    const read = withReadings(UNREAD, ned.games, 1500, [[at('e4'), expected]]);
    expect(unread(ned, read, 1500).map(({ position }) => position)).toEqual([
      at('e4', 'c5', 'Nf3'),
    ]);
    expect([partRead(ned, UNREAD), partRead(ned, read)]).toEqual([0, 0.5]);
    // A reading that is no longer in their games doesn't count.
    expect(partRead(profileOf(game('black', 'd4', 'd5')), read)).toBe(0);
    // Another level starts over.
    expect(unread(ned, read, 1700)).toHaveLength(2);
    expect(Object.keys(withReadings(read, ned.games, 1700, []).readings)).toEqual([]);
    // What left their games goes.
    expect(Object.keys(withReadings(read, [], 1500, []).readings)).toEqual([]);
  });
});

describe('guessRating', () => {
  const expected = { shares: { c7c5: 1 }, fingerprint: pointing(0) };
  const ned = profileOf(...['e4', 'd4', 'c4', 'f4'].map((first) => game('black', first, 'g6')));
  const withRead = (...firsts: string[]) =>
    withReadings(
      UNREAD,
      ned.games,
      1500,
      firsts.map((first) => [at(first), expected]),
    );

  it('is none until half of their positions are read, or late in a game', () => {
    expect(guessRating(withRead('e4'), ned, 5)).toBeUndefined();
    expect(guessRating(withRead('e4', 'd4'), ned, 5)).toBe(1500);
    expect(guessRating(withRead('e4', 'd4'), ned, 32)).toBeUndefined();
    expect(guessRating(withRead('e4', 'd4'), profileOf(), 5)).toBeUndefined();
  });
});

describe('habitRating', () => {
  it("is Maia's level nearest their rating, and stays while they are near it", () => {
    expect(habitRating(rated([1430]))).toBe(1400);
    expect(habitRating(rated([1430], 'chess.com'))).toBe(1600);
    // One with an account on each, whose ratings aren't the same on both.
    const both = [...rated([1580]).games, ...rated([1440, 1450], 'chess.com').games];
    expect(habitRating(profileOf(...both))).toBe(1600);
    expect(habitRating(rated([2600]))).toBe(1900);
    expect(habitRating(rated([]))).toBe(1500);
    expect(habitRating(rated([1510]), 1400)).toBe(1400);
    expect(habitRating(rated([1610]), 1400)).toBe(1600);
  });

  it('is their middle rating, whatever the pace of their latest game', () => {
    expect(habitRating(rated([1790, 1480, 1490, 1470, 1800]))).toBe(1500);
  });
});

describe('habitsOfAll', () => {
  const at1500 = { rating: 1500, readings: { a: 'one' } } as const;
  const also1500 = { rating: 1500, readings: { b: 'two' } } as const;
  const at1700 = { rating: 1700, readings: { c: 'three' } } as const;

  it('joins what is read of each account, and stays the same while theirs do', () => {
    const { rating, readings } = habitsOfAll([at1500, also1500], rated([1500]));
    expect([rating, readings]).toEqual([1500, { a: 'one', b: 'two' }]);
    expect(habitsOfAll([{ ...at1500 }, { ...also1500 }], rated([1500])).readings).toBe(readings);
    expect(habitsOfAll([at1500], rated([1500])).readings).toBe(at1500.readings);
    expect(habitsOfAll([], rated([1500]))).toEqual({ rating: undefined, readings: {} });
  });

  it('goes by the level of the first account read at one that suits their games', () => {
    expect(habitsOfAll([UNREAD, at1700, at1500, also1500], rated([1600]))).toEqual(at1700);
    // The first account's games made room for another person's, and the other's are of a stronger player.
    expect(habitsOfAll([at1500, at1700], rated([1800]))).toEqual(at1700);
    // Until any is read at such a level, the old one's readings do.
    expect(habitsOfAll([UNREAD, at1500, at1700], rated([1900]))).toEqual(at1500);
  });
});

describe('guesses', () => {
  // As Black they answer 1.e4 with 1...c5 and 1.d4 with 1...e5, which their level never does.
  const ned = profileOf(
    ...Array.from({ length: 6 }, () => game('black', 'e4', 'c5')),
    ...Array.from({ length: 6 }, () => game('black', 'd4', 'e5')),
    game('white', 'e4', 'e5', 'Nf3'),
  );
  const level = { e7e5: 0.45, c7c5: 0.25, d7d5: 0.25, a7a6: 0.05 };
  const habits = withReadings(UNREAD, ned.games, 1500, [
    [at('e4'), { shares: level, fingerprint: pointing(0) }],
    [at('d4'), { shares: { d7d5: 0.6, g8f6: 0.4 }, fingerprint: pointing(1) }],
    [at(), { shares: { e2e4: 1 }, fingerprint: pointing(3) }],
  ]);
  const guessAt = (fingerprint: Float32Array, kept = habits) =>
    guesses(positionsLike(kept, ned, 'black', fingerprint), [level, level, level]);

  it('raises what they play more than their level in the positions most like this one', () => {
    const [first] = guessAt(pointing(0, 0.1));
    expect(first.uci).toBe('c7c5');
    // 6 played against 1.5 expected in the position like it, and in all of them.
    expect(first.share).toBeGreaterThan(0.6);
    // Near their other habit it is the other move.
    expect(guessAt(pointing(1, 0.1))[0].uci).toBe('e7e5');
  });

  it('gives every move a share, and beside it their level’s and how often each played it', () => {
    const guessed = guessAt(pointing(0));
    expect(guessed.reduce((sum, { share }) => sum + share, 0)).toBeCloseTo(1, 5);
    const [own, ...rest] = guessed;
    expect(own.level).toBeCloseTo(level.c7c5, 5);
    // The other position is nothing like this one, so it hardly counts.
    expect(own.similar?.played).toBeCloseTo(6, 5);
    expect(own.similar?.expected).toBeCloseTo(6 * level.c7c5, 5);
    expect(isTheirOwn(own)).toBe(true);
    expect(rest.some(isTheirOwn)).toBe(false);
    // As likely, but only since they play it elsewhere.
    expect(isTheirOwn({ ...own, similar: { played: 0, expected: 1 } })).toBe(false);
    expect(guessed.map(({ uci }) => uci)).toContain('a7a6');
    expect(likely(guessed).map(({ uci }) => uci)).not.toContain('a7a6');
  });

  it('counts as played in positions like this one only what they played in similar ones', () => {
    // Near 1.d4, where neither they nor their level ever play 1...c5, which is their habit after 1.e4.
    const own = guessAt(pointing(1)).find(({ uci }) => uci === 'c7c5')!;
    expect(own).toMatchObject({ similar: { played: 0, expected: 0 } });
    expect(isTheirOwn({ ...own, share: 0.9 })).toBe(false);
  });

  it('takes a trained network at its word, which has no positions to tell by', () => {
    expect(isTheirOwn({ uci: 'c7c5', share: 0.5, level: 0.25 })).toBe(true);
    expect(isTheirOwn({ uci: 'c7c5', share: 0.5, level: 0.26 })).toBe(false);
  });

  it('counts the likeliest as likely, however little', () => {
    const even = [0.09, 0.08].map((share) => ({ ...guessAt(pointing(0))[0], share }));
    expect(likely(even)).toEqual([even[0]]);
  });

  it('gives none where no position of that side is like it', () => {
    expect(positionsLike(habits, ned, 'black', pointing(9))).toEqual([]);
    expect(positionsLike(habits, ned, 'black', pointing(3))).toEqual([]);
    expect(positionsLike(UNREAD, ned, 'black', pointing(0))).toEqual([]);
  });

  it('stays the same once saved', () => {
    const text = habitsText(habits);
    expect(guessAt(pointing(0, 0.3), parseHabits(text)!)).toEqual(guessAt(pointing(0, 0.3)));
    expect(parseHabits('{')).toBeUndefined();
    expect(parseHabits(text.replace('"version":"1.', '"version":"0.'))).toBeUndefined();
  });

  it('starts from the geometric mean of the estimates', () => {
    // With nothing of their own to go by here, the level alone: 0.04 and 0.64 make 0.16.
    const fair = withReadings(UNREAD, [game('black', 'c4', 'g6')], 1500, [
      [at('c4'), { shares: { g7g6: 1 }, fingerprint: pointing(0) }],
    ]);
    const alike = positionsLike(fair, profileOf(game('black', 'c4', 'g6')), 'black', pointing(0));
    const shares = [
      { e7e5: 0.04, c7c5: 0.95, a7a6: 0.01 },
      { e7e5: 0.64, c7c5: 0.35, a7a6: 0.01 },
    ];
    const [first, second] = guesses(alike, shares);
    expect(first.uci).toBe('c7c5');
    expect(first.share / second.share).toBeCloseTo(Math.sqrt(0.95 * 0.35) / 0.16, 4);
  });

  it('counts a position for a third as much where it is a little less alike', () => {
    const two = withReadings(UNREAD, ned.games, 1500, [
      [at('e4'), { shares: level, fingerprint: pointing(0) }],
      // At an angle whose cosine is 0.97.
      [at('d4'), { shares: level, fingerprint: pointing(0, 0.25) }],
    ]);
    const weights = positionsLike(two, ned, 'black', pointing(0)).map(({ weight }) => weight);
    expect(weights).toHaveLength(2);
    expect(Math.max(...weights)).toBe(1);
    // e to the power of -(the difference, as kept) / 0.03.
    expect(Math.min(...weights)).toBeCloseTo(0.34735, 4);
  });

  it("starts from Maia at their level and a step either side, an end of Maia's range counted twice", () => {
    expect(([1100, 1500, 1900] as const).map(levelRatings)).toEqual([
      [1100, 1100, 1200],
      [1400, 1500, 1600],
      [1800, 1900, 1900],
    ]);
  });

  it('leaves out a damaged reading', () => {
    const damaged = (reading: string) =>
      parseHabits(
        habitsText({ ...habits, readings: { ...habits.readings, [at('e4')]: reading } }),
      )!;
    expect(Object.keys(damaged('C').readings)).toHaveLength(2);
    // All zeros.
    expect(Object.keys(damaged(`${'B'.repeat(64)}c7c5 100`).readings)).toHaveLength(2);
  });
});

it('has the likeliest move first', () => {
  expect(sharesInOrder({ a2a3: 0.1, e2e4: 0.7, d2d4: 0.2 }).map(({ uci }) => uci)).toEqual([
    'e2e4',
    'd2d4',
    'a2a3',
  ]);
});
