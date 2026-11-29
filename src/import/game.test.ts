import { describe, expect, it } from '@jest/globals';

import { dayLabel, gameFromPgn, gameLink, scoreOf, speedOf } from './game';

const LICHESS = `[Event "Rated blitz game"]
[Site "https://lichess.org/q7ZvsdUF"]
[Date "2017.12.28"]
[White "Lance5500"]
[Black "TryingHard87"]
[Result "1/2-1/2"]
[UTCDate "2017.12.28"]
[Variant "Standard"]
[TimeControl "300+3"]
[Opening "Semi-Slav Defense: Marshall Gambit"]

1. d4 { [%clk 0:05:00] } 1... d5 2. c4 c6 3. Nc3 e6 4. e4 dxe4 (4... Bb4 5. e5) 5. Nxe4 Bb4+ 1/2-1/2`;

const CHESS_COM = `[Event "Let's Play!"]
[White "ZARASDRTA"]
[Black "erik"]
[Result "1-0"]
[Date "2026.11.20"]
[TimeControl "1/86400"]
[ECOUrl "https://www.chess.com/openings/Pirc-Defense-Classical-Variation-5.Be3"]
[Link "https://www.chess.com/game/daily/1067252730"]

1. e4 {[%clk 0:00:00]} 1... d6 2. d4 Nf6 3. Nc3 g6 4. Nf3 Bg7 5. Be3 O-O 1-0`;

describe('gameFromPgn', () => {
  it("reads a lichess game's main line, players, result, opening, pace, day and page", () => {
    expect(gameFromPgn(LICHESS)).toEqual({
      moves: ['d2d4', 'd7d5', 'c2c4', 'c7c6', 'b1c3', 'e7e6', 'e2e4', 'd5e4', 'c3e4', 'f8b4'],
      players: { white: 'Lance5500', black: 'TryingHard87' },
      result: '1/2-1/2',
      opening: 'Semi-Slav Defense: Marshall Gambit',
      speed: 'blitz',
      date: '2017-12-28',
      from: 'https://lichess.org/q7ZvsdUF',
      standard: true,
    });
  });

  it("records castling as the app does, and names chess.com's opening from its address", () => {
    const game = gameFromPgn(CHESS_COM);
    expect(game?.moves.at(-1)).toBe('e8g8');
    expect(game).toMatchObject({
      opening: 'Pirc Defense Classical Variation',
      speed: 'daily',
      from: 'https://www.chess.com/game/daily/1067252730',
    });
  });

  it('reads bare movetext, and stops at the first illegal move', () => {
    expect(gameFromPgn('1. e4 e5 2. Nf3 Ke7 3. Qh5')).toMatchObject({
      moves: ['e2e4', 'e7e5', 'g1f3', 'e8e7'],
      players: {},
    });
    expect(gameFromPgn('1. e4 e5 2. Ke3')?.moves).toEqual(['e2e4', 'e7e5']);
  });

  it('marks a variant or a set-up position as not standard, with no moves', () => {
    const variant = gameFromPgn('[Variant "Chess960"]\n[FEN "x"]\n\n1. e4 e5 *');
    expect(variant).toMatchObject({ standard: false, moves: [] });
  });

  it('reads nothing from text with no moves', () => {
    expect(gameFromPgn('')).toBeUndefined();
    expect(gameFromPgn('hello there')).toBeUndefined();
  });
});

describe('speedOf', () => {
  it("sorts a clock by lichess's estimate: the base plus 40 increments", () => {
    expect(speedOf('60+0')).toBe('bullet');
    expect(speedOf('180+2')).toBe('blitz');
    expect(speedOf('abc')).toBeUndefined();
    expect(speedOf('600+0')).toBe('rapid');
    expect(speedOf('1800+30')).toBe('classical');
    expect(speedOf('1/259200')).toBe('daily');
    expect(speedOf(undefined)).toBeUndefined();
  });
});

describe('gameLink', () => {
  it('links only to a game page on lichess or chess.com, over https', () => {
    expect(gameLink('https://lichess.org/q7ZvsdUF')?.site).toBe('lichess');
    expect(gameLink('https://chess.com/game/live/1')?.site).toBe('chess.com');
    expect(gameLink('http://lichess.org/q7ZvsdUF')).toBeUndefined();
    expect(gameLink('https://lichess.org.evil.com/x')).toBeUndefined();
    expect(gameLink('javascript:alert(1)')).toBeUndefined();
  });
});

describe('scoreOf', () => {
  it('scores the game for the side the review takes', () => {
    expect(scoreOf('1-0', 'white')).toBe('1');
    expect(scoreOf('1-0', 'black')).toBe('0');
    expect(scoreOf('0-1', 'black')).toBe('1');
    expect(scoreOf('1/2-1/2', 'white')).toBe('½');
    expect(scoreOf(undefined, 'white')).toBeUndefined();
  });
});

describe('dayLabel', () => {
  const today = new Date(2026, 10, 29, 15, 0);
  it('says today and yesterday, the day this year, and the month in another', () => {
    expect(dayLabel('2026-11-29', today)).toBe('Today');
    expect(dayLabel('2026-11-28', today)).toBe('Yesterday');
    expect(dayLabel('2026-11-22', today)).toBe('Nov 22');
    expect(dayLabel('2017-12-28', today)).toBe('Dec 2017');
  });
});
