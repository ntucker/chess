import type { Color, Role } from 'chessops/types';

import { pieceSvg } from '@/board/pieceArt';
import { pieceOutlines } from '@/theme/pieceColors';

import { SvgMarkup } from './SvgMarkup';
import { useSvgId } from './useSvgId';

interface Props {
  readonly role: Role;
  readonly color: Color;
  /** Its width and height, in points. */
  readonly size: number;
}

/**
 * A chess piece small enough to sit in a line of text: the board's own pieces
 * (src/board/pieceArt.ts), outlined in the other side's disc color, so a black
 * piece stays visible on the dark stage, a white one on the light paper, and
 * stacked pieces stay apart.
 */
export function PieceGlyph({ role, color, size }: Props) {
  const gradientId = useSvgId('piece');
  const xml = pieceSvg(role, color, { ink: pieceOutlines[color], gradientId });
  return <SvgMarkup xml={xml} size={size} />;
}
