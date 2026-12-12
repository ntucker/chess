// Turns the board's drawings into what chessground and the board's CSS draw.
// Pure, so it's tested without a DOM. Imports only files that import nothing
// but `@reactive/silk-core/color`, since the board runs in a web view on
// Android.
import type { DrawBrush, DrawShape } from '@lichess-org/chessground/draw';
import type { Key } from '@lichess-org/chessground/types';

import { type Drawing, type Square, squareOffset, TONES, type Tone } from '@/board/drawing';
import type { Color } from '@/game/replay';
import { toneColors } from '@/theme/drawingTones';
import { BADGE_BOX, badgeMarkup, discMarkup, qualityLooks } from '@/theme/moveQuality';
import { pieceColors } from '@/theme/pieceColors';

/** What the board shows for a list of drawings. */
export interface BoardMarks {
  /** Chessground's shapes: arrows, rings, ghosts, and SVG for the rest. */
  readonly shapes: DrawShape[];
  /** A CSS class for each tinted square (Board.css colors them). */
  readonly tints: Map<Key, string>;
  /** The glow color of each lit piece, by its square. */
  readonly glows: Map<Key, string>;
  /** When pieces fade, the squares of those that don't; otherwise undefined. */
  readonly unfaded?: ReadonlySet<Key>;
}

/** A tone's dashed brush; Board.css dashes arrows by this name. */
const dashedBrush = (tone: Tone) => `${tone}-dashed`;

/**
 * Chessground's brush for each tone, solid and dashed. Chessground can't dash
 * an arrow, so a dashed brush is the same color under another name, and
 * Board.css dashes the arrows that use it.
 */
const toneBrushes: Record<string, DrawBrush> = Object.fromEntries(
  TONES.flatMap((tone) =>
    [tone, dashedBrush(tone)].map((key): [string, DrawBrush] => [
      key,
      { key, color: toneColors[tone], opacity: 1, lineWidth: 10 },
    ]),
  ),
);

/**
 * The brushes for the board `boardId`: chessground's own (`defaults`) and
 * each tone's, as new objects whose keys name the board. Chessground ids each
 * arrowhead `arrowhead-<key>`, and ids are page-wide: a board on a screen left
 * underneath stays mounted but hidden, and its hidden arrowheads would stand
 * in for the shown board's. New objects, since chessground keeps a brush by
 * reference, and a shared one would take each board's key in turn.
 */
export const boardBrushes = <Defaults extends Record<string, DrawBrush>>(
  defaults: Defaults,
  boardId: string,
): Defaults & Record<string, DrawBrush> =>
  Object.fromEntries(
    Object.entries({ ...defaults, ...toneBrushes }).map(([name, brush]) => [
      name,
      { ...brush, key: `${boardId}-${brush.key}` },
    ]),
  ) as Defaults & Record<string, DrawBrush>;

/** How `drawings` look on a board seen from `orientation`'s side. */
export function boardMarks(drawings: readonly Drawing[], orientation: Color): BoardMarks {
  const shapes: DrawShape[] = [];
  const tints = new Map<Key, string>();
  const glows = new Map<Key, string>();
  let unfaded: Set<Key> | undefined;
  for (const drawing of drawings) {
    switch (drawing.kind) {
      case 'glow':
        glows.set(drawing.square, toneColors[drawing.tone]);
        break;
      case 'arrow':
        shapes.push({
          orig: drawing.from,
          dest: drawing.to,
          brush: drawing.dashed ? dashedBrush(drawing.tone) : drawing.tone,
          label: drawing.step === undefined ? undefined : { text: String(drawing.step) },
        });
        break;
      case 'line':
        if (drawing.squares.length < 2) break;
        shapes.push({
          orig: drawing.squares[0],
          customSvg: { html: lineMarkup(drawing.squares, orientation, toneColors[drawing.tone]) },
          below: true,
        });
        break;
      case 'ring':
        shapes.push({ orig: drawing.square, brush: drawing.tone });
        break;
      case 'tint':
        for (const square of drawing.squares) tints.set(square, `tint-${drawing.tone}`);
        break;
      case 'label':
        shapes.push({
          orig: drawing.square,
          customSvg: { html: labelMarkup(drawing.text, toneColors[drawing.tone]) },
        });
        break;
      case 'ghost':
        shapes.push({ orig: drawing.square, piece: drawing.piece });
        break;
      case 'badge':
        shapes.push({
          orig: drawing.square,
          customSvg: { html: cornerBadge(badgeMarkup(drawing.quality, BADGE_RING), 'right') },
        });
        glows.set(drawing.square, qualityLooks[drawing.quality].color);
        break;
      case 'crosshair':
      case 'plus':
      case 'brackets':
        shapes.push({
          orig: drawing.square,
          customSvg: { html: TRAP_MARKS[drawing.kind](toneColors[drawing.tone]) },
        });
        break;
      case 'fade':
        unfaded ??= new Set();
        for (const square of drawing.except) unfaded.add(square);
        break;
    }
  }
  return { shapes, tints, glows, unfaded };
}

