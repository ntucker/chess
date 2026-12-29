import { describe, expect, it } from '@jest/globals';

import type { LessonMove } from './lesson';
import { gameCountText, measuredIn, moveGames, moveShare, positionGames } from './share';

describe('moveShare', () => {
  it("divides by the position's own total where measured, else by the listed moves'", () => {
    expect(moveShare(30, 60, 120)).toBe(0.25);
    expect(moveShare(30, 60)).toBe(0.5);
  });

  it('has no share for a move without counts, or where nothing was counted', () => {
    expect(moveShare(undefined, 60)).toBeUndefined();
    expect(moveShare(0, 0)).toBeUndefined();
    expect(moveShare(5, 10, 0)).toBeUndefined();
  });
});

describe('moveGames and positionGames', () => {
  it('read one band, or every band summed', () => {
    expect(moveGames({ uci: 'e2e4', games: [1, 2, 3] }, 1)).toBe(2);
    expect(moveGames({ uci: 'e2e4', games: [1, 2, 3] }, 'all')).toBe(6);
    expect(moveGames({ uci: 'e2e4' }, 'all')).toBeUndefined();
    expect(positionGames({ variation: 'main', moves: [], games: [4, 5] }, 'all')).toBe(9);
  });
});

describe('measuredIn', () => {
  const at = (total: number[] | undefined, move: Partial<LessonMove>) => ({
    variation: 'v',
    ...(total && { games: total }),
    moves: [{ uci: 'e2e4', ...move }],
  });

  it('counts a position some games reach, or one where a move has a share', () => {
    expect(measuredIn(at([200], {}), 0)).toBe(true);
    expect(measuredIn(at(undefined, { games: [30] }), 0)).toBe(true);
    // Thin with nothing reaching it, but Maia's estimate gives the move a share.
    expect(measuredIn(at([0], { games: [0], estimate: [0.4] }), 0)).toBe(true);
  });

  it('leaves a position with no total, or a total of 0 and no share, unmeasured', () => {
    expect(measuredIn(at(undefined, {}), 0)).toBe(false);
    expect(measuredIn(at([0], { games: [0] }), 0)).toBe(false);
  });
});

describe('gameCountText', () => {
  it('counts a move in one person’s games in words', () => {
    const text = (games: number, of: number) => gameCountText({ games, of }, 'game');
    expect([text(8, 9), text(0, 9), text(1, 1), text(0, 1)]).toEqual([
      '8 of their 9 games',
      'none of their 9 games',
      'their one game',
      'none of their one game',
    ]);
    expect(gameCountText({ games: 1, of: 1 }, 'rapid game')).toBe('their one rapid game');
    expect(gameCountText({ games: 0, of: 9 }, 'rapid game')).toBe('none of their 9 rapid games');
    // Without the format, they may have more games than those counted.
    expect(gameCountText({ games: 3, of: 9 })).toBe('3 of their 9 counted games');
  });
});
