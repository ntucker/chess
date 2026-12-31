'use dom';

// Chessground draws the board with the DOM, so on Android this file runs in
// a web view (an Expo DOM component); on the web it renders inline.
// Props cross that boundary as JSON, and function props become async messages.
import '@lichess-org/chessground/assets/chessground.base.css';
// Last: its rules match chessground's own selectors and win by coming after them.
import './Board.css';

import { Chessground } from '@lichess-org/chessground';
import type { Api } from '@lichess-org/chessground/api';
import type { Config } from '@lichess-org/chessground/config';
import { read } from '@lichess-org/chessground/fen';
import type { Key, PieceNode } from '@lichess-org/chessground/types';
import { COLORS, ROLES } from 'chessops/types';
import { useEffect, useEffectEvent, useId, useLayoutEffect, useMemo, useRef } from 'react';

import { type Drawing, type Square, squareOffset, TONES } from '@/board/drawing';
import type { Ending, Mood } from '@/game/ending';
import {
  ACT_TIMES,
  type EndingAct,
  endingAct,
  KING_PARTS,
  type KingPart,
  MOVE_MS,
} from '@/board/endingAct';
import { boardBrushes, type BoardMarks, boardMarks } from '@/board/marks';
import { mendDrawing, watchFirstPaint } from '@/board/onScreen';
import { pieceSvg } from '@/board/pieceArt';
import {
  type BoardPointer,
  type Drag,
  watchBoardPointer,
  watchDrag,
  watchPick,
} from '@/board/pointer';
import {
  NO_PREVIEW,
  type Pieces,
  type PreviewLayer,
  type PreviewPiece,
  playsPreview,
  previewLayer,
  samePlacement,
} from '@/board/preview';
import type { BoardProps } from '@/board/props';
import type { Color } from '@/game/replay';
import { toneColors } from '@/theme/drawingTones';

