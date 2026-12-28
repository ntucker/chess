import { describe, expect, it } from '@jest/globals';

import { readShippedLesson, uciLine } from '@/lesson/lesson.fixture';
import { lessonIndex } from '@/lesson/openings';
import { atOnce } from '@/slices';

import { lessonsAgainst, type OwnTrap, ownTraps, worstTraps } from './ownTraps';
import type { ProfileGame } from './profile';
import { game } from './profile.fixture';

const STAFFORD = readShippedLesson('stafford');
/** The Stafford's trap at 5...Bc5, where 6.Bg5? loses the queen. */
const PIN = ['e4', 'e5', 'Nf3', 'Nf6', 'Nxe5', 'Nc6', 'Nxc6', 'dxc6', 'd3', 'Bc5'];

const times = (count: number, played: ProfileGame) => Array.from({ length: count }, () => played);
const atPin = (games: readonly ProfileGame[]) =>
  atOnce(ownTraps(STAFFORD, games, 1500)).find(
    ({ line }) => line.join() === uciLine(...PIN).join(),
  );

describe('lessonsAgainst', () => {
  const index = lessonIndex([STAFFORD]);

  it('are those an opponent can get by what they play', () => {
    expect(lessonsAgainst(index, [game('white', 'e4', 'e5', 'Nf3')])).toEqual(['stafford']);
    expect(lessonsAgainst(index, [game('white', 'd4', 'd5')])).toEqual([]);
    // Their games as the other side say nothing of it.
    expect(lessonsAgainst(index, [game('black', 'e4', 'e5', 'Nf3')])).toEqual([]);
  });
});

describe('ownTraps', () => {
  it('counts how often they get there and fall for it', () => {
    const games = [
      ...times(3, game('white', ...PIN, 'Bg5')),
      ...times(1, game('white', ...PIN, 'Be2')),
    ];
    expect(atPin(games)).toMatchObject({
      side: 'white',
      name: 'Pin that backfires',
      mistake: uciLine(...PIN, 'Bg5').at(-1),
      reach: 1,
      met: 4,
      fell: 3,
      knownPlies: PIN.length,
      oncePly: undefined,
    });
  });

  it('says where their games end, and which move they played only once', () => {
    const games = [
      ...times(2, game('white', 'e4', 'e5', 'Nf3', 'Nf6', 'Nxe5', 'Nc6')),
      game('white', 'e4', 'e5', 'Nf3', 'Nf6', 'Nxe5', 'Nc6', 'Nxc6', 'dxc6'),
    ];
    // 4.Nxc6 once, and none of their games has a fifth move.
    expect(atPin(games)).toMatchObject({ knownPlies: 8, oncePly: 6, met: 0, fell: 0 });
  });

  it('leaves out a trap their moves keep clear of', () => {
    expect(atPin(times(3, game('white', 'e4', 'e5', 'Nf3', 'Nf6', 'd3')))).toBeUndefined();
  });
});

it('names the costliest traps, one for each way in', () => {
  const trap = (cost: number, ...sans: string[]) =>
    ({ cost, line: uciLine(...sans) }) as unknown as OwnTrap;
  const first = trap(0.2, 'e4', 'e5');
  const deeper = trap(0.1, 'e4', 'e5', 'Nf3', 'Nf6');
  const other = trap(0.3, 'd4');
  expect(worstTraps([deeper, first, other])).toEqual([other, first]);
});
