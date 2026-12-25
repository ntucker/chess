import { describe, expect, it } from '@jest/globals';

import { accuracyNamed } from './Accuracy';

describe('accuracyNamed', () => {
  it('names the score where the word fits beside a name', () => {
    expect([180, 179].map((room) => accuracyNamed(room, 1))).toEqual([true, false]);
  });

  it("asks for more room at the system's larger text", () => {
    expect([264, 263].map((room) => accuracyNamed(room, 1.5))).toEqual([true, false]);
  });
});
