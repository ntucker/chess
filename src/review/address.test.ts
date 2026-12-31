import { describe, expect, it } from '@jest/globals';

import {
  addressMoves,
  addressPlayed,
  addressPly,
  addressMode,
  opportunityHref,
  exploreHref,
  opportunityName,
  playOnHref,
  positionHref,
  readOpportunity,
  readOrigin,
  reviewHref,
} from './address';

describe('reviewHref', () => {
  it('names the moves, the side and the lesson, which addressMoves reads back', () => {
    const href = reviewHref(['e2e4', 'c7c6'], 'black', 'caro-kann');
    expect(href).toEqual({
      pathname: '/review',
      params: { moves: 'e2e4 c7c6', side: 'black', lesson: 'caro-kann' },
    });
    expect(addressMoves(href.params.moves)).toEqual(['e2e4', 'c7c6']);
  });

  it('leaves the lesson out of a free game, and reads no moves from none', () => {
    const href = reviewHref([], 'white');
    expect(href.params).toEqual({ moves: '', side: 'white' });
    expect(addressMoves(href.params.moves)).toEqual([]);
    expect(addressMoves()).toEqual([]);
  });

  it("names the lesson's mode the game was played in, which addressMode reads back", () => {
    const { params } = reviewHref(['e2e4'], 'white', 'london', { mode: 'practice' });
    expect(params).toMatchObject({ mode: 'practice' });
    expect(addressMode(params)).toBe('practice');
    expect(addressMode(reviewHref(['e2e4'], 'white').params)).toBeUndefined();
    expect(addressMode({ mode: 'blitz' })).toBeUndefined();
  });
});

describe('addressMoves', () => {
  it('stops at the first move that is not legal', () => {
    expect(addressMoves('e2e4 e2e5 e7e5')).toEqual(['e2e4']);
  });

  // Each line ends with the castled rooks moving, legal only if castling moved them too.
  it.each([
    ['kingside', 'e2e4 e7e5 g1f3 g8f6 f1c4 f8c5', 'e1h1 e8h8', 'e1g1 e8g8', 'f1e1 f8e8'],
    ['queenside', 'd2d4 d7d5 b1c3 b8c6 c1f4 c8f5 d1d2 d8d7', 'e1a1 e8a8', 'e1c1 e8c8', 'd1e1 d8e8'],
  ])("writes %s castling as the king's two-square move, however the link does", (...line) => {
    const [, before, ontoRook, twoSquares, after] = line;
    const recorded = `${before} ${twoSquares} ${after}`;
    const linked = `${before} ${ontoRook} ${after}`;
    expect(addressMoves(linked)).toEqual(recorded.split(' '));
    expect(addressMoves(recorded)).toEqual(recorded.split(' '));
    expect(addressPlayed({ moves: linked, held: '1' })?.moves).toEqual(recorded.split(' '));
  });
});

describe('playOnHref', () => {
  it("opens a lesson's page at the moves, which plays from the lesson's side", () => {
    expect(playOnHref(['e2e4', 'c7c6'], 'black', 'caro-kann')).toEqual({
      pathname: '/lesson/caro-kann',
      params: { moves: 'e2e4 c7c6' },
    });
  });

  it("opens the free-game page at the moves, from the learner's side", () => {
    expect(playOnHref(['e2e4', 'c7c6'], 'black')).toEqual({
      pathname: '/play',
      params: { moves: 'e2e4 c7c6', side: 'black' },
    });
  });
});

describe('positionHref', () => {
  const moves = ['e2e4', 'c7c6', 'd2d4'];

  it("names a lesson's whole game and the move shown, and no side, which the lesson has", () => {
    expect(positionHref(moves, 2, 'black', 'caro-kann')).toEqual({
      pathname: '/lesson/caro-kann',
      params: { moves: 'e2e4 c7c6 d2d4', ply: '2' },
    });
  });

  it('names the side at the start, and no move when the last is shown', () => {
    expect(positionHref(moves, 3, 'black')).toEqual({
      pathname: '/',
      params: { moves: 'e2e4 c7c6 d2d4', side: 'black' },
    });
  });

  it('names a game played elsewhere, as readOrigin reads it back', () => {
    const origin = {
      players: { white: 'Lance5500', black: 'TryingHard87' },
      ratings: { white: 1612, black: undefined },
      from: 'https://lichess.org/q7ZvsdUF',
      result: '0-1',
    } as const;
    const { params } = positionHref(moves, 3, 'white', undefined, origin);
    expect(params).toMatchObject({ white: 'Lance5500', black: 'TryingHard87', result: '0-1' });
    expect(readOrigin(params)).toEqual(origin);
    expect(readOrigin(positionHref(moves, 3, 'white').params)).toBeUndefined();
    expect(readOrigin({ from: 'https://example.com/x', result: '*' })).toBeUndefined();
    // Of what it can't trust, it keeps nothing.
    expect(
      readOrigin({ from: 'https://example.com/x', result: '*', white: 'A', whiteElo: '1500?' }),
    ).toEqual({ players: { white: 'A' }, ratings: {} });
  });

  it('opens a review at a move, as addressPly reads it back', () => {
    const { params } = reviewHref(moves, 'white', undefined, { ply: 2 });
    expect(addressPly(params.ply)).toBe(2);
    expect(reviewHref(moves, 'white', undefined, { ply: 0 }).params).not.toHaveProperty('ply');
  });
});

