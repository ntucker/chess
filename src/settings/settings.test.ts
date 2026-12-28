import { describe, expect, it } from '@jest/globals';

import { OPPONENTS } from '@/opponent/opponent';

import { DEFAULT_SETTINGS, parseSettings, settingsReducer } from './settings';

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

  it('reads a Patricia step saved under its old name as the same step, and an unknown one as the default', () => {
    expect(parseSettings('{"opponent":"patricia-expert"}').opponent).toBe('patricia-8k');
    expect(parseSettings('{"opponent":"patricia-master"}').opponent).toBe('patricia-64k');
    expect(parseSettings('{"opponent":"toString"}').opponent).toBe(DEFAULT_SETTINGS.opponent);
  });
});
