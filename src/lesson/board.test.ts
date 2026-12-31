import { describe, expect, it } from '@jest/globals';

import type { MoveQuality } from '@/analysis/quality';
import type { Square } from '@/board/drawing';
import { lastPosition } from '@/game/replay';

import { boardPress, boardSelect, lessonBoard } from './board';
import { guidance, type LessonSwitches } from './guidance';
import { ADVANCE, keyAfter, SAMPLE, sampleView, uciLine } from './lesson.fixture';
import { type Pointer, preview } from './view';

/** An opportunity row's set-up a move ahead of `ADVANCE`: 4.Bd3? Bxd3, as if it mated. */
const SETUP: Pointer = {
  at: 'opportunity',
  preview: {
    kind: 'setup',
    at: keyAfter(...ADVANCE, 'Bf5'),
    mistake: 'f1d3',
    reply: 'f5d3',
    mates: true,
  },
};

const SWITCHES: LessonSwitches = { auto: true, showMoves: true, showTraps: false };

/**
 * The lesson's board after `sans`, with the learner pointing at `pointer`,
 * and the move just played labelled `quality`.
 */
function board(sans: string[], pointer?: Pointer, quality?: MoveQuality) {
  const view = sampleView(sans);
  const moves = uciLine(...sans);
  const shown = guidance({
    picking: false,
    view,
    mode: 'explore',
    switches: SWITCHES,
    preview: pointer && preview(view, pointer),
    lifted: pointer?.at === 'drag' ? pointer.from : undefined,
    quality,
  });
  const input = {
    side: SAMPLE.side,
    key: view.key,
    guidance: shown,
    current: lastPosition(moves),
    canMove: true,
  };
  return { shown, input, board: lessonBoard(input) };
}

