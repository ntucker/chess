import { describe, expect, it } from '@jest/globals';

import { replay } from '@/game/replay';
import { uciLine } from '@/lesson/lesson.fixture';

import { departureWords, sideNames } from './reviewView';

describe('sideNames', () => {
  it("names each side's player, else You for the learner and Opponent", () => {
    expect(sideNames('black')).toEqual({ white: 'Opponent', black: 'You' });
    expect(sideNames('black', { white: 'Lance5500', black: 'TryingHard87' })).toEqual({
      white: 'Lance5500',
      black: 'TryingHard87',
    });
    expect(sideNames('white', { black: 'TryingHard87' })).toEqual({
      white: 'You',
      black: 'TryingHard87',
    });
  });
});

describe('departureWords', () => {
  const plies = replay(uciLine('e4', 'c6', 'd4', 'd5', 'h3'));
  const names = sideNames('black');

  it('names the side that left the guide and its move, and goes to the position after it', () => {
    expect(departureWords({ kind: 'left', ply: 4 }, plies, names)).toEqual({
      text: 'Opponent left the guide with 3.h3.',
      ply: 5,
    });
    expect(departureWords({ kind: 'left', ply: 3 }, plies, names)).toEqual({
      text: 'You left the guide with 2...d5.',
      ply: 4,
    });
  });

  it("names the guide's last move where its line ends", () => {
    expect(departureWords({ kind: 'ended', ply: 4 }, plies, names)).toEqual({
      text: 'The guide ends after 2...d5.',
      ply: 4,
    });
  });

  it('goes nowhere when the game followed the guide', () => {
    expect(departureWords({ kind: 'followed' }, plies, names)).toEqual({
      text: 'The game followed the guide to its end.',
    });
  });
});
