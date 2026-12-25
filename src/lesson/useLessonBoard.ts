import { useMemo } from 'react';

import type { BoardProps } from '@/board/props';
import { type Color, dropMove, type Position } from '@/game/replay';

import { boardPress, boardSelect, lessonBoard } from './board';
import type { PlaybackFrame } from './drawings';
import type { Guidance } from './guidance';
import type { PositionKey, Uci } from './lesson';
import type { ScreenStore } from './screen';
import type { Pointer, Preview } from './view';

/**
 * The board at `current` (`key`) from `side`, drawing what the guidance shows
 * (`shown`), or an idea's playback at `frame`; what the learner does on it
 * plays a move (`play`) or previews one (`dispatch`).
 */
export function useLessonBoard({
  side,
  key,
  current,
  shown,
  frame,
  canMove,
  play,
  previewOf,
  dispatch,
}: {
  readonly side: Color;
  readonly key: PositionKey;
  readonly current: Position;
  readonly shown: Guidance;
  readonly frame: PlaybackFrame | undefined;
  readonly canMove: boolean;
  readonly play: (uci: Uci) => void;
  /** The preview pointing at a square would show, if any. */
  readonly previewOf: (at: Pointer) => Preview | undefined;
  readonly dispatch: ScreenStore[1];
}): Omit<BoardProps, 'dom'> {
  // By hand, so the board redraws only when what it shows changes.
  const drawn = useMemo(
    () => lessonBoard({ side, key, guidance: shown, current, canMove, frame }),
    [side, key, shown, current, canMove, frame],
  );
  return {
    ...drawn,
    // As the game records it, so a king dropped on its rook is the book castle.
    onMove: (from, to) => {
      const uci = dropMove(current.fen, from, to);
      if (uci) play(uci);
    },
    // A piece dragged over a square previews its candidate there. Over a
    // square without one it is only the piece, so dragging on over such
    // squares re-renders nothing.
    onDrag: (drag) => {
      const at: Pointer | undefined = drag ? { at: 'drag', ...drag } : undefined;
      const candidate = at && !previewOf(at) ? { ...at, to: undefined } : at;
      dispatch({ type: 'candidate', key, candidate });
      // A drag that ends without a move lets the piece go. Chessground does too,
      // except after a drop on another square the piece can't move to, where it
      // keeps the piece selected and this lets it go (a known gap).
      if (!drag) dispatch({ type: 'select', key });
    },
    onPress: (square, picked) => {
      if (frame) return;
      const press = boardPress(shown, current, canMove, square, picked);
      if (press && press !== 'end') {
        play(press.move.uci);
        return;
      }
      if (press === 'end') dispatch({ type: 'candidate', key });
      // Any press selects a piece the way the board does, and draws its moves
      // as a drag would, or lets the piece go.
      dispatch({ type: 'select', key, selected: boardSelect(current, canMove, square, picked) });
    },
  };
}
