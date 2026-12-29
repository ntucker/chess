// Imports only JSON and colors that import nothing, so the board's web view
// can draw with it (pieceColors.ts).
import type { Color, Role } from 'chessops/types';

import CELTIC from '@/assets/pieces/celtic.json';
import { pieceColors, pieceOutlines, pieceTones } from '@/theme/pieceColors';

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
  /** Features drawn at full strength, such as the knight's eye; most pieces have none. */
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
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${VIEW_BOX}"><defs>${bodyGradient(role, color, options.gradientId)}</defs>` +
  `<g${inInk(options.ink)}>${piecePaths(role, options.gradientId)}</g></svg>`;

/**
 * The same for the `<defs>` of a drawing of a whole board, one unit to a
 * square, outlined in `pieceOutlines`: a `<use>` of `id` draws it in the top left
 * square.
 */
export function pieceTemplate(id: string, role: Role, color: Color): string {
  const gradientId = `${id}-body`;
  const inSquare = `scale(${1 / SQUARE}) translate(${MARGIN} ${MARGIN})`;
  return (
    bodyGradient(role, color, gradientId) +
    `<g id="${id}" transform="${inSquare}"${inInk(pieceOutlines[color])}>${piecePaths(role, gradientId)}</g>`
  );
}

function bodyGradient(role: Role, color: Color, id: string): string {
  const { gradient } = PIECE_ART[role];
  const { lit, shade } = pieceTones[color];
  return (
    `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${gradient.x1}" y1="${gradient.y1}" x2="${gradient.x2}" y2="${gradient.y2}" gradientTransform="${gradient.transform}">` +
    `<stop offset="0" stop-color="${lit}"/><stop offset="1" stop-color="${shade}"/></linearGradient>`
  );
}

/** How the group around `piecePaths` draws their lines. */
const inInk = (ink: string = pieceColors.black) =>
  ` fill="none" fill-rule="evenodd" stroke="${ink}" stroke-width="${lineWidth}" stroke-linecap="round" stroke-linejoin="round"`;

/**
 * Its lines, and its shading, are one path each, joined from paths that all
 * start with an absolute move (`M`): on Android every element is a view, and a
 * group with an opacity takes a bitmap as large as the whole drawing.
 */
function piecePaths(role: Role, gradientId: string): string {
  const { shape, lines, shading } = PIECE_ART[role];
  return (
    // The outline twice: wide under the body, so it shows outside it, and narrow on its edge.
    `<path d="${shape}" stroke-width="${outlineWidth}"/>` +
    `<path d="${shape}" fill="url(#${gradientId})"/>` +
    (lines.length ? `<path d="${lines.join('')}"/>` : '') +
    `<path d="${shading.join('')}" opacity="${shadingOpacity}"/>`
  );
}
