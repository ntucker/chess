import { describe, expect, it } from '@jest/globals';

import { maiaForBand, type MaiaRating, mistakesMade } from './ratings';

describe('maiaForBand', () => {
  it("picks the network nearest each lichess band's middle", () => {
    expect([1000, 1200, 1400, 1600, 1800].map(maiaForBand)).toEqual([1100, 1300, 1500, 1700, 1900]);
  });
});

describe('mistakesMade', () => {
  it('counts less of the mistakes expected the higher the rating, never none or more than all', () => {
    expect([1100, 1500, 1900].map((rating) => mistakesMade(rating as MaiaRating))).toEqual(
      [0.91, 0.75, 0.59].map((part) => expect.closeTo(part, 10)),
    );
  });
});
