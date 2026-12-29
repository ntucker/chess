import { SquareSet } from 'chessops/squareSet';
import type { Color, Piece, Square, SquareName } from 'chessops/types';
import { makeSquare } from 'chessops/util';
import { StyleSheet, View } from 'react-native';
import { SvgXml } from 'react-native-svg';

import { type Arrow, squareOffset } from '@/board/drawing';
import { pieceTemplate } from '@/board/pieceArt';
import { readPositionKey } from '@/game/replay';
import type { PositionKey } from '@/lesson/lesson';
import { boardColors } from '@/theme/boardColors';
import { toneColors } from '@/theme/drawingTones';

import { useSvgId } from './useSvgId';

interface Props {
  /** The position shown; none draws the squares alone. */
  readonly position?: PositionKey;
  /** The side at the bottom. */
  readonly orientation: Color;
  /** The squares lit in the board's gold. */
  readonly lit: readonly SquareName[];
  /** How strongly they are lit: as the big board lights its last move, or a selected square. */
  readonly highlight: 'lastMove' | 'selected';
  /** Moves drawn over the pieces as arrows, each in its tone's colour. */
  readonly arrows?: readonly Arrow[];
  /** One square's width, in points; none fills the width of the board's parent. */
  readonly squareSize?: number;
}

/**
 * A still board drawn in React Native, in the big board's colors and pieces:
 * no web view, nothing to move. Small beside text, or filling the big board's
 * frame while that board loads. One drawing for the whole board, with each
 * kind of piece in it once: every element is a view on Android, where a page of
 * these boards scrolls slowly with one for each square and each piece's lines.
 */
export function MiniBoard({
  position,
  orientation,
  lit,
  highlight,
  arrows = [],
  squareSize,
}: Props) {
  const id = useSvgId('board');
  const pos = position === undefined ? undefined : readPositionKey(position);
  if (position !== undefined && !pos) return null;
  const xml = boardSvg({
    id,
    pieces: pos ? [...pos.board] : [],
    orientation,
    lit,
    highlight,
    arrows,
  });
  return (
    <View
      style={[styles.board, squareSize === undefined ? styles.full : { width: squareSize * 8 }]}
    >
      {/* Without `override`, `SvgXml` passes on all its props, and the web writes `xml` into the page as an attribute. */}
      <SvgXml xml={xml} override={FULL_SIZE} />
    </View>
  );
}

const FULL_SIZE = { width: '100%', height: '100%' };

interface Drawing extends Required<Pick<Props, 'orientation' | 'lit' | 'highlight' | 'arrows'>> {
  /** Unique on the page: its shapes' ids begin with it. */
  readonly id: string;
  readonly pieces: readonly (readonly [Square, Piece])[];
}

/** The board as an SVG document. */
function boardSvg({ id, pieces, orientation, lit, highlight, arrows }: Drawing): string {
  const at = (square: SquareName) => squareOffset(square, orientation);
  const kinds = new Map(pieces.map(([, piece]) => [kindId(id, piece), piece]));
  return (
    // In squares: one unit is a square's width.
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8">` +
    `<defs>${[...kinds].map(([kind, { role, color }]) => pieceTemplate(kind, role, color)).join('')}</defs>` +
    `<path d="${DARK}" fill="${boardColors.dark}"/>` +
    lit
      .map(at)
      .map(([x, y]) => `<path d="${squareAt(x, y)}" fill="${boardColors[highlight]}"/>`)
      .join('') +
    pieces
      .map(([square, piece]) => {
        const [x, y] = at(makeSquare(square));
        // Moved by a group of its own, so that a turned board can turn the piece alone (`SAVED_SIDE_CSS`).
        return `<g transform="translate(${x} ${y})"><use href="#${kindId(id, piece)}"/></g>`;
      })
      .join('') +
    arrows
      .map(
        (arrow) =>
          `<path d="${arrowPath(arrow, orientation)}" fill="${toneColors[arrow.tone]}" opacity="0.85"/>`,
      )
      .join('') +
    `</svg>`
  );
}

const squareAt = (x: number, y: number) => `M${x} ${y}h1v1h-1z`;

/** The dark squares, the same from both sides. */
const DARK = [...SquareSet.darkSquares()]
  .map((square) => squareAt(...squareOffset(makeSquare(square), 'white')))
  .join('');

/** The id of `piece`'s kind in the drawing `id`. */
const kindId = (id: string, { role, color }: Piece) => `${id}-${color}-${role}`;

/** An arrow's shaft's width, and its head's length and width, in squares. */
const ARROW = { shaft: 0.16, head: 0.42, wide: 0.52 };

/** The outline of `arrow`, from the middle of its first square to the middle of its second. */
function arrowPath(arrow: Arrow, orientation: Color): string {
  const [from, to] = [arrow.from, arrow.to].map((square) =>
    squareOffset(square, orientation).map((offset) => offset + 0.5),
  );
  const [dx, dy] = [to[0] - from[0], to[1] - from[1]];
  const length = Math.hypot(dx, dy);
  // The point `along` the arrow and `aside` from its middle line.
  const at = (along: number, aside: number) => {
    const x = from[0] + (dx * along - dy * aside) / length;
    const y = from[1] + (dy * along + dx * aside) / length;
    return `${x.toFixed(3)} ${y.toFixed(3)}`;
  };
  const neck = length - ARROW.head;
  const [shaft, wide] = [ARROW.shaft / 2, ARROW.wide / 2];
  const points = [
    at(0, shaft),
    at(neck, shaft),
    at(neck, wide),
    at(length, 0),
    at(neck, -wide),
    at(neck, -shaft),
    at(0, -shaft),
  ];
  return `M${points.join('L')}Z`;
}

const styles = StyleSheet.create({
  board: {
    aspectRatio: 1,
    borderRadius: 2,
    overflow: 'hidden',
    backgroundColor: boardColors.light,
  },
  full: { width: '100%' },
});
