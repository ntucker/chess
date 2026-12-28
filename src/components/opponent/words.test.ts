import { describe, expect, it } from '@jest/globals';

import { newProfile } from '@/profile/profile';

import { theirMoves } from './words';

describe('theirMoves', () => {
  it('says whether their games are still to come, or there are none', () => {
    const ned = newProfile({ site: 'lichess', name: 'Ned' });
    expect(theirMoves(ned, 'black', ['e2e4'])).toBe('Until their games load,');
    expect(theirMoves({ ...ned, complete: true }, 'black', ['e2e4'])).toBe('Past their games,');
  });
});
