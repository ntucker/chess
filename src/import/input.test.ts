import { describe, expect, it } from '@jest/globals';

import { readInput } from './input';

describe('readInput', () => {
  it("reads a lichess game's link however it is copied: player links, sides, move anchors, no https", () => {
    expect(readInput('https://lichess.org/q7ZvsdUF')).toEqual({ kind: 'lichess', id: 'q7ZvsdUF' });
    expect(readInput(' lichess.org/q7ZvsdUFabcd#12 ')).toEqual({ kind: 'lichess', id: 'q7ZvsdUF' });
    expect(readInput('https://lichess.org/q7ZvsdUF/black')).toEqual({
      kind: 'lichess',
      id: 'q7ZvsdUF',
      side: 'black',
    });
    expect(readInput('lichess.org/q7ZvsdUF/Black')).toEqual({
      kind: 'lichess',
      id: 'q7ZvsdUF',
      side: 'black',
    });
    expect(readInput('https://en.lichess.org/q7ZvsdUFabcd/white/')).toEqual({
      kind: 'lichess',
      id: 'q7ZvsdUF',
      side: 'white',
    });
  });

  it("reads a chess.com game's link from its game, old game or analysis page, live or daily", () => {
    const live = { kind: 'chesscom', id: '186299800014', type: 'live' };
    expect(readInput('https://www.chess.com/game/live/186299800014')).toEqual(live);
    expect(readInput('chess.com/live/game/186299800014?username=erik')).toEqual(live);
    expect(readInput('https://www.chess.com/analysis/game/live/186299800014/')).toEqual(live);
    expect(readInput('https://www.chess.com/game/daily/1067252730#move=3')).toEqual({
      kind: 'chesscom',
      id: '1067252730',
      type: 'daily',
    });
    // A chess.com page that isn't a game.
    expect(readInput('https://www.chess.com/member/erik')).toBeUndefined();
    expect(readInput('https://www.chess.com/game/live/abc')).toBeUndefined();
  });

  it("reads a single word as a player's name, as lichess allows names", () => {
    expect(readInput('erik')).toEqual({ kind: 'username', name: 'erik' });
    expect(readInput(' Lance5500\n')).toEqual({ kind: 'username', name: 'Lance5500' });
    expect(readInput('fianchetto_fred')).toEqual({ kind: 'username', name: 'fianchetto_fred' });
    // Even a word that is also a move.
    expect(readInput('e4')).toEqual({ kind: 'username', name: 'e4' });
    // Too short, or ending in a mark: not a name, and not a game either.
    expect(readInput('x')).toBeUndefined();
    expect(readInput('fred_')).toBeUndefined();
  });

  it('reads anything else as a PGN, and nothing from text with no game', () => {
    expect(readInput('1. e4 e5 2. Nf3')).toMatchObject({
      kind: 'pgn',
      game: { moves: ['e2e4', 'e7e5', 'g1f3'] },
    });
    // Another site's page, or a lichess page that isn't a game.
    expect(readInput('https://example.com/q7ZvsdUF')).toBeUndefined();
    expect(readInput('https://lichess.org/@/erik')).toBeUndefined();
    expect(readInput('hello there')).toBeUndefined();
  });

  it("finds a game's link in text around it, as apps share one, but not in a PGN's tags or comments", () => {
    expect(readInput('My game on lichess: https://lichess.org/q7ZvsdUF/black')).toEqual({
      kind: 'lichess',
      id: 'q7ZvsdUF',
      side: 'black',
    });
    expect(readInput('Check out my game\nchess.com/game/live/186299800014')).toEqual({
      kind: 'chesscom',
      id: '186299800014',
      type: 'live',
    });
    // Moves named in the text don't make it a PGN, and a sentence's marks
    // around the link don't hide it.
    expect(readInput('Nf3 was the move, see (https://lichess.org/q7ZvsdUF/black).')).toEqual({
      kind: 'lichess',
      id: 'q7ZvsdUF',
      side: 'black',
    });
    expect(readInput('[Site "https://lichess.org/q7ZvsdUF"]\n\n1. e4 e5 *')).toMatchObject({
      kind: 'pgn',
      game: { moves: ['e2e4', 'e7e5'] },
    });
    expect(readInput('1. e4 e5 {see https://lichess.org/q7ZvsdUF} 2. Nf3 *')).toMatchObject({
      kind: 'pgn',
      game: { moves: ['e2e4', 'e7e5', 'g1f3'] },
    });
  });

  it('names the link in text that only opens like a PGN, holding no moves', () => {
    expect(readInput('5. Lichess game: https://lichess.org/q7ZvsdUF')).toEqual({
      kind: 'lichess',
      id: 'q7ZvsdUF',
    });
    expect(readInput('5. no game here')).toBeUndefined();
  });
});