describe('exploreHref', () => {
  const game = ['e2e4', 'c7c5', 'f1c4', 'e7e6'];
  const origin = { players: { white: 'anna', black: 'ben' }, result: '1-0' } as const;
  const explore = (shown: readonly string[]) =>
    exploreHref(game, shown, 'white', 'bc4-system', origin).params;

  it("keeps the whole imported game at the position of one of its moves, so its players' names stay", () => {
    expect(explore(game.slice(0, 2))).toEqual({
      ...positionHref(game, 2, 'white', 'bc4-system', origin).params,
    });
    expect(explore([])).toMatchObject({ moves: game.join(' '), ply: '0', white: 'anna' });
  });

  it("opens a line of the learner's own alone, as nobody else's game", () => {
    expect(explore(['e2e4', 'c7c5', 'g1f3'])).toEqual({ moves: 'e2e4 c7c5 g1f3', held: '1' });
  });

  it('is held at any move, imported or not, so no opponent replies to its last', () => {
    const line = ['e2e4', 'c7c5', 'g1f3'];
    expect(addressPlayed(explore(line))).toEqual({ moves: line });
    for (const ply of [0, 1, 3]) {
      const held = addressPlayed(exploreHref(line, line.slice(0, ply), 'white').params);
      expect(held).toEqual({ moves: line });
      // An opportunity opened from there keeps it so.
      const { params } = opportunityHref('cue', line, ply, 'white', 'bc4-system', held);
      expect(addressPlayed(params)).toEqual(held);
    }
    // Ratings alone don't tell of a game played elsewhere.
    const rated = exploreHref(line, line, 'white', undefined, { ratings: { white: 1612 } });
    expect(addressPlayed(rated.params)).toEqual({ moves: line });
    // Play on's address is replied to.
    expect(addressPlayed(playOnHref(line, 'white', 'bc4-system').params)).toBeUndefined();
  });
});

describe('opportunityName', () => {
  it('reads back what it names', () => {
    const key = 'rnbqkbnr/ppp1pppp/8/3p4/3P4/8/PPP1PPPP/RNBQKBNR w KQkq -';
    const names = [
      { key },
      { key, from: 'saved', lesson: 'slav' },
      { key, from: 'found', lesson: 'openings' },
    ] as const;
    expect(names.map((name) => readOpportunity(opportunityName(name)))).toEqual(names);
    expect(opportunityName(names[1])).toBe(`saved:slav:${key}`);
  });
});

describe('opportunityHref', () => {
  const moves = ['e2e4', 'c7c6', 'd2d4'];

  it('names the move shown only before the last, as positionHref does', () => {
    expect(opportunityHref('cue', moves, 2, 'black', 'caro-kann')).toEqual({
      pathname: '/lesson/caro-kann',
      params: { moves: 'e2e4 c7c6 d2d4', opportunity: 'cue', ply: '2' },
    });
    expect(opportunityHref('cue', moves, 3, 'black', 'caro-kann').params).not.toHaveProperty('ply');
  });

  it('opens at the start, from its side, before a lesson is picked', () => {
    expect(opportunityHref('cue', ['a2a3'], 1, 'black')).toEqual({
      pathname: '/',
      params: { moves: 'a2a3', side: 'black', opportunity: 'cue' },
    });
  });
});

describe('addressPlayed', () => {
  it('names an imported game only when its address names one and a legal move', () => {
    const origin = { white: 'A', black: 'B', from: 'https://lichess.org/q7ZvsdUF', result: '0-1' };
    expect(addressPlayed({ ...origin, moves: 'e2e4' })).toEqual({
      players: { white: 'A', black: 'B' },
      ratings: { white: undefined, black: undefined },
      from: 'https://lichess.org/q7ZvsdUF',
      result: '0-1',
      moves: ['e2e4'],
    });
    expect(addressPlayed({ result: '1-0', moves: 'e2e4' })?.result).toBe('1-0');
    expect(addressPlayed({ ...origin, moves: 'e2e5' })).toBeUndefined();
    expect(addressPlayed({ moves: 'e2e4' })).toBeUndefined();
  });
});

describe('addressPly', () => {
  it('reads a whole number, and nothing from none or anything else', () => {
    expect(addressPly('0')).toBe(0);
    expect([addressPly(), addressPly(''), addressPly('1.5'), addressPly('e4')]).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
    ]);
  });
});
