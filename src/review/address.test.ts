import { describe, expect, it } from '@jest/globals';

import {
  addressMoves,
  addressOrigin,
  addressPlayed,
  addressPly,
  addressMode,
  opportunityHref,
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
  });

  it('opens a review at a move, as addressPly reads it back', () => {
    const { params } = reviewHref(moves, 'white', undefined, { ply: 2 });
    expect(addressPly(params.ply)).toBe(2);
    expect(reviewHref(moves, 'white', undefined, { ply: 0 }).params).not.toHaveProperty('ply');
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

describe('addressOrigin', () => {
  it("reads back the players and page reviewHref wrote, linking only a game site's page", () => {
    const players = { white: 'Lance5500', black: 'TryingHard87' };
    const ratings = { white: 1612, black: 1587 };
    const { params } = reviewHref(['d2d4'], 'black', undefined, {
      players,
      ratings,
      from: 'https://lichess.org/q7ZvsdUF',
      result: '1/2-1/2',
    });
    expect(addressOrigin(params)).toEqual({
      players,
      ratings,
      link: { url: 'https://lichess.org/q7ZvsdUF', site: 'lichess' },
      ended: '1/2-1/2',
    });
    expect(
      addressOrigin({ from: 'https://example.com/x', result: '*', white: 'A', whiteElo: '1500?' }),
    ).toEqual({
      players: { white: 'A', black: undefined },
      ratings: { white: undefined, black: undefined },
      link: undefined,
      ended: undefined,
    });
  });
});