// Custom SVG is drawn in a 100 by 100 box on its first square.
const BOX = 100;

/**
 * A line from the center of the first square through the others', in that
 * square's box. Rounded, so a chain of pawns reads as one stroke.
 */
function lineMarkup(squares: readonly Square[], orientation: Color, color: string): string {
  const [first] = squares;
  const points = squares.map((square) => {
    const [dx, dy] = offset(first, square, orientation);
    return `${BOX / 2 + dx * BOX},${BOX / 2 + dy * BOX}`;
  });
  return (
    `<polyline points="${points.join(' ')}" fill="none" stroke="${color}" stroke-opacity="0.85" ` +
    `stroke-width="16" stroke-linecap="round" stroke-linejoin="round"/>`
  );
}

/** How many squares right and down `to` is from `from`, as the board is seen. */
function offset(from: Square, to: Square, orientation: Color): [number, number] {
  const [fromX, fromY] = squareOffset(from, orientation);
  const [toX, toY] = squareOffset(to, orientation);
  return [toX - fromX, toY - fromY];
}

/** A label's pill, along the bottom of its square, so the piece stays in view. */
const LABEL = { height: 30, bottom: 4, font: 22, charWidth: 13, padding: 10 } as const;

function labelMarkup(text: string, color: string): string {
  const width = Math.min(BOX - 8, text.length * LABEL.charWidth + 2 * LABEL.padding);
  const x = (BOX - width) / 2;
  const y = BOX - LABEL.bottom - LABEL.height;
  return (
    `<rect x="${x}" y="${y}" width="${width}" height="${LABEL.height}" rx="${LABEL.height / 2}" ` +
    `fill="${color}" stroke="${pieceColors.white}" stroke-width="2"/>` +
    `<text x="${BOX / 2}" y="${y + LABEL.height / 2}" text-anchor="middle" dominant-baseline="central" ` +
    `font-size="${LABEL.font}" fill="${pieceColors.white}">${escapeText(text)}</text>`
  );
}

function escapeText(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** The ink that rings a badge on the board, to set it off from the squares. */
const BADGE_RING = pieceColors.black;
/** A badge's size and center on its square, in hundredths of the square: top right, mirrored for top left. */
const BADGE = { size: 34, x: 82, y: 18 } as const;

/**
 * A badge's `markup`, drawn in a BADGE_BOX square, overlapping its square's
 * top `corner`: a move label's on the right, a trap's plus on the left.
 */
function cornerBadge(markup: string, corner: 'left' | 'right'): string {
  const scale = BADGE.size / BADGE_BOX;
  const x = (corner === 'right' ? BADGE.x : BOX - BADGE.x) - BADGE.size / 2;
  const y = BADGE.y - BADGE.size / 2;
  return `<g transform="translate(${x} ${y}) scale(${scale})">${markup}</g>`;
}

/** A plus, drawn as a move label's glyph is. */
const PLUS = { d: 'M12 6.5v11M6.5 12h11' } as const;

/** A ring with a tick at each of its four points, reaching to the square's edges. */
const CROSSHAIR = { radius: 37, tick: 20, width: 6.5 } as const;

function crosshairMarkup(color: string): string {
  const c = BOX / 2;
  const { radius, tick, width } = CROSSHAIR;
  const out = c - 1; // the ticks start just inside the square's edge
  const ticks = [
    `M${c} ${c - out}v${tick}`,
    `M${c} ${c + out}v${-tick}`,
    `M${c - out} ${c}h${tick}`,
    `M${c + out} ${c}h${-tick}`,
  ].join('');
  return (
    `<g fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round">` +
    `<circle cx="${c}" cy="${c}" r="${radius}"/><path d="${ticks}"/></g>`
  );
}

/** An L in each corner of the square, each arm about a quarter of its side. */
const BRACKETS = { inset: 6, arm: 24, width: 7.5 } as const;

function bracketsMarkup(color: string): string {
  const { inset: a, arm: l, width } = BRACKETS;
  const b = BOX - a;
  const d =
    `M${a} ${a + l}V${a}H${a + l}M${b - l} ${a}H${b}V${a + l}` +
    `M${b} ${b - l}V${b}H${b - l}M${a + l} ${b}H${a}V${b - l}`;
  return `<path d="${d}" fill="none" stroke="${color}" stroke-width="${width}"/>`;
}

/** How each of a trap's marks draws on its square, in `color`: a crosshair, a plus badge top left, corner brackets. */
const TRAP_MARKS: Record<'crosshair' | 'plus' | 'brackets', (color: string) => string> = {
  crosshair: crosshairMarkup,
  plus: (color) => cornerBadge(discMarkup(color, PLUS, BADGE_RING), 'left'),
  brackets: bracketsMarkup,
};
