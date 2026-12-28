import { describe, expect, it } from '@jest/globals';

import { readShippedLesson, uciLine } from '@/lesson/lesson.fixture';
import { BC5 } from '@/lesson/opportunityGuide.fixture';
import { personLesson } from '@/profile/lesson';
import { newProfile, type ProfileGames } from '@/profile/profile';
import { game } from '@/profile/profile.fixture';

import { describePerson, noneCounted } from './words';

describe('describePerson', () => {
  it('says whether their games are still to come, or there are none', () => {
    const ned = newProfile({ site: 'lichess', name: 'Ned' });
    const lead = (profile: ProfileGames) => describePerson(profile, 'black', ['e2e4'], 1500).lead;
    expect(lead(ned)).toMatch(/^Until their games load, [a-z]/);
    expect(lead({ ...ned, complete: true })).toMatch(/^Past their games, [a-z]/);
  });
});

describe('noneCounted', () => {
  const games = ['Be2', 'Bg5'].map((san) => game('white', ...BC5, san));
  const ned = { ...newProfile({ site: 'lichess', name: 'Ned' }), games };
  const lesson = personLesson(readShippedLesson('stafford'), games);
  const said = (...sans: string[]) =>
    noneCounted(ned, lesson, uciLine(...sans), 'Lichess players rated 1400–1599');

  it("names the move that leaves a person's games, or says they have none here", () => {
    expect(said(...BC5)).toBeUndefined();
    expect(said('e4', 'e5', 'Bc4')).toBe(
      'Ned plays 2.Bc4 in none of their 2 games. These count Lichess players rated 1400–1599.',
    );
    // The learner's own move left them.
    expect(said('e4', 'e5', 'Nf3', 'd6')).toMatch(/^None of Ned's games gets here\. These count/);
  });
});
