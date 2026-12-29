import { describe, expect, it } from '@jest/globals';

import {
  failure,
  type GameAction,
  gameReducer,
  type GameState,
  initialGame,
  startGame,
} from './game';

const play = (...actions: GameAction[]) => actions.reduce(gameReducer, initialGame);
const e4: GameAction = { type: 'move', uci: 'e2e4' };
const MAIA = '1500';
/** Each opponent's name, by id. */
const NAMES: Record<string, string> = {
  [MAIA]: 'Maia',
  stockfish: 'Stockfish',
  'patricia-2k': 'Patricia',
};

/** The opponent's answer `uci` to the moves of `state`. */
const reply = (state: GameState, uci: string, opponent = MAIA): GameAction => ({
  type: 'reply',
  after: state.moves,
  opponent,
  name: NAMES[opponent],
  uci,
});
const fail = (state: GameState, error = new Error('down'), opponent = MAIA): GameAction => ({
  type: 'failed',
  after: state.moves,
  opponent,
  error,
});

describe('when the opponent answers', () => {
  it('plays its move after the moves it was asked about', () => {
    const asked = play(e4);
    expect(gameReducer(asked, reply(asked, 'e7e5'))).toEqual({
      moves: ['e2e4', 'e7e5'],
      playedBy: [undefined, { name: 'Maia' }],
      ply: 2,
    });
  });

  // Italian Game: the player castles by dragging the king onto its rook, and
  // the opponent answers the way its engine writes castling: Maia (lc0) as the
  // king taking its rook, Stockfish as the king's two-square move.
  it.each([
    ['Maia', 'e8h8'],
    ['Stockfish', 'e8g8'],
  ])('records castling the same way whoever castles, against %s', (_, castles) => {
    const line = ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1c4', 'f8c5', 'd2d3', 'g8f6'];
    let state = line.reduce(
      (game, uci, i) => gameReducer(game, i % 2 === 0 ? { type: 'move', uci } : reply(game, uci)),
      initialGame,
    );
    state = gameReducer(state, { type: 'move', uci: 'e1h1' });
    state = gameReducer(state, reply(state, castles));
    expect(state.moves.slice(-2)).toEqual(['e1g1', 'e8g8']);
  });

  it('fails on an illegal answer instead of playing it, naming who answered', () => {
    const asked = play(e4);
    const state = gameReducer(asked, reply(asked, 'e7e4', 'stockfish'));
    expect(state.moves).toEqual(['e2e4']);
    expect(state.failed).toMatchObject({
      opponent: 'stockfish',
      error: { message: expect.stringContaining('e7e4') },
    });
  });

  it('leaves the board where the player is looking', () => {
    const asked = play(e4, { type: 'goto', ply: 0 });
    expect(gameReducer(asked, reply(asked, 'e7e5'))).toMatchObject({
      moves: ['e2e4', 'e7e5'],
      ply: 0,
    });
  });
});

describe('who played each move', () => {
  // Patricia answers 1.e4, then the player picks Maia, who answers 2.Nf3.
  const switched = () => {
    const asked = play(e4);
    const answered = gameReducer(asked, reply(asked, 'e7e5', 'patricia-2k'));
    const next = gameReducer(answered, { type: 'move', uci: 'g1f3' });
    return gameReducer(next, reply(next, 'b8c6'));
  };

  it('keeps the opponent that played a move, after another takes over', () => {
    expect(switched().playedBy).toEqual([
      undefined,
      { name: 'Patricia' },
      undefined,
      { name: 'Maia' },
    ]);
  });

  it('drops the record of the moves a move played earlier replaces', () => {
    const state = gameReducer(gameReducer(switched(), { type: 'goto', ply: 2 }), {
      type: 'move',
      uci: 'b1c3',
    });
    expect(state.playedBy).toEqual([undefined, { name: 'Patricia' }, undefined]);
  });

  it('credits nobody with the moves a game starts having played', () => {
    expect(play({ type: 'newGame', moves: ['e2e4', 'e7e5'] }).playedBy).toEqual([
      undefined,
      undefined,
    ]);
  });
});

describe('answers that come too late', () => {
  // The reducer's one staleness check: an answer counts only while the moves
  // it answers are still the game's, the very same array.

  it('drops the answer to a move the player took back and replaced', () => {
    const asked = play(e4);
    const replaced = play(e4, { type: 'goto', ply: 0 }, { type: 'move', uci: 'd2d4' });
    expect(gameReducer(replaced, reply(asked, 'e7e5'))).toBe(replaced);
    expect(gameReducer(replaced, fail(asked))).toBe(replaced);
  });

  it("drops an earlier game's answer, even from the same position", () => {
    const first = play({ type: 'newGame' });
    const second = gameReducer(first, { type: 'newGame' });
    expect(second.moves).toEqual(first.moves);
    expect(gameReducer(second, reply(first, 'e2e4'))).toBe(second);
    expect(gameReducer(second, fail(first))).toBe(second);
  });

  it('keeps the answer to moves the player only stepped through', () => {
    const asked = play(e4);
    const stepped = gameReducer(asked, { type: 'goto', ply: 0 });
    expect(gameReducer(stepped, reply(asked, 'e7e5')).moves).toEqual(['e2e4', 'e7e5']);
  });
});

