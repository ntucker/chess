import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from '@jest/globals';

import { chanceText } from '@/analysis/quality';
import type { SetupMeasure } from '@/lesson/lesson';
import { keyAfter, readShippedLesson, uci, uciLine } from '@/lesson/lesson.fixture';
import { lessonOpportunities, personAhead } from '@/lesson/opportunities';
import { type GuideReply, opportunityGuide } from '@/lesson/opportunityGuide';
import { BC5, START } from '@/lesson/opportunityGuide.fixture';
import { setupTree } from '@/lesson/setupTree';
import { bandShare, personCount } from '@/lesson/share';

import { personLesson } from './lesson';
import { game } from './profile.fixture';

const NG6_SETUP: SetupMeasure = JSON.parse(
  readFileSync(join(__dirname, '../lesson/fixtures/italian-ng6-setup.json'), 'utf8'),
);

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

  it('tells how often they fall into a trap after a move, by their own games', () => {
    const oddsOf = (lesson: typeof STAFFORD) =>
      lessonOpportunities(lesson, BAND, uciLine(...D3)).ahead.odds.get(uci(...BC5))!;
    expect(oddsOf(STAFFORD).chance).toBeLessThan(0.7);
    expect(oddsOf(personLesson(STAFFORD, after('Bg5')))).toMatchObject({ chance: 1 });
    const half = oddsOf(personLesson(STAFFORD, after('Bg5', 'Be2')));
    // After the trap sprung at once, the reply that leads on, counted in their games.
    expect(half.branches[1].reply).toEqual({ move: 'Be2', share: 0.5, ofGames: 2 });
  });

  it('calls a trap certain where they fell into it in every game, one mistake or another', () => {
    const line = [...BC5, 'Be2', 'h5'];
    const chance = (...sans: string[]) => {
      const lesson = personLesson(
        STAFFORD,
        sans.map((san) => game('white', ...line, san)),
      );
      const { ahead } = lessonOpportunities(lesson, BAND, uciLine(...line.slice(0, -1)));
      return chanceText(ahead.odds.get(uci(...line))!.chance);
    };
    // Six games whose shares, added up in the lesson's order, come to just under 1.
    expect(chance('O-O', 'Bg5', 'Bg5', 'Bg5', 'Bg5', 'Nc3')).toBe('100%');
    expect(chance('O-O', 'Bg5', 'Bg5', 'Bg5', 'Bg5', 'c3')).toBe('83%');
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
    const vienna = readShippedLesson('vienna-gambit');
    const line = ['e4', 'e5', 'Nc3', 'Nc6', 'f4', 'exf4', 'Nf3', 'g5', 'Bc4'];
    const won = (lesson: typeof vienna) => lesson.positions[keyAfter(...line)].setup!.won;
    // The importer's walk found twice the wins the stored lines have (0.15), after other replies.
    expect(won(vienna)[BAND]).toBeGreaterThan(0.28);
    expect(won(personLesson(vienna, [game('black', ...line, 'd6')]))).toEqual([0, 0, 0, 0, 0]);
  });

  it('makes a mistake they always play nearly certain to trap them, however rarely the band falls for it', () => {
    const { won } = personLesson(STAFFORD, after('Bg5')).positions[KEY].setup!;
    // Some bands fall for it in 1 game of 9. The lines after 6.Bg5 win some 95% of the time.
    expect(Math.min(...STAFFORD.positions[KEY].setup!.won)).toBeLessThan(0.12);
    expect(Math.min(...won)).toBeGreaterThan(0.9);
  });

  it('makes a trap no likelier than the lines their games do not lose for sure', () => {
    const line = [...START, 'd3', 'Bc5', 'h3', 'Bxf2+', 'Kxf2', 'Nxe4+', 'Kg1', 'Qd4+', 'Kh2'];
    const { won } = personLesson(STAFFORD, [game('white', ...line, 'Qe5+')]).positions[
      keyAfter(...line, 'Qe5+')
    ].setup!;
    // After 10.Kg1 Qd4+ he went back to h2, so only the lines after the band's other replies can win.
    const kings = setupTree(STAFFORD, keyAfter(...line, 'Qe5+'))!;
    const kg1 = kings.moves.find(({ uci }) => uci === 'h2g1')!;
    won.forEach((share, band) =>
      expect(share).toBeLessThanOrEqual(1 - bandShare(kings, band)(kg1)! + 1e-9),
    );
  });

  it('never makes a trap more than certain, where rounded counts sum to more than all games', () => {
    const line = 'e4 e5 Nf3 Nc6 Bc4 Bc5 c3 h6 b4 Bb6 b5 Na5 Bxf7+ Kxf7 Nxe5+ Ke7 Ng6+'.split(' ');
    // A set-up the shipped Italian once measured from 9.Ng6+: its 9...Kf7 counts round to more than all games.
    const shipped = readShippedLesson('italian');
    const key = keyAfter(...line);
    const position = { variation: 'italian', moves: [], setup: NG6_SETUP };
    const withSetup = { ...shipped, positions: { ...shipped.positions, [key]: position } };
    const italian = personLesson(withSetup, [game('black', ...line, 'Kf7')]);
    const { won } = italian.positions[key].setup!;
    expect(Math.max(...won)).toBe(1);
    expect(Math.min(...won)).toBeGreaterThan(0.99);
  });

  it('counts their games that join a trap further down, by another order of moves', () => {
    const london = readShippedLesson('london');
    const line = ['d4', 'c5', 'd5', 'Nf6', 'Nc3', 'e6', 'e4', 'exd5', 'e5', 'd4', 'exf6'];
    const { won, lines } = london.positions[keyAfter(...line)].setup!;
    // The same position before 7...Be7, with none of the turns before it in the lesson's lines.
    const other = 'e4 e6 e5 Nf6 exf6 Qxf6 d4 c5 d5 exd5 Nc3 d4 Qe2+ Be7 Nd5 Qe6'.split(' ');
    expect(keyAfter(...other.slice(0, 13))).toBe(keyAfter(...line, 'Qxf6', 'Qe2+'));
    const his = personLesson(london, [game('black', ...other)]);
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

describe('personAhead', () => {
  it("finds their games on a set-up's lines, where the guide has none of them", () => {
    // They get to 6.Be2 Ng4 by 5.Be2, never through 5...Bc5's position.
    const games = [game('white', ...D3.slice(0, -1), 'Be2', 'Bc5', 'd3', 'Ng4', 'Bxg4')];
    expect(personAhead(personLesson(STAFFORD, games), uciLine(...BC5))).toBe(true);
  });

  it('finds none where they left the guide before the board', () => {
    const games = [game('white', 'd4', 'd5', 'c4')];
    expect(personAhead(personLesson(STAFFORD, games), uciLine(...BC5))).toBe(false);
  });
});
