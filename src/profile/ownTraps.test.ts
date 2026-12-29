import { describe, expect, it } from '@jest/globals';

import { moverAt } from '@/game/replay';
import type { Lesson } from '@/lesson/lesson';
import { readShippedLesson, uciLine } from '@/lesson/lesson.fixture';
import { lessonIndex } from '@/lesson/openings';
import { lineKeys } from '@/lesson/select';
import { atOnce } from '@/slices';

import { lessonsAgainst, type OwnTrap, ownTraps, worstTraps } from './ownTraps';
import type { ProfileGame } from './profile';
import { game } from './profile.fixture';

const STAFFORD = readShippedLesson('stafford');
/** The Stafford's trap at 5...Bc5, where 6.Bg5? loses the queen. */
const PIN = ['e4', 'e5', 'Nf3', 'Nf6', 'Nxe5', 'Nc6', 'Nxc6', 'dxc6', 'd3', 'Bc5'];

const times = (count: number, played: ProfileGame) => Array.from({ length: count }, () => played);
const atPin = (games: readonly ProfileGame[], lesson = STAFFORD) =>
  atOnce(ownTraps(lesson, games, 1500)).find(({ line }) => line.join() === uciLine(...PIN).join());

/** `lesson` with the moves of `sans` in its guide too. */
function withLine(lesson: Lesson, sans: readonly string[]): Lesson {
  const line = uciLine(...sans);
  const keys = lineKeys(line);
  const positions = { ...lesson.positions };
  for (const [ply, uci] of line.entries()) {
    const here = positions[keys[ply]] ?? {
      variation: lesson.positions[keys[0]].variation,
      moves: [],
    };
    if (here.moves.some((move) => move.uci === uci)) continue;
    const book = moverAt(ply) === lesson.side;
    positions[keys[ply]] = { ...here, moves: [...here.moves, { uci, ...(book && { book }) }] };
  }
  return { ...lesson, positions };
}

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

  it('counts their own games where these get there only by a longer way round', () => {
    const opened = PIN.slice(0, 8);
    const detour = ['Be2', 'Be7', 'd3', 'Bd6', 'Bf1', 'Bc5'];
    const lesson = withLine(STAFFORD, [...opened, ...detour]);
    const games = times(2, game('white', ...opened, ...detour, 'Bg5'));
    expect(atPin(games, lesson)).toMatchObject({ reach: 1, met: 2, knownPlies: PIN.length });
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
