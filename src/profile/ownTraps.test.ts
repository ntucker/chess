import { describe, expect, it } from '@jest/globals';

import type { Color } from '@/game/replay';
import type { Lesson, PositionKey } from '@/lesson/lesson';
import { keyAfter, readShippedLesson, uci, uciLine, withMoves } from '@/lesson/lesson.fixture';
import { lessonIndex } from '@/lesson/openings';
import { guideLesson } from '@/lesson/openings.fixture';
import { opportunityGuide } from '@/lesson/opportunityGuide';
import { opponentBand } from '@/lesson/select';
import { bandShares } from '@/lesson/share';
import { atOnce } from '@/slices';

import { personLesson } from './lesson';
import { lessonsAgainst, type OwnTrap, ownTraps, worstTraps } from './ownTraps';
import type { ProfileGame } from './profile';
import { game } from './profile.fixture';

const STAFFORD = readShippedLesson('stafford');
/** The Stafford's trap at 5...Bc5, where 6.Bg5? lets Black offer the queen, and taking it gets White mated. */
const PIN = ['e4', 'e5', 'Nf3', 'Nf6', 'Nxe5', 'Nc6', 'Nxc6', 'dxc6', 'd3', 'Bc5'];

const times = (count: number, played: ProfileGame) => Array.from({ length: count }, () => played);
const trapAt = (games: readonly ProfileGame[], key: PositionKey, lesson = STAFFORD) =>
  atOnce(ownTraps(lesson, games, 1500)).find((trap) => trap.key === key);
const atPin = (games: readonly ProfileGame[], lesson = STAFFORD) =>
  trapAt(games, keyAfter(...PIN), lesson);

/** The Stafford with a longer way to its trap, which leaves the guide after `opened`. */
function withDetour(opened: readonly string[], line: readonly string[]): Lesson {
  const added = Object.entries(guideLesson('stafford', 'black', [...line]).positions).map(
    ([key, entry]) => [key, { ...entry, bestPlay: 0.5 }] as const,
  );
  return withMoves(
    { ...STAFFORD, positions: { ...Object.fromEntries(added), ...STAFFORD.positions } },
    keyAfter(...opened),
    (moves) => [...moves, { uci: uci(...line.slice(0, opened.length + 1)) }],
  );
}

describe('lessonsAgainst', () => {
  const index = lessonIndex([STAFFORD]);

  it('are those an opponent can get by what they play', () => {
    expect(lessonsAgainst(index, [game('white', 'e4', 'e5', 'Nf3')])).toEqual(['stafford']);
    expect(lessonsAgainst(index, [game('white', 'd4', 'd5')])).toEqual([]);
    // Their games as the other side say nothing of it.
    expect(lessonsAgainst(index, [game('black', 'e4', 'e5', 'Nf3')])).toEqual([]);
  });

  it('count one they allow in exactly a fifth of games, which 3/5 × 1/3 is stored as just under', () => {
    // Alone, the Stafford is picked by 1.e4; beside another opening after 2.Nf3, by two of White's moves.
    const parted = lessonIndex([
      STAFFORD,
      guideLesson('open-game', 'black', ['e4', 'e5', 'Nf3', 'Nc6']),
    ]);
    // e4 in three of five, then Nf3 in one of three.
    const fifth = [
      game('white', 'e4', 'e5', 'Nf3'),
      game('white', 'e4', 'e5', 'Nc3'),
      game('white', 'e4', 'e5', 'Bc4'),
      ...times(2, game('white', 'd4', 'd5', 'Nf3')),
    ];
    expect(lessonsAgainst(parted, fifth)).toContain('stafford');
    expect(lessonsAgainst(parted, [...fifth, game('white', 'c4')])).not.toContain('stafford');
  });
});