export default function Board({
  fen,
  orientation,
  turnColor,
  movableColor,
  dests,
  lastMove,
  check,
  preview,
  previewCut = false,
  previewMove,
  drawings = [],
  ending,
  onMove,
  onDrag,
  onPress,
  onEndingPointer,
  onDrawn,
}: BoardProps) {
  const element = useRef<HTMLDivElement>(null);
  const api = useRef<Api>(null);
  const boardId = useId();
  // Chessground and the pointer listeners keep the callbacks they were given.
  const handleMove = useEffectEvent((from: string, to: string) => onMove(from, to));
  const squareAt = (x: number, y: number) =>
    api.current?.getKeyAtDomPos([x, y]) as Square | undefined;
  const handleDrag = useEffectEvent((drag: Drag<Square> | null) => onDrag?.(drag));
  const handlePress = useEffectEvent((square: Square, selected?: Square) =>
    onPress?.(square, selected),
  );

  // Props arrive as fresh objects on every render (and as JSON on Android),
  // so the board is updated by what they say, not by their identity.
  const destsKey = JSON.stringify(dests);
  const [lastFrom, lastTo] = lastMove ?? [];
  const position = useMemo(
    (): Config => ({
      fen,
      orientation,
      turnColor,
      check,
      lastMove: lastFrom && lastTo ? [lastFrom as Key, lastTo as Key] : undefined,
      movable: {
        free: false,
        color: movableColor,
        dests: new Map(Object.entries(JSON.parse(destsKey))) as Map<Key, Key[]>,
      },
    }),
    [fen, orientation, turnColor, check, lastFrom, lastTo, movableColor, destsKey],
  );
  const drawingsKey = JSON.stringify(drawings);
  const marks = useMemo(
    () => boardMarks(JSON.parse(drawingsKey) as Drawing[], orientation),
    [drawingsKey, orientation],
  );
  const layer = useMemo(
    () => (preview ? previewLayer(read(fen) as Pieces, read(preview) as Pieces) : NO_PREVIEW),
    [fen, preview],
  );
  const endingKey = ending && JSON.stringify(ending);
  const act = useMemo(
    () => (endingKey ? endingAct(JSON.parse(endingKey) as Ending, orientation) : undefined),
    [endingKey, orientation],
  );
  // Read as each event comes: the press that plays the mating move starts
  // before the ending arrives, so its lift is no tap.
  const showsEnding = useEffectEvent(() => act !== undefined);
  const handleEndingPointer = useEffectEvent((pointer: BoardPointer) => onEndingPointer?.(pointer));
  const handleDrawn = useEffectEvent(() => onDrawn?.());

  // Chessground reuses piece elements as pieces move, so the lit, faded and
  // previewed pieces, and an ending's kings, are marked again whenever the
  // pieces, the drawings, the preview or the ending change: after new props,
  // and after a move made on the board. Chessground draws on a frame it asked
  // for first, so this frame comes after the draw.
  const frame = useRef(0);
  const markAfterDraw = useEffectEvent(() => {
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => {
      if (!api.current) return;
      api.current.state.dom.elements.wrap.classList.toggle('preview-cut', previewCut);
      const previewElement = drawPreview(api.current, layer, orientation, {
        cut: previewCut,
        move: previewMove,
      });
      markPieces(api.current, marks, layer, previewElement);
      stageEnding(api.current, act);
    });
  });

  // A press that plays the previewed move with the picked piece: chessground
  // plays it itself, and would slide the piece to where the preview already
  // draws it, so its slide is turned off. The position effect below turns the
  // animation back on as the game reaches the preview.
  const skipPreviewSlide = useEffectEvent((picked: Square | undefined, x: number, y: number) => {
    const square = squareAt(x, y);
    const board = api.current;
    if (!picked || !square || !board) return;
    if (boardPlays(board, picked, square) && playsPreview(layer, picked, square))
      board.set({ animation: { enabled: false } });
  });

  // Before the first paint, so the board never shows empty: a page's still
  // board (`BoardColumnPlaceholder`) gives way straight to this one.
  useLayoutEffect(() => {
    const target = element.current;
    if (!target) return;
    const pick = watchPick<Square>(
      target,
      () => api.current?.state.selected as Square | undefined,
      skipPreviewSlide,
    );
    const board = Chessground(target, {
      ...position,
      premovable: { enabled: false },
      // The ending's beats (ACT_TIMES) are timed from this slide.
      animation: { duration: MOVE_MS },
      events: {
        select: (square) => handlePress(square as Square, pick.beforePress()),
        change: () => markAfterDraw(),
      },
      movable: { ...position.movable, events: { after: (from, to) => handleMove(from, to) } },
    });
    mendDrawing(board);
    // Set once chessground is made, as its own brushes are keyed too.
    board.set({ drawable: { brushes: boardBrushes(board.state.drawable.brushes, boardId) } });
    api.current = board;
    const stopFirstPaint = watchFirstPaint(target, handleDrawn);
    const stopDrag = watchDrag<Square>(
      target.ownerDocument,
      () => {
        const drag = board.state.draggable.current;
        return drag?.started ? (drag.orig as Square) : undefined;
      },
      squareAt,
      (from, to) => boardPlays(board, from, to),
      handleDrag,
    );
    const stopEndingPointer = watchBoardPointer(target, showsEnding, handleEndingPointer);
    return () => {
      pick.stop();
      stopFirstPaint();
      stopDrag();
      stopEndingPointer();
      cancelAnimationFrame(frame.current);
      board.destroy();
      api.current = null;
    };
    // Created once; the effects below keep it in step with the props.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The preview last shown. When the game reaches it, as the learner plays
  // the previewed move, its pieces are already drawn where they land, so the
  // board takes the new position at once instead of sliding them again.
  const shownPreview = useRef<string | undefined>(undefined);
  useEffect(() => {
    const reached = shownPreview.current !== undefined && samePlacement(shownPreview.current, fen);
    api.current?.set({ ...position, animation: { enabled: !reached } });
    // Chessground keeps the setting, and a move made on the board next should slide.
    if (reached) api.current?.set({ animation: { enabled: true } });
  }, [position, fen]);
  // Declared after the effect above, which runs first, so it still reads the
  // preview of the render before.
  useEffect(() => {
    shownPreview.current = preview;
  }, [preview]);

  useEffect(() => api.current?.set(marksConfig(marks)), [marks]);

  // Not after `previewMove`, a new array on every render: it changes only when `preview`, and so `layer`, does.
  useEffect(() => markAfterDraw(), [position, marks, layer, previewCut, act]);

  return (
    // Square by its width, since the web view's page has no height to fill;
    // positioned, so it paints over the still board under it (`BoardFrame`).
    <div
      style={{
        position: 'relative',
        width: '100%',
        aspectRatio: '1 / 1',
        touchAction: 'none',
        ...CUT_STYLE,
      }}
    >
      <style>{PIECE_CSS}</style>
      <style>{TINT_CSS}</style>
      <div ref={element} style={{ width: '100%', height: '100%' }} />
    </div>
  );
}

/**
 * Whether `board` would play the piece on `from` dropped on `to`. Ask on
 * pointerdown or pointerup: chessground clears its legal moves once it plays
 * one, on the mouseup or touchend that follows.
 */
const boardPlays = (board: Api, from: Square, to: Square) =>
  !!board.state.movable.dests?.get(from)?.includes(to);

/** The arrows, circles and tints that draw `marks`. */
const marksConfig = (marks: BoardMarks): Config => ({
  drawable: { autoShapes: marks.shapes },
  highlight: { custom: marks.tints },
});

/**
 * A tinted square in each tone (marks.ts names the classes), under its piece.
 * Written from TONES and toneColors, so a new tone or color needs no CSS edit.
 * The tone at 40% alpha (`66` after its #rrggbb), not color-mix(), which
 * Android web views before Chromium 111 drop.
 */
const TINT_CSS = TONES.map(
  (tone) => `cg-board square.tint-${tone} { background-color: ${toneColors[tone]}66; }`,
).join('\n');

/**
 * Chessground's pieces (src/board/pieceArt.ts), each drawn as its piece
 * element's background: a data URL is a document of its own, so they can
 * share one gradient id.
 */
const PIECE_CSS = COLORS.flatMap((color) =>
  ROLES.map(
    (role) =>
      `.cg-wrap piece.${role}.${color} { background-image: url("data:image/svg+xml,${encodeURIComponent(pieceSvg(role, color, { gradientId: 'body' }))}"); }`,
  ),
).join('\n');

/** The preview's own layer, over chessground's pieces and under its arrows. */
const PREVIEW_TAG = 'cg-preview';

/** `times` (milliseconds by name) as CSS variables: `--<prefix>-<name>`. */
const timeVariables = <T extends Record<keyof T, number>>(prefix: string, times: T) =>
  Object.fromEntries(
    Object.entries<number>(times).map(([name, ms]) => [`--${prefix}-${name}`, `${ms}ms`]),
  );

/**
 * How a cut (`previewCut`) changes the preview's pieces, in milliseconds:
 * those it drops fade out over `out`, and new ones fade in over `in`,
 * `inDelay` after the cut. Board.css reads them as `--cut-*`.
 */
const CUT_TIMES = { out: 120, in: 180, inDelay: 60 };
const CUT_STYLE = timeVariables('cut', CUT_TIMES);

/**
 * Draws the preview's pieces in their own layer, each placed by its square
 * so it follows the board's size without measuring it, and returns the
 * layer: sliding from where the game has them, by a `cut` (`cutTo`), or on
 * by one `move` from the preview drawn before.
 */
function drawPreview(
  board: Api,
  { pieces }: PreviewLayer,
  orientation: Color,
  { cut, move }: { readonly cut: boolean; readonly move?: readonly [Square, Square] },
): HTMLElement {
  const { container, board: squares } = board.state.dom.elements;
  let layer = container.querySelector<HTMLElement>(PREVIEW_TAG);
  if (!layer) {
    layer = document.createElement(PREVIEW_TAG);
    squares.after(layer);
  }
  const shown = pieces.map((piece) => ({ ...piece, at: standing(piece, orientation) }));
  if (cut) cutTo(layer, shown, orientation);
  else if (move) moveOn(layer, shown, move, orientation);
  else slideTo(layer, shown, orientation);
  return layer;
}

/** A preview's piece, with where it stands as a key (`standing`). */
type ShownPiece = PreviewPiece & { readonly at: string };

/** Where a preview's piece stands, as a key: its square, color, role and the board's orientation. */
const standing = ({ square, piece }: PreviewPiece, orientation: Color) =>
  `${square}${piece.color}${piece.role}${orientation}`;

/** Where a drawn piece stands (`standing`) and the square it slid from. */
const sliding = (piece: ShownPiece) => `${piece.from}${piece.at}`;

/**
 * `pieces` sliding into `layer` from where the game has them. A piece
 * already drawn stays, so redrawing the same preview never restarts its slide.
 */
function slideTo(layer: HTMLElement, pieces: readonly ShownPiece[], orientation: Color) {
  slideIn(layer, keepDrawn(layer, pieces, 'slid'), orientation);
}

/**
 * `pieces` one move (`from`, `to`) on from those `layer` has: its piece
 * slides on from `from`, wherever the game has it, and those already standing
 * stay. A castling rook, which the move doesn't name, slides from the game's
 * square. A piece landing where the game has its like (a pawn recaptures on a
 * square the game's pawn still stands on) shows there at once: the preview
 * draws only what differs from the game.
 */
function moveOn(
  layer: HTMLElement,
  pieces: readonly ShownPiece[],
  [from, to]: readonly [Square, Square],
  orientation: Color,
) {
  const moved = keepDrawn(layer, pieces, 'at').map((piece) =>
    piece.square === to ? { ...piece, from } : piece,
  );
  slideIn(layer, moved, orientation);
}

/**
 * Removes the pieces drawn in `layer` that are none of `pieces`, told apart by
 * where they stand (`at`) or also by where they slid from (`slid`), and
 * returns those of `pieces` not drawn yet.
 */
function keepDrawn(layer: HTMLElement, pieces: readonly ShownPiece[], by: 'at' | 'slid') {
  const wanted = new Map(pieces.map((piece) => [by === 'at' ? piece.at : sliding(piece), piece]));
  for (const piece of drawnPieces(layer)) {
    if (piece.classList.contains('leaving') || !wanted.delete(piece.dataset[by]!)) piece.remove();
    // What stays is there already: the next cut must not fade it in again.
    else piece.classList.remove('arriving');
  }
  return [...wanted.values()];
}

/** Adds `pieces` to `layer`, each sliding from its `from`. */
function slideIn(layer: HTMLElement, pieces: readonly ShownPiece[], orientation: Color) {
  const added = pieces.map((shown) => ({
    piece: addPiece(layer, shown, shown.from, orientation),
    square: shown.square,
  }));
  if (!added.length) return;
  // Laid out where they start, once, so the moves to their squares slide (Board.css).
  layer.getBoundingClientRect();
  for (const { piece, square } of added) placePiece(piece, square, orientation);
}

/**
 * `pieces` cut into `layer`, as when stepping through boards that share a
 * trap: a piece already standing where one of them does stays, whatever it
 * slid from; the others drawn fade out and go, and the new ones fade in on
 * their squares (Board.css). Reduced motion leaves out the fades: a dropped
 * piece hides at once, and goes when its fade would have ended.
 */
function cutTo(layer: HTMLElement, pieces: readonly ShownPiece[], orientation: Color) {
  const wanted = new Map(pieces.map((piece) => [piece.at, piece]));
  for (const piece of drawnPieces(layer)) {
    if (piece.classList.contains('leaving') || wanted.delete(piece.dataset.at!)) continue;
    piece.classList.add('leaving');
    setTimeout(() => piece.remove(), CUT_TIMES.out);
  }
  for (const shown of wanted.values()) {
    addPiece(layer, shown, shown.square, orientation).classList.add('arriving');
  }
}

const drawnPieces = (layer: HTMLElement) => [...layer.children] as HTMLElement[];

/** Adds `shown` to `layer`, placed on `on`, and returns it. */
function addPiece(layer: HTMLElement, shown: ShownPiece, on: Square, orientation: Color) {
  const piece = document.createElement('piece');
  piece.className = `${shown.piece.color} ${shown.piece.role}`;
  piece.dataset.at = shown.at;
  piece.dataset.slid = sliding(shown);
  piece.dataset.square = shown.square;
  placePiece(piece, on, orientation);
  layer.appendChild(piece);
  return piece;
}

/** Places a preview's piece on `square`, by its square so it follows the board's size. */
function placePiece(piece: HTMLElement, square: Square, orientation: Color) {
  const [x, y] = squareOffset(square, orientation);
  piece.style.transform = `translate(${x * 100}%, ${y * 100}%)`;
}

/**
 * Lights and fades pieces, and ghosts or hides the game's pieces a preview
 * moves or takes. Chessground has no way to style one piece, so this marks
 * their elements directly (Board.css draws each look). The drawings are about
 * the position shown, so they mark the preview's pieces where it has them.
 */
function markPieces(
  board: Api,
  { glows, unfaded }: BoardMarks,
  { away, taken }: PreviewLayer,
  preview: HTMLElement,
) {
  // Marks `piece` by the drawings at `square`; without one it gets no look.
  const mark = (piece: HTMLElement, square?: Key) => {
    const glow = square && glows.get(square);
    piece.classList.toggle('glow', !!glow);
    if (glow) piece.style.setProperty('--glow', glow);
    piece.classList.toggle('faded', !!square && unfaded !== undefined && !unfaded.has(square));
  };
  for (const piece of board.state.dom.elements.board.querySelectorAll<PieceNode>('piece')) {
    const square = piece.cgKey as Square;
    piece.classList.toggle('away', away.has(square));
    piece.classList.toggle('taken', taken.has(square));
    // A piece the preview moves or takes, or a captured one on its way out, isn't lit or faded.
    const shown = !piece.cgFading && !away.has(square) && !taken.has(square);
    mark(piece, shown ? piece.cgKey : undefined);
  }
  for (const piece of preview.querySelectorAll<HTMLElement>('piece')) {
    mark(piece, piece.dataset.square as Key);
  }
}

/** An ending's own layer, over the pieces: the dark house, and what a win throws. */
const ENDING_TAG = 'cg-ending';
// ACT_TIMES has every mood, so its keys are all of them.
const MOODS = Object.keys(ACT_TIMES) as Mood[];

/**
 * Plays `act` on the board once, and takes it off again when there is none
 * (Board.css draws it). The act starts when it is first staged: called again
 * with the same act, as after each redraw, it only marks the kings again,
 * so nothing restarts.
 */
function stageEnding(board: Api, act: EndingAct | undefined) {
  const { container, board: squares } = board.state.dom.elements;
  const staged = container.querySelector<HTMLElement>(ENDING_TAG);
  // Most redraws have no ending, and none on the board to take off.
  if (!act && !staged) return;
  const pieces = squares.querySelectorAll<PieceNode>('piece');
  if (staged?.dataset.act !== (act && actKey(act))) {
    if (staged) clearEnding(board, staged, pieces);
    if (act) startEnding(board, act);
  }
  if (act) markKings(pieces, act);
}

/** Takes the staged act off the board: its layer, the kings' parts, and its mood. */
function clearEnding(board: Api, staged: HTMLElement, pieces: Iterable<PieceNode>) {
  staged.remove();
  for (const piece of pieces) piece.classList.remove('ending-king', ...KING_PARTS.map(partClass));
  board.state.dom.elements.wrap.classList.remove(...MOODS.map((mood) => `ending-${mood}`));
}

/** Puts `act` on the board from its beginning; markKings then casts the kings. */
function startEnding(board: Api, act: EndingAct) {
  const { wrap, board: squares } = board.state.dom.elements;
  // Laid out without the last act's classes, so this one starts from its beginning.
  wrap.getBoundingClientRect();
  wrap.classList.add(`ending-${act.mood}`);
  for (const [name, value] of Object.entries(timeVariables('act', ACT_TIMES[act.mood])))
    wrap.style.setProperty(name, value);
  const layer = endingLayer(act);
  layer.dataset.act = actKey(act);
  squares.after(layer);
}

/**
 * Which act is staged: the same act again, as after a redraw, has the same
 * key. The spot and the cut are in it because they move when the board turns
 * around, and the layer is drawn from them.
 */
const actKey = ({ mood, kings, spot, cut }: EndingAct) => JSON.stringify([mood, kings, spot, cut]);

/** Marks the kings' elements with their parts, which chessground may have swapped since. */
function markKings(pieces: Iterable<PieceNode>, act: EndingAct) {
  const kings = new Map(act.kings.map((king) => [king.square as Key, king]));
  for (const piece of pieces) {
    const king = piece.cgFading ? undefined : kings.get(piece.cgKey);
    piece.classList.toggle('ending-king', !!king);
    for (const part of KING_PARTS) piece.classList.toggle(partClass(part), king?.part === part);
  }
}

const partClass = (part: KingPart) => `ending-${part}`;

/**
 * The layer's elements for `act`, each carrying its numbers as CSS variables.
 * Each leaves once its animations are done, so the board doesn't carry them
 * while the position is studied; only the kings' classes stay. Each is
 * unseen until Board.css animates it, which it doesn't without motion, so
 * then the layer stays empty.
 */
function endingLayer({ spot, cut, sparks, confetti }: EndingAct): HTMLElement {
  const layer = document.createElement(ENDING_TAG);
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return layer;
  layer.addEventListener('animationend', ({ target }) => {
    const element = target as HTMLElement;
    // A confetto tumbles in its ::before while it falls, and the veil fades in before it fades out.
    if (element.getAnimations({ subtree: true }).every(({ playState }) => playState === 'finished'))
      element.remove();
  });
  const add = (className: string, vars: Record<string, string | number> = {}) => {
    const element = document.createElement('i');
    element.className = className;
    for (const [name, value] of Object.entries(vars))
      element.style.setProperty(`--${name}`, String(value));
    layer.appendChild(element);
  };
  // The sword stroke through the beaten king's crown.
  if (cut) add('slash', { x: cut[0], y: cut[1] });
  // A draw lights no king, so its veil dims the board evenly.
  if (!spot) {
    add('veil');
    return layer;
  }
  const [x, y] = spot;
  // The light's center, as a place on the board.
  add('veil', { 'spot-x': `${(x + 0.5) * 12.5}%`, 'spot-y': `${(y + 0.5) * 12.5}%` });
  if (sparks.length) {
    // Two rings: Board.css sends the second out after the first, as its echo.
    add('ring', { x, y });
    add('ring', { x, y });
  }
  for (const { to, size, delay, duration, tint } of sparks)
    add(`spark ${tint}`, {
      x,
      y,
      dx: to[0],
      dy: to[1],
      size,
      delay: `${delay}ms`,
      duration: `${duration}ms`,
    });
  for (const { x: column, drift, size, spin, delay, duration, tint } of confetti)
    add(`confetto ${tint}`, {
      x: column,
      drift,
      size,
      spin,
      delay: `${delay}ms`,
      duration: `${duration}ms`,
    });
  return layer;
}
