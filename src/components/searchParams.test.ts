import { describe, expect, it } from '@jest/globals';

import { firstParams } from './searchParams';

describe('firstParams', () => {
  it('reads a repeated param as its first, and an absent one as none', () => {
    expect(
      firstParams(['moves', 'side', 'ply'], { moves: ['e2e4', 'd2d4'], side: 'black' }),
    ).toEqual({ moves: 'e2e4', side: 'black', ply: undefined });
  });

  it('leaves out params it is not asked for', () => {
    const params = { side: 'black', key: 'x' };
    expect(Object.keys(firstParams(['side'], params))).toEqual(['side']);
  });
});