describe('failures', () => {
  it('belong to the opponent that failed, so a different one is asked', () => {
    const error = new Error('down');
    const asked = play(e4);
    const failed = gameReducer(asked, fail(asked, error, 'stockfish'));
    expect(failure(failed, 'stockfish')).toBe(error);
    expect(failure(failed, MAIA)).toBe(undefined);
    expect(failure(failed, undefined)).toBe(undefined);
    // No failure at all, even for no opponent.
    expect(failure(asked, undefined)).toBe(undefined);
  });

  it('clear on retry, keeping the moves and the board', () => {
    const asked = play(e4, { type: 'goto', ply: 0 });
    const failed = gameReducer(asked, fail(asked));
    expect(gameReducer(failed, { type: 'retry' })).toEqual({
      moves: ['e2e4'],
      playedBy: [undefined],
      ply: 0,
    });
  });

  it('clear when the moves change', () => {
    const asked = play(e4);
    const failed = gameReducer(asked, fail(asked));
    expect(gameReducer(failed, { type: 'goto', ply: 0 }).failed).toBeDefined();
    expect(gameReducer(gameReducer(failed, { type: 'goto', ply: 0 }), e4).failed).toBe(undefined);
    expect(gameReducer(failed, { type: 'newGame' }).failed).toBe(undefined);
  });

  it("don't block the answer of the opponent asked next", () => {
    // A late failure from the replaced opponent, then the new one's answer.
    const asked = play(e4);
    const failed = gameReducer(asked, fail(asked, new Error('down'), 'stockfish'));
    expect(gameReducer(failed, reply(asked, 'e7e5')).moves).toEqual(['e2e4', 'e7e5']);
  });
});

describe('gameReducer', () => {
  it('returns the same state for an illegal move or a retry with nothing failed', () => {
    const started = play(e4);
    expect(gameReducer(started, { type: 'move', uci: 'e7e4' })).toBe(started);
    expect(gameReducer(started, { type: 'retry' })).toBe(started);
  });

  it('accepts a legal move for either side', () => {
    expect(play(e4, { type: 'move', uci: 'e7e5' }).moves).toEqual(['e2e4', 'e7e5']);
  });

  it('drops the moves after the shown one when a move is played there', () => {
    const state = play(
      e4,
      { type: 'move', uci: 'e7e5' },
      { type: 'goto', ply: 1 },
      {
        type: 'move',
        uci: 'c7c5',
      },
    );
    expect(state).toEqual({ moves: ['e2e4', 'c7c5'], playedBy: [undefined, undefined], ply: 2 });
  });

  it('keeps goto within the moves played', () => {
    const state = play(e4);
    expect(gameReducer(state, { type: 'goto', ply: -3 }).ply).toBe(0);
    expect(gameReducer(state, { type: 'goto', ply: 9 }).ply).toBe(1);
  });
});

describe('a new game', () => {
  it('starts from the starting position, or having played the moves it names', () => {
    const played = play(e4, { type: 'move', uci: 'c7c6' });
    expect(gameReducer(played, { type: 'newGame' })).toEqual({ moves: [], playedBy: [], ply: 0 });
    expect(gameReducer(played, { type: 'newGame', moves: ['d2d4'] })).toEqual({
      moves: ['d2d4'],
      playedBy: [undefined],
      ply: 1,
    });
  });

  it('shows the move it names, within its moves', () => {
    const moves = ['e2e4', 'e7e5'];
    expect(startGame(moves, 1)).toMatchObject({ moves, ply: 1 });
    expect(startGame(moves, 9)).toMatchObject({ moves, ply: 2 });
    expect(play({ type: 'newGame', moves })).toMatchObject({ moves, ply: 2 });
  });

  it('is as it was left when resumed, but for a failure, so the opponent is asked again', () => {
    const asked = play(e4);
    const game = gameReducer(asked, reply(asked, 'e7e5'));
    expect(gameReducer(initialGame, { type: 'resume', game })).toEqual(game);
    const failed = gameReducer(asked, fail(asked));
    expect(gameReducer(initialGame, { type: 'resume', game: failed })).toEqual(asked);
  });
});
