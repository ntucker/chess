import { describe, expect, it } from '@jest/globals';

import type { InPlaceOf } from '@/game/game';
import { readShippedLesson, uciLine } from '@/lesson/lesson.fixture';
import { BC5 } from '@/lesson/opportunityGuide.fixture';
import { describeOpponent } from '@/opponent/opponent';
import { GUESSED_PLIES } from '@/profile/habits';
import { TRAINING_VERSION } from '@/profile/training';
import { personLesson } from '@/profile/lesson';
import { playedPerson } from '@/profile/person';
import { newProfile, type ProfileGames } from '@/profile/profile';
import { game } from '@/profile/profile.fixture';

import { describePerson, noneCounted } from './words';

const KNIGHTS_OUT_AND_BACK = ['g1f3', 'g8f6', 'f3g1', 'f6g8'];

describe('describePerson', () => {
  it('says whether their games are still to come, are past, or a move was guessed', () => {
    const ned = newProfile({ site: 'lichess', name: 'Ned' });
    const described = (profile: ProfileGames, guessedBy?: string) =>
      describePerson(playedPerson(profile), 'black', ['e2e4'], 1500, { guessed: guessedBy });
    const lead = (profile: ProfileGames) => described(profile).lead;
    expect(lead(ned)).toMatch(/^Until their games load, [a-z]/);
    expect(lead({ ...ned, complete: true })).toMatch(/^Past their games, [a-z]/);
    const theirs = { ...ned, games: [game('black', 'e4', 'c5')] };
    expect(lead(theirs)).toMatch(/^Their moves, then [a-z]/);
    // Nor where none of the games here is at the pace chosen.
    const atRapid = describePerson(
      playedPerson(theirs, 'rapid'),
      'black',
      ['e2e4'],
      1500,
      undefined,
    );
    expect(atRapid.lead).toMatch(/^Past their games, [a-z]/);
    const past = { ...ned, games: [game('black', 'd4', 'd5')] };
    expect(lead(past)).toMatch(/^Past their games, [a-z]/);
    expect(described(past)).toMatchObject({ marker: '' });
    // Also once a page of their games has come with the position it was guessed in.
    for (const profile of [past, theirs]) {
      expect(described(profile, 'lichess/ned')).toMatchObject({
        lead: expect.stringMatching(/^Guessed moves, then [a-z]/),
        marker: 'Guessed ·',
      });
    }
    // A network trained on them plays like them, not like its level.
    const byTrained = (line: readonly string[], last?: InPlaceOf, version = TRAINING_VERSION) =>
      describePerson(playedPerson(theirs), 'black', line, 1500, last, { games: 60, version });
    const trained = (line: readonly string[], version?: number) =>
      byTrained(line, undefined, version).style;
    // The bar ends in the person's own rating, which is not a level that plays.
    expect(byTrained(['e2e4'])).toMatchObject({
      lead: 'Their moves, then guesses · rated',
      rated: true,
    });
    expect(byTrained(['e2e4'], { guessed: 'lichess/ned' }).lead).toBe('Guessed moves · rated');
    expect(trained(['e2e4'])).toBe('Their moves, then Maia plays like them, trained on 60 games.');
    // One that learned only openings stops guessing, and the level it started from plays on.
    const shuffled = Array.from({ length: GUESSED_PLIES / 4 }, () => KNIGHTS_OUT_AND_BACK).flat();
    expect(trained(shuffled.slice(0, -1), 2)).toMatch(/trained on 60 games/);
    expect(trained(shuffled, 2)).toBe(`Past their games, ${describeOpponent(1500).style}`);
    expect(byTrained(shuffled, undefined, 2)).toMatchObject({
      lead: 'Past their games, plays like a',
      rated: false,
    });
    // One that learned whole games goes on.
    expect(byTrained(shuffled)).toMatchObject({
      lead: 'Past their games, guesses · rated',
      rated: true,
    });
    // Where the network couldn't guess their last move, that level played it.
    expect(byTrained(['d2d4', 'a7a6'], { unguessed: 'lichess/ned' })).toMatchObject({
      lead: 'Past their games, plays like a',
      rated: false,
    });
    expect(byTrained(['d2d4', 'a7a6'], { unguessed: 'lichess/erik' }).rated).toBe(true);
    // It is asked again on their next turn.
    expect(byTrained(['d2d4', 'a7a6', 'c2c4'], { unguessed: 'lichess/ned' }).rated).toBe(true);
    // Their games may have the position even so late: their move comes first, then no guess.
    expect(byTrained([...shuffled, 'e2e4'], undefined, 2)).toMatchObject({
      lead: 'Their moves, then plays like a',
      rated: false,
    });
    // White's last guess is the move before, so Black's turn after it tells who plays next.
    const asWhite = (plies: number) =>
      describePerson(playedPerson(past), 'white', shuffled.slice(0, plies), 1500, undefined, {
        games: 60,
        version: 2,
      }).rated;
    expect([GUESSED_PLIES - 2, GUESSED_PLIES - 1].map(asWhite)).toEqual([true, false]);
    // A guess at another person's move, chosen before: also one with the same name elsewhere.
    for (const other of ['lichess/erik', 'chess.com/ned']) {
      expect(described(past, other)).toEqual(described(past));
    }
  });
});

