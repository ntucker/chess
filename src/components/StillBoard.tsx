import { type ComponentRef, useLayoutEffect, useRef, useState } from 'react';
import { PixelRatio, StyleSheet, View } from 'react-native';

import { boardSquareSize } from '@/board/drawing';
import { MiniBoard } from '@/components/MiniBoard';
import { SAVED_SIDE_PROPS } from '@/components/savedSide';
import { type Color, lastStep } from '@/game/replay';
import type { Uci } from '@/lesson/lesson';

/**
 * The board a page opens on, drawn still while the real one loads: the
 * position after `moves`, its last move lit, with `orientation` at the
 * bottom. `moves` undefined draws the squares alone, for a page that can't
 * yet know them (named outright, so an omitted one can't hide the pieces by
 * mistake). `turnsWithSavedSide` marks a pre-rendered board drawn for the default
 * side, which the page's head turns for the side the learner saved (`savedSide.ts`).
 */
export interface StillGame {
  readonly moves: readonly Uci[] | undefined;
  readonly orientation: Color;
  readonly turnsWithSavedSide?: boolean;
}

/**
 * Drawn at the size of the chessground board that replaces it, and centered in
 * the frame as that board is, so none of it shows around that board. Until the
 * frame is measured (a pre-rendered page before its script runs), it fills the frame.
 */
export function StillBoard({ moves, orientation, turnsWithSavedSide }: StillGame) {
  const last = moves && lastStep(moves);
  const frame = useRef<ComponentRef<typeof View>>(null);
  const [width, setWidth] = useState<number>();
  // Reads the frame's fractional width, as chessground does, rather than
  // onLayout's, which the web rounds to whole pixels: that can tip the square
  // size a step.
  const measure = () => {
    const measured = frame.current?.getBoundingClientRect().width;
    // Zero while hidden: the board keeps the size it had (or fills the frame).
    if (measured) setWidth(measured);
  };
  // Measured before the first paint, so the board is the right size by the
  // time chessground paints (onLayout comes frames later, on the web), and
  // again at each layout after.
  useLayoutEffect(measure, []);
  return (
    <View
      ref={frame}
      {...(turnsWithSavedSide && SAVED_SIDE_PROPS)}
      style={styles.still}
      onLayout={measure}
    >
      <MiniBoard
        position={last?.key}
        orientation={orientation}
        lit={last?.move ? [last.move.from, last.move.to] : []}
        highlight="lastMove"
        squareSize={width === undefined ? undefined : boardSquareSize(width, PixelRatio.get())}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  still: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
});