describe('lessonBoard', () => {
  it('shows the game, movable, with the candidates drawn', () => {
    const { board: shown } = board(ADVANCE);
    expect(shown).toMatchObject({
      fen: lastPosition(uciLine(...ADVANCE)).fen,
      orientation: 'black',
      movableColor: 'black',
      lastMove: ['e4', 'e5'],
    });
    expect(shown.drawings?.filter(({ kind }) => kind === 'arrow')).toHaveLength(2);
  });

  it("draws a row's move played over the game, which stays as it is and movable", () => {
    const row = board(ADVANCE, { at: 'row', uci: 'c8f5' }).board;
    expect(row.preview).toBe(sampleView([...ADVANCE, 'Bf5']).key);
    const game = board(ADVANCE).board;
    expect(row).toMatchObject({ fen: game.fen, movableColor: 'black', dests: game.dests });
    expect(row.drawings).toContainEqual({ kind: 'glow', square: 'f5', tone: 'main' });
  });

  it("leaves a dragged piece's move unplayed, and draws its candidates", () => {
    const pointed = board(ADVANCE, { at: 'drag', from: 'c8', to: 'f5' }).board;
    expect(pointed.fen).toBe(board(ADVANCE).board.fen);
    expect(pointed.preview).toBeUndefined();
    expect(pointed.movableColor).toBe('black');
    expect(pointed.drawings).toContainEqual({ kind: 'arrow', from: 'c8', to: 'f5', tone: 'main' });
    expect(pointed.drawings).not.toContainEqual(expect.objectContaining({ to: 'c5' }));
  });

  it('shows a playback board in place of the game, with nothing drawn and nothing to move', () => {
    const { input } = board(ADVANCE, { at: 'row', uci: 'c8f5' });
    const frame = { fen: '8/8/8/8/8/8/8/k6K w - - 0 1', turn: 'white' as const, check: false };
    expect(lessonBoard({ ...input, frame })).toMatchObject({
      fen: frame.fen,
      movableColor: undefined,
      dests: {},
      preview: undefined,
      drawings: [],
    });
  });

  it("marks the pieces of the trap playing back that stand on a playback's board", () => {
    const { input } = board(ADVANCE);
    // 1.f3 e5 2.g4? Qh4#: the king and the pieces that box it in.
    const fallen = ['f3', 'e5', 'g4'];
    const markedTrap = { board: keyAfter(...fallen), answer: 'd8h4' };
    const frame = { ...lastPosition(uciLine(...fallen)), key: keyAfter(...fallen) };
    const playing = { ...input, guidance: { ...input.guidance, markedTrap }, frame };
    expect(lessonBoard(playing).drawings).toEqual([
      { kind: 'crosshair', square: 'e1', tone: 'target' },
      ...['d1', 'f1', 'd2', 'e2', 'h2'].map((square) => ({
        kind: 'brackets',
        square,
        tone: 'danger',
      })),
    ]);
    // Before the mistake its pieces stand there too; the g-pawn is none of them.
    const before = { ...lastPosition(uciLine('f3', 'e5')), key: keyAfter('f3', 'e5') };
    expect(lessonBoard({ ...playing, frame: before }).drawings).toEqual(
      lessonBoard(playing).drawings,
    );
    // A plan's boards have no position to mark, nor has a playback where traps aren't marked.
    expect(lessonBoard({ ...playing, frame: { ...frame, key: undefined } }).drawings).toEqual([]);
    expect(lessonBoard({ ...input, frame }).drawings).toEqual([]);
  });

  it("draws a set-up's position over the game, with its mistake and reply, and nothing else", () => {
    const shown = board(ADVANCE, SETUP, 'best').board;
    const game = board(ADVANCE).board;
    expect(shown.preview).toBe(keyAfter(...ADVANCE, 'Bf5'));
    expect(shown).toMatchObject({ fen: game.fen, movableColor: 'black', dests: game.dests });
    // The game's last move, 3.e5, would mark squares the set-up has moved on from.
    expect(game.lastMove).toEqual(['e4', 'e5']);
    expect(shown).toMatchObject({ lastMove: undefined, check: false });
    expect(shown.drawings).toEqual([
      { kind: 'arrow', from: 'f1', to: 'd3', tone: 'danger', step: 1 },
      { kind: 'arrow', from: 'f5', to: 'd3', tone: 'main', step: 2 },
      { kind: 'ring', square: 'e1', tone: 'target' },
    ]);
  });

  it('cuts to a trap family board and a set-up rather than sliding, and slides to another guide row', () => {
    const row = {
      kind: 'guideRow',
      at: keyAfter(...ADVANCE, 'Bf5'),
      reply: 'f1d3',
      mistake: true,
      answer: 'f5d3',
    } as const;
    const step = { row: 'f1d3', index: 1 };
    expect(board(ADVANCE, { at: 'opportunity', preview: { ...row, step } }).board).toMatchObject({
      preview: row.at,
      previewCut: true,
    });
    expect(board(ADVANCE, { at: 'opportunity', preview: row }).board.previewCut).toBe(false);
    // A walk has already moved the set-up's pieces, and one no walk leads to must not seem to come from here.
    expect(board(ADVANCE, SETUP).board.previewCut).toBe(true);
  });

  it('plays the last move of a board on the way to a set-up, with its arrow, and cuts to one with no move to play', () => {
    const on = (move?: string) => {
      const { input } = board(ADVANCE);
      const at = keyAfter(...ADVANCE, 'Bf5', 'Nf3');
      const preview = {
        kind: 'route',
        at,
        route: uciLine(...ADVANCE, 'Bf5', 'Nf3').slice(-2),
        move,
      } as const;
      return lessonBoard({ ...input, guidance: { ...input.guidance, preview } });
    };
    expect(on('g1f3')).toMatchObject({
      preview: keyAfter(...ADVANCE, 'Bf5', 'Nf3'),
      previewCut: false,
      previewMove: ['g1', 'f3'],
    });
    expect(on('g1f3').drawings).toContainEqual({
      kind: 'arrow',
      from: 'g1',
      to: 'f3',
      tone: 'other',
    });
    expect(on()).toMatchObject({ previewCut: true, previewMove: undefined });
  });

  it("badges the last move's label, but not on a preview", () => {
    expect(board(ADVANCE, undefined, 'best').board.drawings).toContainEqual({
      kind: 'badge',
      square: 'e5',
      quality: 'best',
    });
    const previewing = board(ADVANCE, { at: 'row', uci: 'c8f5' }, 'best').board;
    expect(previewing.drawings?.some(({ kind }) => kind === 'badge')).toBe(false);
  });
});

