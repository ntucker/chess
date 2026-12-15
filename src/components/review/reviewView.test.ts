import { describe, expect, it } from '@jest/globals';

import { replay } from '@/game/replay';
import { uciLine } from '@/lesson/lesson.fixture';

import { departureWords, reviewScoresheet, sideNames } from './reviewView';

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
      text: 'Every move of the game is in the guide.',
    });
  });
});

describe('reviewScoresheet', () => {
  it("marks a waiting move with its sketch's label, as the graph does, else its state", () => {
    const { marks } = reviewScoresheet({
      plies: replay(['e2e4', 'e7e5', 'g1f3', 'b8c6']),
      moves: [
        { ply: 0, mover: 'white', status: 'judged', quality: 'best', before: 0.5, after: 0.5 },
        { ply: 1, mover: 'black', status: 'waiting', sketch: 'inaccuracy' },
        { ply: 2, mover: 'white', status: 'waiting' },
        { ply: 3, mover: 'black', status: 'failed' },
      ],
      ply: 0,
      goto: () => {},
    });
    expect(marks).toEqual(['best', 'inaccuracy', 'waiting', 'failed']);
  });
});
