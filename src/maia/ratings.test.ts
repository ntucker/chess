import { describe, expect, it } from '@jest/globals';

import { maiaForBand } from './ratings';

describe('maiaForBand', () => {
  it("picks the network nearest each lichess band's middle", () => {
    expect([1000, 1200, 1400, 1600, 1800].map(maiaForBand)).toEqual([1100, 1300, 1500, 1700, 1900]);
  });
});
