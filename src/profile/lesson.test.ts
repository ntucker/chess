import { describe, expect, it } from '@jest/globals';

import { keyAfter, readShippedLesson, uci, uciLine } from '@/lesson/lesson.fixture';
import { lessonOpportunities } from '@/lesson/opportunities';
import { type GuideReply, opportunityGuide } from '@/lesson/opportunityGuide';
import { BC5, START } from '@/lesson/opportunityGuide.fixture';
import { lineLeft } from '@/lesson/select';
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

  it('says where a line leaves their games', () => {
    const lesson = personLesson(STAFFORD, after('Be2', 'Be2'));
    expect(lineLeft(lesson, uciLine(...BC5, 'Be2'))).toBeUndefined();
    expect(lineLeft(lesson, uciLine(...BC5, 'Bg5'))).toEqual({ ply: BC5.length, games: 2 });
    // The learner's own move left them, or nobody's games are counted.
    expect(lineLeft(lesson, uciLine('e4', 'c5', 'Nf3'))).toBeUndefined();
    expect(lineLeft(STAFFORD, uciLine(...BC5, 'Bg5'))).toBeUndefined();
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
