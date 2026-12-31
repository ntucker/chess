/**
 * What the lesson's board shows: the game's position, with a previewed move
 * or set-up drawn over it, or a board of an idea playing back, with
 * guidance's drawings and the label of the move just played.
 * Whether the learner points at a candidate list row or drags a piece over
 * a square, the preview comes from `preview` (./view.ts) through guidance,
 * so both show a candidate the same way; an opportunity row's preview comes
 * the same way. A piece clicked (`boardSelect`) draws its moves as a
 * dragged one does.
 */
import type { Square } from '@/board/drawing';
import { lastMoveBadge, moveArrow } from '@/board/drawing';
import type { BoardProps } from '@/board/props';
import { type Color, pieceAt, type Position } from '@/game/replay';

import { lessonDrawings, type PlaybackFrame, trapDrawings } from './drawings';
import type { Guidance } from './guidance';
import type { PositionKey, Uci } from './lesson';
import type { Candidate } from './select';
import type { MarkedTrap } from './trapMarks';
import {
  previewedGuideRow,
  previewedKey,
  previewedOpportunity,
  previewedRoute,
  previewedSetup,
  shownKey,
  slidCandidate,
} from './view';

interface LessonBoardInput {
  /** The learner's side, at the bottom of the board. */
  readonly side: Color;
  /** The game's position on the board (`LessonView.key`), as guidance's drawings name it. */
  readonly key: PositionKey;
  readonly guidance: Guidance;
  /** The same position played out: its FEN, turn and legal moves. */
  readonly current: Position;
  /** Whether the learner may move on `current` now, for the side to move. */
  readonly canMove: boolean;
  /** The board of the idea playing back, which replaces the game's. */
  readonly frame?: PlaybackFrame;
}

/** The board's props, all but its callbacks. */
export type LessonBoard = Omit<BoardProps, 'dom' | 'onMove' | 'onDrag' | 'onPress'>;

/**
 * The board for a lesson. A sliding preview draws the position after its
 * move over the game's, and an opportunity row's preview its position, while the
 * game's stays movable underneath, so every press and drag plays on the
 * game. A playback's boards aren't games: nothing moves on them, and nothing
 * is drawn but a trap's pieces.
 */
export function lessonBoard({
  side,
  key,
  guidance,
  current,
  canMove,
  frame,
}: LessonBoardInput): LessonBoard {
  const previewed = previewedKey(guidance.preview);
  const shown = frame ?? current;
  const onRoute = frame ? undefined : previewedRoute(guidance.preview);
  // The position whose last move and check the board marks, if any. An
  // opportunity row's position is often many moves from the game, so the
  // game's marks, which the board paints on its own pieces under the
  // preview's, would mark squares the preview has moved on from. A candidate
  // preview is one move on, and keeps the move it was played after; so does
  // an opportunity row's at the game's position.
  const awayAtRow = !frame && !!previewedOpportunity(guidance.preview) && previewed !== key;
  const markedPosition = awayAtRow ? undefined : shown;
  return {
    fen: shown.fen,
    orientation: side,
    turnColor: shown.turn,
    movableColor: canMove && !frame ? current.turn : undefined,
    dests: frame ? {} : current.dests,
    lastMove: markedPosition?.move && [markedPosition.move.from, markedPosition.move.to],
    preview: frame ? undefined : previewed,
    // A trap family's boards cut from one to the next, so what changes stands out. So do those that
    // skip moves on the way to a set-up; at the set-up, a walk has already moved every piece.
    previewCut:
      !frame &&
      (previewedGuideRow(guidance.preview)?.step !== undefined ||
        !!onRoute?.skips ||
        !!previewedSetup(guidance.preview)),
    previewMove: onRoute && !onRoute.skips ? moveSquares(onRoute.route.at(-1)!) : undefined,
    drawings: frame
      ? frameDrawings(frame, guidance.markedTrap)
      : [
          ...lessonDrawings(guidance, shownKey(key, guidance.preview), side),
          ...lastMoveBadge(previewed ? undefined : current.move?.to, guidance.quality),
        ],
    check: markedPosition?.check ?? false,
  };
}

const moveSquares = (uci: Uci): readonly [Square, Square] => {
  const { from, to } = moveArrow(uci, 'main');
  return [from, to];
};

/** A playback's board draws nothing but the pieces of the trap playing back that stand on it. */
const frameDrawings = ({ key }: PlaybackFrame, trap: MarkedTrap | undefined) =>
  key && trap ? trapDrawings(trap, key) : [];

/**
 * What a press on `square` does to a preview the board shows, while the game
 * is at `current`: a press where a sliding preview shows its piece plays the
 * preview's candidate, unless the board plays the press itself, as the move
 * of a piece picked before it (`selected`), so no move is played twice. Any
 * other press, and any press on a set-up's preview, `'end'`s the preview, and
 * the board handles it as usual. Example: previewing Bf5, a click on f5
 * plays Bf5, and a click on any other square ends the preview, so a finger,
 * which never hovers off it, gets back to the game. Without a preview on the
 * board, nothing.
 */
export function boardPress(
  guidance: Guidance,
  current: Position,
  canMove: boolean,
  square: Square,
  selected?: Square,
): Candidate | 'end' | undefined {
  if (!previewedKey(guidance.preview)) return undefined;
  const slid = slidCandidate(guidance.preview);
  return slid && canMove && !boardPlays(current, square, selected) && slid.to === square
    ? slid
    : 'end';
}

/**
 * The piece a press on `square` leaves selected, the way the board selects
 * one: the side to move's piece pressed, unless the press plays a move or
 * presses the piece already `selected`, which lets it go.
 */
export function boardSelect(
  current: Position,
  canMove: boolean,
  square: Square,
  selected?: Square,
): Square | undefined {
  if (!canMove || square === selected || boardPlays(current, square, selected)) return undefined;
  return pieceAt(current.fen, square)?.color === current.turn ? square : undefined;
}

/** Whether a press on `square` plays the `selected` piece there: the board does that itself. */
const boardPlays = (current: Position, square: Square, selected?: Square) =>
  selected !== undefined && !!current.dests[selected]?.includes(square);
