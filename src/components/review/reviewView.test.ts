import { describe, expect, it } from '@jest/globals';

import { sideNames } from './reviewView';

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
