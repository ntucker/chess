import { describe, expect, it } from '@jest/globals';

import { reviewReducer, startReview } from './screen';

const GAME = 'black e2e4 e7e5 g1f3 b8c6 f1b5';
const initialReview = startReview(GAME);

describe('reviewReducer', () => {
  it('shows a ply, visits it, and forgets the row pointed at and the rest', () => {
    const pointed = reviewReducer(
      { ...initialReview, ply: 3, dwelt: 3 },
      { type: 'point', uci: 'e2e4' },
    );
    expect(reviewReducer(pointed, { type: 'goto', ply: 5 })).toEqual({
      ...initialReview,
      ply: 5,
      visited: new Set([5]),
    });
  });

  it('stays within the game, as the arrow keys step past either end', () => {
    const last = reviewReducer(initialReview, { type: 'goto', ply: 5 });
    expect(reviewReducer(last, { type: 'goto', ply: 6 })).toBe(last);
    expect(reviewReducer(initialReview, { type: 'goto', ply: -1 })).toBe(initialReview);
  });

  it('rests only on the ply still shown', () => {
    const shown = reviewReducer(initialReview, { type: 'goto', ply: 2 });
    expect(reviewReducer(shown, { type: 'dwell', ply: 1 })).toBe(shown);
    expect(reviewReducer(shown, { type: 'dwell', ply: 2 }).dwelt).toBe(2);
  });

  it('keeps the visited set itself when the board returns to a ply it showed', () => {
    const seen = [3, 5].reduce(
      (state, ply) => reviewReducer(state, { type: 'goto', ply }),
      initialReview,
    );
    const back = reviewReducer(seen, { type: 'goto', ply: 3 });
    expect(back.ply).toBe(3);
    expect(back.visited).toBe(seen.visited);
  });

  it('starts afresh for another game, and keeps the review of the same one', () => {
    const shown = reviewReducer(initialReview, { type: 'goto', ply: 1 });
    expect(reviewReducer(shown, { type: 'review', game: GAME })).toBe(shown);
    expect(reviewReducer(shown, { type: 'review', game: 'white d2d4' })).toEqual(
      startReview('white d2d4'),
    );
    // A shared link opens the other game at its move.
    const opened = reviewReducer(shown, { type: 'review', game: 'white d2d4', ply: 1 });
    // Visited, so Next moment goes past it.
    expect([opened.ply, [...opened.visited]]).toEqual([1, [1]]);
  });

  it("keeps each moment's tries and answers shown, and ends what the board shows on leaving it", () => {
    const atMoment = reviewReducer(initialReview, { type: 'goto', ply: 3 });
    // A try waits for Retry.
    expect(reviewReducer(atMoment, { type: 'try', uci: 'g1f3' })).toBe(atMoment);
    const pointed = reviewReducer(atMoment, { type: 'point', uci: 'g1f3' });
    const retrying = reviewReducer(pointed, { type: 'retry' });
    expect(retrying.board).toBe('retry');
    // The row pointed at no longer previews over the board put back.
    expect(retrying.pointed).toBeUndefined();
    expect(reviewReducer(retrying, { type: 'retry' })).toBe(retrying);
    const tried = [
      { type: 'try', uci: 'g1f3' },
      { type: 'retry' },
      { type: 'try', uci: 'b1c3' },
    ] as const;
    const twice = tried.reduce(reviewReducer, retrying);
    expect(twice.tries.get(3)).toEqual(['g1f3', 'b1c3']);
    expect(twice.board).toBe('try');
    const answered = reviewReducer(twice, { type: 'show answer' });
    expect(answered.shown).toEqual(new Set([3]));
    expect(answered.board).toBe('answer');

    const away = reviewReducer(answered, { type: 'goto', ply: 5 });
    expect(away.board).toBeUndefined();
    const back = reviewReducer(away, { type: 'goto', ply: 3 });
    expect(back.tries).toBe(answered.tries);
    expect(back.shown).toBe(answered.shown);
  });

  it("plays the game's own move on in the game, and any other in a side line", () => {
    const atStart = reviewReducer(initialReview, { type: 'goto', ply: 2 });
    // 2.Nf3 is the game's: the board steps on.
    expect(reviewReducer(atStart, { type: 'explore', uci: 'g1f3' })).toEqual(
      reviewReducer(atStart, { type: 'goto', ply: 3 }),
    );
    // 2.Bc4 isn't: a side line from the position after 1...e5.
    const side = [
      { type: 'explore', uci: 'f1c4' },
      { type: 'explore', uci: 'f8c5' },
    ] as const;
    const played = side.reduce(reviewReducer, atStart);
    expect([played.ply, played.board]).toEqual([2, { side: 2 }]);
    expect(played.lines.get(2)).toEqual(['f1c4', 'f8c5']);
  });

  it("follows the game's underpromotion when the board's queen lands on its square", () => {
    const promoted = startReview('white e2e4 d7d5 e4d5 c7c6 d5c6 g8f6 c6b7 b8d7 b7a8n');
    const before = reviewReducer(promoted, { type: 'goto', ply: 8 });
    expect(reviewReducer(before, { type: 'explore', uci: 'b7a8q' }).ply).toBe(9);
    // And a side line kept with an underpromotion goes on along it.
    const lines = new Map([[6, ['c6c7', 'b8d7', 'c7d8n']]]);
    const onLine = { ...promoted, ply: 6, lines, board: { side: 2 } };
    const along = reviewReducer(onLine, { type: 'explore', uci: 'c7d8q' });
    expect([along.board, along.lines]).toEqual([{ side: 3 }, lines]);
    // Its first move, too, before a moment still hidden.
    const atFrom = { ...promoted, ply: 6, lines: new Map([[6, ['c6c7n']]]) };
    const back = reviewReducer(atFrom, { type: 'explore', uci: 'c6c7q', hiddenNext: true });
    expect(back.board).toEqual({ side: 1 });
    // From a try, another line's move on the same squares is not taken.
    const tried = { ...promoted, ply: 7, board: 'try', lines } as const;
    const fromTry = reviewReducer(tried, { type: 'explore', uci: 'b8d7q', shown: 'a7a6' });
    expect(fromTry.lines.get(6)).toEqual(['a7a6', 'b8d7q']);
  });

  it('steps along the side line, and back to the game, whose moves the arrows follow again', () => {
    const played = [
      { type: 'goto', ply: 2 },
      { type: 'explore', uci: 'f1c4' },
      { type: 'explore', uci: 'f8c5' },
    ] as const;
    const onSide = played.reduce(reviewReducer, initialReview);
    // The guide list's rare rows start hidden at each of its moves too.
    const rare = reviewReducer(onSide, { type: 'rare', at: 'here' });
    const back = reviewReducer(rare, { type: 'side', at: 1 });
    expect(back.rareAt).toBeUndefined();
    expect(back.board).toEqual({ side: 1 });
    // Its own move again goes on along it.
    expect(reviewReducer(back, { type: 'explore', uci: 'f8c5' })).toEqual(onSide);
    // Another cuts it there.
    expect(reviewReducer(back, { type: 'explore', uci: 'g8f6' }).lines.get(2)).toEqual([
      'f1c4',
      'g8f6',
    ]);
    // Back past its first move: the game's position it left, the line still kept.
    const game = reviewReducer(back, { type: 'goto', ply: 2 });
    expect([game.ply, game.board, game.lines.get(2)]).toEqual([2, undefined, ['f1c4', 'f8c5']]);
    // Its moves are counted from 1.
    expect(reviewReducer(back, { type: 'side', at: 0 }).board).toEqual({ side: 1 });
    // From there the game's move steps on in the game.
    expect(reviewReducer(game, { type: 'explore', uci: 'g1f3' }).ply).toBe(3);
    // And the side line's first move goes back onto it.
    expect(reviewReducer(game, { type: 'explore', uci: 'f1c4' }).board).toEqual({ side: 1 });
  });

  it('keeps a side line from each position, so one from elsewhere replaces none', () => {
    const played = [
      { type: 'goto', ply: 2 },
      { type: 'explore', uci: 'f1c4' },
      { type: 'goto', ply: 3 },
      { type: 'explore', uci: 'g8f6' },
    ] as const;
    const both = played.reduce(reviewReducer, initialReview);
    expect([...both.lines]).toEqual([
      [2, ['f1c4']],
      [3, ['g8f6']],
    ]);
    // Back at 1...e5, its line is there to go onto.
    const atFirst = reviewReducer(both, { type: 'goto', ply: 2 });
    expect(reviewReducer(atFirst, { type: 'side', at: 1 }).board).toEqual({ side: 1 });
  });

  it("tries a move other than the game's before a moment still hidden", () => {
    const atStart = reviewReducer(initialReview, { type: 'goto', ply: 2 });
    const tried = reviewReducer(atStart, { type: 'explore', uci: 'f1c4', hiddenNext: true });
    expect([tried.ply, tried.board, tried.tries.get(3)]).toEqual([3, 'try', ['f1c4']]);
    // The game's own move still steps on.
    expect(reviewReducer(atStart, { type: 'explore', uci: 'g1f3', hiddenNext: true }).board).toBe(
      undefined,
    );
    const onSide = reviewReducer(atStart, { type: 'explore', uci: 'f1c4' });
    // The first move of a line kept from there goes back onto it.
    const back = reviewReducer(onSide, { type: 'goto', ply: 2 });
    expect(reviewReducer(back, { type: 'explore', uci: 'f1c4', hiddenNext: true }).board).toEqual(
      onSide.board,
    );
    // Retry there leaves the line for the game's moment at its ply.
    expect(reviewReducer(onSide, { type: 'retry' })).toMatchObject({ ply: 2, board: 'retry' });
  });

  it('starts a side line with the try or answer the board shows, and not on a retry', () => {
    const retrying = [{ type: 'goto', ply: 3 }, { type: 'retry' }] as const;
    const retry = retrying.reduce(reviewReducer, initialReview);
    expect(reviewReducer(retry, { type: 'explore', uci: 'f1c4' })).toBe(retry);
    const tried = reviewReducer(retry, { type: 'try', uci: 'f1c4' });
    const played = reviewReducer(tried, { type: 'explore', uci: 'f8c5', shown: 'f1c4' });
    expect([played.ply, played.board]).toEqual([2, { side: 2 }]);
    expect(played.lines.get(2)).toEqual(['f1c4', 'f8c5']);
  });

  it('plays a move in place of the one the board shows, from the position before it', () => {
    const atBishop = reviewReducer(initialReview, { type: 'goto', ply: 5 });
    const instead = reviewReducer(atBishop, { type: 'instead', uci: 'f1c4' });
    expect([instead.ply, instead.board, instead.lines.get(4)]).toEqual([4, { side: 1 }, ['f1c4']]);
    // On a side line, in place of its move shown; its first move's, from the game's position.
    const on = reviewReducer(instead, { type: 'explore', uci: 'f8c5' });
    const replaced = reviewReducer(on, { type: 'instead', uci: 'g8f6' });
    expect([replaced.board, replaced.lines.get(4)]).toEqual([{ side: 2 }, ['f1c4', 'g8f6']]);
    expect(reviewReducer(instead, { type: 'instead', uci: 'f1e2' }).lines.get(4)).toEqual(['f1e2']);
    // The game's own move goes back to the game.
    const back = reviewReducer(instead, { type: 'instead', uci: 'f1b5' });
    expect([back.ply, back.board]).toEqual([5, undefined]);
    expect(reviewReducer(initialReview, { type: 'instead', uci: 'd2d4' })).toBe(initialReview);
    expect(reviewReducer(atBishop, { type: 'instead', uci: 'f1b5' })).toBe(atBishop);
  });

  it('tries a move in place of a moment still hidden, or on its retry or try', () => {
    const atMoment = reviewReducer(initialReview, { type: 'goto', ply: 4 });
    const tried = reviewReducer(atMoment, { type: 'instead', uci: 'g8f6', hiddenNext: true });
    expect([tried.ply, tried.board, tried.tries.get(4)]).toEqual([4, 'try', ['g8f6']]);
    const again = reviewReducer(tried, { type: 'instead', uci: 'd7d6', hiddenNext: true });
    expect(again.tries.get(4)).toEqual(['g8f6', 'd7d6']);
    const retry = reviewReducer(atMoment, { type: 'retry' });
    expect(reviewReducer(retry, { type: 'instead', uci: 'd7d6' }).tries.get(4)).toEqual(['d7d6']);
  });
});