describe('ownTraps', () => {
  it('counts how often they get there and play its mistake', () => {
    const games = [
      ...times(3, game('white', ...PIN, 'Bg5')),
      ...times(1, game('white', ...PIN, 'Be2')),
    ];
    expect(atPin(games)).toMatchObject({
      side: 'white',
      name: 'Pin that backfires',
      line: uciLine(...PIN),
      mistake: uci(...PIN, 'Bg5'),
      reach: 1,
      share: 0.75,
      met: 4,
      played: 3,
      unmetPly: undefined,
      once: false,
    });
  });

  it('counts players at their level where their games end', () => {
    const games = times(2, game('white', ...PIN.slice(0, 8)));
    const trap = atPin(games)!;
    expect(trap).toMatchObject({ unmetPly: 8, met: 0, played: 0, once: false, band: 1400 });
    const { moves } = STAFFORD.positions[keyAfter(...PIN)];
    const band = opponentBand(STAFFORD, 1500);
    const mistake = moves.find((move) => move.uci === uci(...PIN, 'Bg5'))!;
    expect(trap.share).toBe(bandShares(STAFFORD.positions[keyAfter(...PIN)], band)(mistake).share);
    expect(trap.estimated).toBe(false);
  });

  it("tells Maia's estimate from a count of players", () => {
    const opened = ['e4', 'd5', 'd4', 'c6', 'exd5', 'cxd5', 'c4', 'dxc4', 'Bxc4'];
    const games = [game('black', ...opened, 'Nf6', 'Nf3', 'Bg4', 'Ne5', 'Bh5')];
    const onB5 = keyAfter(...opened.slice(0, 8), 'Nf3', 'b5', 'a4');
    const trap = trapAt(games, onB5, readShippedLesson('blackmar-diemer'));
    expect(trap).toMatchObject({ estimated: true, met: 0, unmetPly: 9 });
  });

  it('leaves out one whose mistakes they never made there', () => {
    expect(atPin(times(2, game('white', ...PIN, 'h3')))).toBeUndefined();
  });

  it('leads there by moves they play, even if fewer would do', () => {
    const opened = PIN.slice(0, 8);
    const line = [...opened, 'Be2', 'Be7', 'd3', 'Bd6', 'Bf1', 'Bc5'];
    const lesson = withDetour(opened, line);
    const games = times(2, game('white', ...line, 'Bg5'));
    expect(atPin(games, lesson)).toMatchObject({
      line: uciLine(...line),
      reach: 1,
      met: 2,
      unmetPly: undefined,
    });
    // As an opponent's opened trap says it too.
    const band = opponentBand(lesson, 1500);
    const guide = opportunityGuide(personLesson(lesson, games), keyAfter(...PIN), band);
    expect(guide?.line).toEqual(uciLine(...line));
  });

  it('counts players at their level where its line leaves their games, though these come back to it', () => {
    const toFifth = PIN.slice(0, 8);
    const games = [
      ...times(2, game('white', ...toFifth, 'Nc3', 'Bc5', 'd3', 'Ng4', 'f3')),
      ...times(30, game('white', ...toFifth, 'd3', 'Be6', 'Nc3')),
    ];
    const line = [...toFifth, 'd3', 'Bc5', 'Nc3', 'Ng4'];
    const trap = trapAt(games, keyAfter(...line))!;
    expect(trap).toMatchObject({ line: uciLine(...line), met: 2, unmetPly: 10 });
    expect(trap.reach).toBeGreaterThan(2 / 32);
  });

  it('says it rests on one game only where no other gets there', () => {
    const toFifth = PIN.slice(0, 8);
    const viaD3 = [...toFifth, 'd3', 'Bc5', 'Nc3', 'Ng4'];
    const viaNc3 = [...toFifth, 'Nc3', 'Bc5', 'd3', 'Ng4'];
    const at = (games: readonly ProfileGame[]) => trapAt(games, keyAfter(...viaD3));
    const [d3, nc3] = [viaD3, viaNc3].map((line) => game('white', ...line));
    expect(at([d3])).toMatchObject({ once: true });
    expect(at([d3, nc3])).toMatchObject({ reach: 1, once: false });
  });

  it('says it rests on one game where they fell for it in only one', () => {
    const fell = game('white', ...PIN, 'Bg5', 'Nxe4', 'Bxd8');
    expect(atPin([fell, game('white', ...PIN, 'g3')])).toMatchObject({ once: true, played: 1 });
    expect(atPin([fell, fell])).toMatchObject({ once: false, played: 2 });
    // Twice in the mistake, but only once in the move after it that pays it off.
    const kept = game('white', ...PIN, 'Bg5', 'Nxe4', 'Be3');
    expect(atPin([fell, kept])).toMatchObject({ once: true, met: 2, played: 2 });
  });

  it('says so of a mistake they made once, though they made another there too', () => {
    const [bg5, nc3] = ['Bg5', 'Nc3'].map((mistake) => game('white', ...PIN, mistake));
    expect(atPin([bg5, nc3])).toMatchObject({ once: true, met: 2, played: 1 });
    expect(atPin([bg5, bg5, nc3])).toMatchObject({ once: false, met: 3, played: 2 });
  });

  it('leaves out a trap their moves keep clear of', () => {
    expect(atPin(times(3, game('white', 'e4', 'e5', 'Nf3', 'Nf6', 'd3')))).toBeUndefined();
  });
});

describe('worstTraps', () => {
  const trap = (cost: number, side: Color, ...sans: string[]): OwnTrap => ({
    key: keyAfter(...sans),
    name: undefined,
    side,
    line: uciLine(...sans),
    mistake: 'a2a3',
    reach: 1,
    share: 1,
    estimated: false,
    band: 1400,
    met: 1,
    played: 1,
    cost,
    unmetPly: undefined,
    once: false,
  });

  it('are the costliest, one for each way in', () => {
    const first = trap(0.2, 'white', 'e4', 'e5');
    const deeper = trap(0.1, 'white', 'e4', 'e5', 'Nf3', 'Nf6');
    const other = trap(0.3, 'white', 'd4', 'd5');
    expect(worstTraps([deeper, first, other])).toEqual([other, first]);
  });

  it('keep one for each side on the same moves', () => {
    const white = trap(0.2, 'white', 'e4', 'e5');
    const black = trap(0.3, 'black', 'e4', 'e5', 'Nf3');
    expect(worstTraps([white, black])).toEqual([black, white]);
  });

  it('name a position once, whichever way each lesson gets there', () => {
    const one = trap(0.3, 'white', 'e4', 'e5', 'Nf3', 'Nc6');
    const same = trap(0.2, 'white', 'Nf3', 'Nc6', 'e4', 'e5');
    expect(one.key).toBe(same.key);
    expect(worstTraps([one, same])).toEqual([one]);
  });
});
