// Imports only JSON and colors that import nothing, so the board's web view
// can draw with it (pieceColors.ts).
import type { Color, Role } from 'chessops/types';

import CELTIC from '@/assets/pieces/celtic.json';
import { pieceColors, pieceTones } from '@/theme/pieceColors';

/**
 * One piece of the set: Maurizio Monge's Celtic pieces (MIT,
 * assets/pieces/LICENSE), in a square `PIECE_SIZE` units wide. The same art
 * draws both sides; only its tones change.
 */
interface PieceArt {
  /** Its outline, filled with the body's gradient. */
  readonly shape: string;
  /** The body's gradient, from `lit` at (x1, y1) to `shade` at (x2, y2). */
  readonly gradient: {
    readonly x1: number;
    readonly y1: number;
    readonly x2: number;
    readonly y2: number;
    readonly transform: string;
  };
  /** Features drawn at full strength, such as the knight's eye. */
  readonly lines: readonly string[];
  /** Fainter lines that model its form. */
  readonly shading: readonly string[];
}

const { size: PIECE_SIZE, outlineWidth, lineWidth, shadingOpacity } = CELTIC;
const PIECE_ART: Readonly<Record<Role, PieceArt>> = CELTIC.pieces;
/**
 * Room around the art, in its units, so a piece stands as clear of its
 * square's edges (and the board's coordinates) as lichess's own sets do.
 */
const MARGIN = 80;
/** How many units wide the square is that a piece stands in, its room around it included. */
const SQUARE = PIECE_SIZE + 2 * MARGIN;
const VIEW_BOX = `${-MARGIN} ${-MARGIN} ${SQUARE} ${SQUARE}`;

interface PieceSvgOptions {
  /** The color of its outline and lines. */
  readonly ink?: string;
  /**
   * Its gradient's id. A data URL is a document of its own, but SVG drawn
   * inline shares the page's ids, even with screens hidden underneath, so
   * each inline piece needs one of its own.
   */
  readonly gradientId: string;
}

/** `role` in `color`'s tones as an SVG document. */
export const pieceSvg = (role: Role, color: Color, options: PieceSvgOptions): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${VIEW_BOX}">${pieceArt(role, color, options)}</svg>`;

/** The same for a drawing of a whole board, one unit to a square: it stands in the top left square. */
export const pieceInSquare = (role: Role, color: Color, options: PieceSvgOptions): string =>
  `<g transform="scale(${1 / SQUARE}) translate(${MARGIN} ${MARGIN})">${pieceArt(role, color, options)}</g>`;

function pieceArt(
  role: Role,
  color: Color,
  { ink = pieceColors.black, gradientId: id }: PieceSvgOptions,
): string {
  const { shape, gradient, lines, shading } = PIECE_ART[role];
  const { lit, shade } = pieceTones[color];
  const path = (d: string) => `<path d="${d}"/>`;
  return (
    `<defs><linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${gradient.x1}" y1="${gradient.y1}" x2="${gradient.x2}" y2="${gradient.y2}" gradientTransform="${gradient.transform}">` +
    `<stop offset="0" stop-color="${lit}"/><stop offset="1" stop-color="${shade}"/></linearGradient></defs>` +
    `<g fill="none" fill-rule="evenodd" stroke="${ink}" stroke-width="${lineWidth}" stroke-linecap="round" stroke-linejoin="round">` +
    // The outline twice: wide under the body, so it shows outside it, and narrow on its edge.
    `<path d="${shape}" stroke-width="${outlineWidth}"/>` +
    `<path d="${shape}" fill="url(#${id})"/>` +
    lines.map(path).join('') +
    `<g opacity="${shadingOpacity}">${shading.map(path).join('')}</g>` +
    `</g>`
  );
}
