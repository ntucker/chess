import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { PixelRatio } from 'react-native';

import { accuracyNamed } from './Accuracy';

afterEach(() => {
  jest.restoreAllMocks();
});

describe('accuracyNamed', () => {
  it('names the score where the word fits beside a name', () => {
    expect([180, 179].map(accuracyNamed)).toEqual([true, false]);
  });

  it("asks for more room at the system's larger text", () => {
    jest.spyOn(PixelRatio, 'getFontScale').mockReturnValue(1.5);
    expect([264, 263].map(accuracyNamed)).toEqual([true, false]);
  });
});
