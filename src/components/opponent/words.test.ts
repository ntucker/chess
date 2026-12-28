import { describe, expect, it } from '@jest/globals';

import { newProfile, type ProfileGames } from '@/profile/profile';

import { describePerson } from './words';

describe('describePerson', () => {
  it('says whether their games are still to come, or there are none', () => {
    const ned = newProfile({ site: 'lichess', name: 'Ned' });
    const lead = (profile: ProfileGames) => describePerson(profile, 'black', ['e2e4'], 1500).lead;
    expect(lead(ned)).toMatch(/^Until their games load, [a-z]/);
    expect(lead({ ...ned, complete: true })).toMatch(/^Past their games, [a-z]/);
  });
});
