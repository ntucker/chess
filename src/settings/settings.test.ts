import { describe, expect, it } from '@jest/globals';

import { OPPONENTS } from '@/opponent/opponent';

import { DEFAULT_SETTINGS, parseSettings, settingsNow, settingsReducer } from './settings';

describe('settings', () => {
  it('ranks the opponents from Maia 1100 through Patricia up to full Stockfish', () => {
    expect(OPPONENTS).toEqual([
      1100,
      1200,
      1300,
      1400,
      1500,
      1600,
      1700,
      1800,
      1900,
      'patricia-2k',
      'patricia-8k',
      'patricia-64k',
      'patricia-full',
      'stockfish',
      'stockfish-full',
    ]);
  });

  it('reads back what it saved', () => {
    const chosen = settingsReducer(DEFAULT_SETTINGS, {
      type: 'chosen',
      choice: { opponent: 'stockfish' },
    });
    expect(chosen).toEqual({ ...DEFAULT_SETTINGS, opponent: 'stockfish' });
    const rated = {
      opponent: 1900,
      profile: { site: 'chess.com', name: 'Erik' },
      people: [
        { site: 'lichess', name: 'Anna', level: 'patricia-2k' },
        { site: 'chess.com', name: 'Erik', level: 1100 },
      ],
      mine: [{ site: 'lichess', name: 'Me' }],
      evaluationEngine: 'maia',
      auto: false,
      showMoves: false,
      showTraps: true,
      side: 'white',
      theme: 'dark',
      notation: 'letters',
    } as const;
    expect(parseSettings(JSON.stringify(rated))).toEqual(rated);
  });

  it('reads a value that is missing or no longer a choice as its default', () => {
    expect(parseSettings('{"opponent":1550,"evaluationEngine":"maia","auto":"no"}')).toEqual({
      ...DEFAULT_SETTINGS,
      opponent: 1500,
      evaluationEngine: 'maia',
    });
    expect(parseSettings('{"opponent":"1900","theme":"sepia"}')).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings('not json')).toEqual(DEFAULT_SETTINGS);
  });

  it('reads the people without the damaged ones, and nobody chosen who is not among them', () => {
    const people = [{ site: 'lichess', name: 'Anna' }, 'Ned', { site: 'playchess', name: 'Eve' }];
    const read = (name: string) =>
      parseSettings(JSON.stringify({ people, profile: { site: 'lichess', name } }));
    expect(read('anna')).toEqual({
      ...DEFAULT_SETTINGS,
      profile: { site: 'lichess', name: 'anna' },
      people: [{ site: 'lichess', name: 'Anna', level: 1500 }],
    });
    expect(read('Eve').profile).toBeUndefined();
  });

  it('gives each person their own strength, beside the one for nobody in particular', () => {
    const anna = { site: 'lichess', name: 'Anna' } as const;
    const own = { ...DEFAULT_SETTINGS, opponent: 1300 } as const;
    const added = settingsReducer(own, {
      type: 'personAdded',
      id: anna,
      level: 1800,
    });
    expect(settingsNow(added)).toMatchObject({ profile: anna, opponent: 1800 });
    const set = settingsReducer(added, { type: 'chosen', choice: { opponent: 1100 } });
    expect(settingsNow(set).opponent).toBe(1100);
    // Found again, they stay as set.
    const again = settingsReducer(set, { type: 'personAdded', id: anna, level: 1800 });
    expect(settingsNow(again).opponent).toBe(1100);
    // With no rating, a person starts at the learner's own strength, not the last person's.
    const ned = { site: 'lichess', name: 'Ned' } as const;
    const unrated = settingsReducer(set, { type: 'personAdded', id: ned, level: undefined });
    expect(settingsNow(unrated).opponent).toBe(1300);
    const nobody = settingsReducer(set, { type: 'chosen', choice: { profile: undefined } });
    expect(settingsNow(nobody).opponent).toBe(1300);
    expect(settingsReducer(set, { type: 'personRemoved', id: anna })).toEqual(own);
  });

  it('reads a Patricia step saved under its old name as the same step, and an unknown one as the default', () => {
    expect(parseSettings('{"opponent":"patricia-expert"}').opponent).toBe('patricia-8k');
    expect(parseSettings('{"opponent":"patricia-master"}').opponent).toBe('patricia-64k');
    expect(parseSettings('{"opponent":"toString"}').opponent).toBe(DEFAULT_SETTINGS.opponent);
  });
});
