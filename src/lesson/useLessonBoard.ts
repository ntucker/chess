/** The lesson's board: what it draws, and what a press, a drag or a move on it does. */
import { useMemo } from 'react';

import type { BoardProps } from '@/board/props';
import { type Color, dropMove, type Position } from '@/game/replay';

import { boardPress, boardSelect, lessonBoard } from './board';
import type { PlaybackFrame } from './drawings';
import type { Guidance } from './guidance';
import type { PositionKey, Uci } from './lesson';
import type { BoardPointing } from './useLessonPreview';

/**
 * The board at `current` (`key`) from `side`, drawing what the guidance shows
 * (`shown`), or an idea's playback at `frame`; what the learner does on it
 * plays a move (`play`) or points at one (`pointing`).
 */
export function useLessonBoard({
  side,
  key,
  current,
  shown,
  frame,
  canMove,
  play,
  pointing,
}: {
  readonly side: Color;
  readonly key: PositionKey;
  readonly current: Position;
  readonly shown: Guidance;
  readonly frame: PlaybackFrame | undefined;
  readonly canMove: boolean;
  readonly play: (uci: Uci) => void;
  readonly pointing: BoardPointing;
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
    onDrag: pointing.drag,
    onPress: (square, picked) => {
      if (frame) return;
      const press = boardPress(shown, current, canMove, square, picked);
      if (press && press !== 'end') {
        play(press.move.uci);
        return;
      }
      if (press === 'end') pointing.endPreview();
      // Any press selects a piece the way the board does, and draws its moves
      // as a drag would, or lets the piece go.
      pointing.select(boardSelect(current, canMove, square, picked));
    },
  };
}
