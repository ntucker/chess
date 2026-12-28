import { describe, expect, it } from '@jest/globals';

import { keyAfter, readShippedLesson, uci, uciLine } from '@/lesson/lesson.fixture';
import { lessonOpportunities } from '@/lesson/opportunities';
import { type GuideReply, opportunityGuide } from '@/lesson/opportunityGuide';
import { BC5, START } from '@/lesson/opportunityGuide.fixture';
import { personCount } from '@/lesson/share';

import { personLesson } from './lesson';
import { game } from './profile.fixture';

const STAFFORD = readShippedLesson('stafford');
const BAND = 1;
const D3 = BC5.slice(0, -1);
/** The set-up after 5.d3 Bc5, where 6.Bg5 is a mistake. */
const KEY = keyAfter(...BC5);

/** Ned's games as White, each `BC5` then a move of his. */
const after = (...sans: string[]) => sans.map((san) => game('white', ...BC5, san));
/** How the trap after 5...Bc5 stands from the board after `D3`. */
const setupIn = (lesson: typeof STAFFORD, line = uciLine(...D3)) =>
  lessonOpportunities(lesson, BAND, line).setups.find(({ key }) => key === KEY);
const reply = (replies: readonly GuideReply[], ...sans: string[]) =>
  replies.find(({ move }) => move.uci === uci(...sans))!;

describe('personLesson', () => {
  it('counts one game as all of them: a mistake played in it is certain, and any other reply never comes', () => {
    const { replies } = opportunityGuide(personLesson(STAFFORD, after('Bg5')), KEY, BAND)!;
    const mistake = reply(replies, ...BC5, 'Bg5');
    expect(mistake.share).toBe(1);
    expect(personCount(mistake)).toEqual({ games: 1, of: 1 });
    expect(personCount(reply(replies, ...BC5, 'Be2'))).toEqual({ games: 0, of: 1 });
  });

  it('ranks a trap by how often they fall for it', () => {
    const everyone = setupIn(STAFFORD)!;
    const falls = setupIn(personLesson(STAFFORD, after('Bg5', 'Bg5')))!;
    expect(falls.trapped).toBeGreaterThan(everyone.trapped!);
    expect(falls.trapped).toBeLessThanOrEqual(1);
    const half = setupIn(personLesson(STAFFORD, after('Bg5', 'Be2')))!;
    expect(half.trapped).toBeLessThan(falls.trapped!);
  });

  it('counts the lines they play to the end as they went, whatever a band makes of the trap', () => {
    const london = readShippedLesson('london');
    const line = ['d4', 'c5', 'd5', 'Nf6', 'Nc3', 'e6', 'e4', 'exd5', 'e5', 'd4', 'exf6'];
    const key = keyAfter(...line);
    // One takes on f6 and loses a piece, the other gets away.
    const games = [game('black', ...line, 'gxf6'), game('black', ...line, 'Qxf6', 'Qe2+', 'Kd8')];
    // The importer's walk found no trap here for these players.
    expect(london.positions[key].setup!.won[2]).toBe(0);
    expect(personLesson(london, games).positions[key].setup!.won).toEqual([
      0.5, 0.5, 0.5, 0.5, 0.5,
    ]);
  });

  it('finds no trap past a reply whose lines never end in one', () => {
    const line = [...START, 'Nc3', 'Bc5'];
    const won = (lesson: typeof STAFFORD) => lesson.positions[keyAfter(...line)].setup!.won[BAND];
    // The importer's walk found more wins than the stored lines have, after other replies.
    expect(won(STAFFORD)).toBeGreaterThan(0.3);
    expect(won(personLesson(STAFFORD, [game('white', ...line, 'Be2')]))).toBe(0);
  });

  it('counts their games that join a trap further down, by another order of moves', () => {
    const london = readShippedLesson('london');
    const line = ['d4', 'c5', 'd5', 'Nf6', 'Nc3', 'e6', 'e4', 'exd5', 'e5', 'd4', 'exf6'];
    const { won, lines } = london.positions[keyAfter(...line)].setup!;
    const joined = [...line, 'Qxf6', 'Qe2+'];
    const whole = game('black', ...joined, 'Be7', 'Nd5', 'Qe6');
    // The turns before they join it are other positions.
    const movedIn = whole.movedIn.map((hash, turn) => (turn < 6 ? `other ${turn}` : hash));
    const his = personLesson(london, [{ ...whole, movedIn }]);
    // 6...Qxf6 comes in 27 of 208 games of the second band, and then always goes his way. The
    // others stay at the none the importer's walk found.
    expect([won[1], lines!.games![1]]).toEqual([0, 208]);
    expect(his.positions[keyAfter(...line)].setup!.won[1]).toBeCloseTo(27 / 208, 5);
  });

  it('keeps a trap that does not pay against them, ranked by what it costs', () => {
    // From the start, the gambit's own cost outweighs what is left to fall for after 6.Be2.
    const { trapped, score } = setupIn(personLesson(STAFFORD, after('Be2', 'Be2')), [])!;
    expect(trapped).toBeLessThan(setupIn(STAFFORD, [])!.trapped!);
    expect(score).toBeLessThan(0);
  });

  it('gets to a trap as often as they play the moves there', () => {
    const [toTrap] = after('Be2');
    const other = game('white', ...START, 'Nc3', 'Bc5');
    // From the position before their fifth move, which two games of three play on with 5.d3.
    const lesson = personLesson(STAFFORD, [toTrap, toTrap, other]);
    expect(setupIn(lesson, uciLine(...START))!.reach).toBeCloseTo(2 / 3, 5);
  });

  it('keeps the counts of the band where they have no game', () => {
    const lesson = personLesson(STAFFORD, after('Be2'));
    const away = keyAfter(...START, 'Nc3', 'Bc5');
    expect(lesson.positions[away]).toBe(STAFFORD.positions[away]);
    expect(personLesson(STAFFORD, [game('white', 'd4', 'd5')]).positions[KEY]).toBe(
      STAFFORD.positions[KEY],
    );
  });

  it('is one lesson for every screen that asks with the same games', () => {
    const games = after('Bg5');
    expect(personLesson(STAFFORD, games)).toBe(personLesson(STAFFORD, games));
    expect(personLesson(STAFFORD, after('Be2'))).not.toBe(personLesson(STAFFORD, games));
  });

  it("is the lesson itself for a person none of whose games are its opponent's", () => {
    expect(personLesson(STAFFORD, [])).toBe(STAFFORD);
    expect(personLesson(STAFFORD, [game('black', ...BC5)])).toBe(STAFFORD);
  });
});