describe('boardPress', () => {
  const press = (pointer: Pointer, square: Square, selected?: Square, canMove = true) => {
    const { shown, input } = board(ADVANCE, pointer);
    return boardPress(shown, input.current, canMove, square, selected);
  };
  const BF5 = { at: 'row', uci: 'c8f5' } as const;

  it("plays a sliding preview's move when its square is pressed", () => {
    expect(press(BF5, 'f5')).toMatchObject({ san: 'Bf5' });
  });

  it("ends the preview when the board plays the press as the picked piece's move", () => {
    // The board plays Bf5 itself with the bishop picked, and Nf6 with the knight.
    expect(press(BF5, 'f5', 'c8')).toBe('end');
    expect(press(BF5, 'f6', 'g8')).toBe('end');
    // A picked piece that can't move there leaves the press to the preview.
    expect(press(BF5, 'f5', 'e7')).toMatchObject({ san: 'Bf5' });
  });

  it('ends the preview on a press anywhere else, or while the learner may not move', () => {
    expect(press(BF5, 'c8')).toBe('end');
    expect(press(BF5, 'f5', undefined, false)).toBe('end');
  });

  it("marks the game's check and last move on a set-up at the game's position only", () => {
    // 6...Qa5+: White is in check.
    const checked = [...ADVANCE, 'Bf5', 'Nf3', 'Qa5+'];
    expect(board(checked).board.check).toBe(true);
    expect(board(checked, SETUP).board).toMatchObject({ check: false, lastMove: undefined });
    const here: Pointer = {
      at: 'opportunity',
      preview: { ...SETUP.preview, at: keyAfter(...checked) },
    };
    expect(board(checked, here).board).toMatchObject({ check: true, lastMove: ['d8', 'a5'] });
    // A guide row's preview, on the position before its moves, the same.
    const row: Pointer = {
      at: 'opportunity',
      preview: { kind: 'guideRow', at: keyAfter(...ADVANCE), reply: 'c8f5', mistake: false },
    };
    expect(board(checked, row).board).toMatchObject({ check: false, lastMove: undefined });
  });

  it("ends a set-up's preview on any press", () => {
    expect(press(SETUP, 'f5')).toBe('end');
    expect(press(SETUP, 'd3')).toBe('end');
  });

  it('leaves presses to the board when no preview slides', () => {
    expect(press({ at: 'drag', from: 'c8', to: 'f5' }, 'f5')).toBeUndefined();
  });
});

describe('boardSelect', () => {
  const select = (square: Square, selected?: Square, canMove = true) =>
    boardSelect(board(ADVANCE).input.current, canMove, square, selected);

  it("selects the side to move's piece, as the board does", () => {
    expect(select('c8')).toBe('c8');
    expect(select('g8', 'c8')).toBe('g8');
  });

  it('lets the piece go on a press that plays it, on it again, or anywhere else', () => {
    // The board plays Bf5 itself.
    expect(select('f5', 'c8')).toBeUndefined();
    expect(select('c8', 'c8')).toBeUndefined();
    // An empty square, and a piece of the side not to move.
    expect(select('a5', 'c8')).toBeUndefined();
    expect(select('e5')).toBeUndefined();
  });

  it('selects nothing while the learner may not move', () => {
    expect(select('c8', undefined, false)).toBeUndefined();
  });
});
