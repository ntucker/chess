import type { DOMProps } from 'expo/dom';

import type { Drawing, Square } from '@/board/drawing';
import type { BoardPointer, Drag } from '@/board/pointer';
import type { Ending } from '@/game/ending';
import type { Color } from '@/game/replay';

/** What the board (src/components/Board.tsx) is given to show, and what it reports. */
export interface BoardProps {
  readonly fen: string;
  readonly orientation: Color;
  readonly turnColor: Color;
  /**
   * Whose pieces can be moved: one side's, or `both` sides' by their `dests`; none (undefined)
   * while it's not the player's turn.
   */
  readonly movableColor?: Color | 'both';
  /** Legal destinations by origin square. */
  readonly dests: Record<string, string[]>;
  readonly lastMove?: readonly [string, string];
  readonly check: boolean;
  /**
   * A position to show over `fen` without playing it, like a move pointed at
   * before it's played: the pieces that differ slide to where it has them,
   * leaving a ghost where they stood (src/board/preview.ts). The board under
   * it stays `fen`'s, so presses and drags still play on the game. Only its
   * piece placement is read, so a FEN without move counters will do.
   */
  readonly preview?: string;
  /**
   * The preview cuts to its position rather than sliding, as when stepping
   * through boards that share a trap: a piece on the same square stays as it
   * is, and those that differ fade out and in (`CUT_TIMES`). With
   * reduced motion, at once.
   */
  readonly previewCut?: boolean;
  /**
   * The preview is one move on from the one shown before it, this one, from
   * and to: its piece slides on from where that preview had it, and the
   * others stay.
   */
  readonly previewMove?: readonly [Square, Square];
  /**
   * What to draw over the position, or over `preview` while there is one.
   * Changing only these never resets the position, so it can change while a
   * piece is being dragged.
   */
  readonly drawings?: readonly Drawing[];
  /**
   * How the game in `fen` ended for the learner, who plays `orientation`:
   * the board acts it out on the kings once (EndingCard.tsx names it over the board).
   */
  readonly ending?: Ending;
  readonly onMove: (from: string, to: string) => void;
  /**
   * Each square a piece being dragged is over (none over its own square or
   * off the board), and null once the drag ends without a move.
   */
  readonly onDrag?: (drag: Drag<Square> | null) => void;
  /**
   * A square was clicked or tapped, empty or not, including the press that
   * starts a drag and the one that ends a move, with the square picked
   * before it, if any. It comes just after the board has acted on the press.
   */
  readonly onPress?: (square: Square, selected?: Square) => void;
  /**
   * While the board shows an `ending`: a mouse came onto the board or left
   * it, or a finger or pen tapped it. A mouse already on the board as the
   * ending arrives reports nothing until it leaves.
   */
  readonly onEndingPointer?: (pointer: BoardPointer) => void;
  /**
   * The board's first position is surely on screen (on Android, once its web
   * view has booted and shown its paint), so a still board drawn under it while
   * it loads can go.
   */
  readonly onDrawn?: () => void;
  readonly dom?: DOMProps;
}
