import type { Role } from 'chessops/types';
import { SvgXml } from 'react-native-svg';

import { pieceSvg } from '@/board/pieceArt';
import { type Color, opposite } from '@/game/replay';
import { pieceColors } from '@/theme/pieceColors';

import { useSvgId } from './useSvgId';

interface Props {
  readonly role: Role;
  readonly color: Color;
  /** Its width and height: points, or a share of its parent's. */
  readonly size: number | `${number}%`;
}

/**
 * A chess piece small enough to sit in a line of text or on a note's small
 * board (MiniBoard.tsx): the board's own pieces (src/board/pieceArt.ts),
 * outlined in the other side's disc color, so a black piece stays visible on
 * the dark stage, a white one on the light paper, and stacked pieces stay apart.
 */
export function PieceGlyph({ role, color, size }: Props) {
  const gradientId = useSvgId('piece');
  const xml = pieceSvg(role, color, { ink: pieceColors[opposite(color)], gradientId });
  return <SvgXml xml={xml} width={size} height={size} />;
}
