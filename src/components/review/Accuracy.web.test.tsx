import { describe, expect, it } from '@jest/globals';

import { accuracyNamed } from './Accuracy';

describe('accuracyNamed', () => {
  it('names the score where the word fits beside a name and its captured pieces', () => {
    expect([268, 267].map((room) => accuracyNamed(room, 1))).toEqual([true, false]);
  });

  it("asks for more room at the system's larger text", () => {
    expect([396, 395].map((room) => accuracyNamed(room, 1.5))).toEqual([true, false]);
  });
});