const STAFFORD = readShippedLesson('stafford');
const LONDON = readShippedLesson('london');

describe('noneCounted', () => {
  const games = ['Be2', 'Bg5'].map((san) => game('white', ...BC5, san));
  const ned = { ...newProfile({ site: 'lichess', name: 'Ned' }), games };
  const lesson = personLesson(STAFFORD, games);
  const said = (...sans: string[]) =>
    noneCounted(playedPerson(ned), lesson, uciLine(...sans), 'Lichess players rated 1400–1599');

  it("names the move that leaves a person's games, or says they have none here", () => {
    expect(said(...BC5)).toBeUndefined();
    expect(said('e4', 'e5', 'Bc4')).toBe(
      'Ned plays 2.Bc4 in none of their 2 games. These count Lichess players rated 1400–1599.',
    );
    // The learner's own move left them.
    expect(said('e4', 'e5', 'Nf3', 'd6')).toMatch(/^None of Ned's games gets here\. These count/);
    const atBlitz = (...sans: string[]) =>
      noneCounted(playedPerson(ned, 'blitz'), lesson, uciLine(...sans), undefined);
    expect(atBlitz('e4', 'e5', 'Bc4')).toBe('Ned plays 2.Bc4 in none of their 2 blitz games.');
    expect(atBlitz('e4', 'e5', 'Nf3', 'd6')).toBe("None of Ned's blitz games gets here.");
    // Also with no game at the pace, but not before any loads.
    // They move first in the one lesson, and the learner does in the other.
    for (const shipped of [STAFFORD, LONDON]) {
      const atRapid = (all: typeof games) =>
        noneCounted(
          playedPerson({ ...ned, games: all }, 'rapid'),
          personLesson(shipped, []),
          [],
          undefined,
        );
      expect(atRapid(games)).toBe("None of Ned's rapid games gets here.");
      expect(atRapid([])).toBeUndefined();
    }
  });

  it('says nothing of a move they play that the lesson leaves out', () => {
    const bishop = ['e4', 'e5', 'Bc4', 'Nf6'];
    const played = [...games, ...['Nc3', 'Qe2'].map((san) => game('white', ...bishop, san))];
    const stafford = personLesson(STAFFORD, played);
    const after = (...sans: string[]) =>
      noneCounted(playedPerson({ ...ned, games: played }), stafford, uciLine(...sans), undefined);
    expect(after('e4', 'e5', 'Bc4')).toBeUndefined();
    // A later move they never play still leaves them.
    expect(after(...bishop, 'd3')).toBe('Ned plays 3.d3 in none of their 2 games.');
  });

  it('says nothing more once another order of moves is back in their games', () => {
    // Ned opens 1.e4, never 1.Nf3, and these are the same positions from White's second move on.
    expect(said('Nf3', 'Nf6')).toMatch(/^Ned plays 1\.Nf3 in none of/);
    expect(said('Nf3', 'e5', 'e4')).toBeUndefined();
    expect(said('Nf3', 'e5', 'e4', 'Nf6')).toBeUndefined();
    // Out of them again, by the move that left them last.
    expect(said('Nf3', 'e5', 'e4', 'Nf6', 'd3')).toMatch(/^Ned plays 3\.d3 in none of/);
  });
});
