/**
 * What the board can draw on top of the position: the board's whole drawing
 * vocabulary, as JSON so it crosses into the board's web view on Android.
 * Callers (lesson ideas, candidate moves, move labels) turn their own facts
 * into these shapes; the board knows nothing about why a shape is there.
 *
 * Only types are imported, so the board and its callers share this file
 * without depending on each other.
 */
import type { ReviewQuality } from '@/analysis/quality';
import type { Color, Piece, SquareName } from 'chessops/types';

/** A square's name, like `e4` (chessops' type, so lesson data needs no conversion). */
export type Square = SquareName;

/** A piece as the board draws it. */
export type BoardPiece = Readonly<Pick<Piece, 'role' | 'color'>>;

/**
 * How much a drawing stands out and what it means to the eye, not its color
 * and not a lesson word. src/theme/drawingTones.ts maps each tone to a color.
 * Put a meaning in shape where you can (the drawing's kind, an arrow's step
 * number or dash, a label's text, a badge's glyph, the piece's own color) and
 * let the tone reinforce it. Every pair of tones also stays apart for
 * color-blind eyes (drawingTones.test.ts), except pairs it names, which must
 * never share a shape.
 * - `main`: the move or piece to look at first, like the guide's main move.
 * - `other`: the alternatives beside it, like the other candidate moves.
 * - `engine`: the engine's view, like Stockfish's best move where it differs.
 * - `plan`: moves one side wants to make later, without the replies.
 * - `danger`: what goes wrong, like a threat or a trap.
 * - `target`: what is aimed at: a piece or square under attack or wanted.
 */
export const TONES = ['main', 'other', 'engine', 'plan', 'danger', 'target'] as const;
export type Tone = (typeof TONES)[number];

/**
 * One shape. Later drawings are drawn over earlier ones, and where two light
 * the same piece (a `glow` and a `badge`), the later one's color wins.
 */
export type Drawing =
  /** The piece on `square` lights up. Pieces are lit, never their squares. */
  | { readonly kind: 'glow'; readonly square: Square; readonly tone: Tone }
  /**
   * An arrow. `step` numbers it, for a sequence of moves (a trap's moves, a
   * plan's routes); `dashed` marks a move that isn't on the board yet (a plan).
   */
  | {
      readonly kind: 'arrow';
      readonly from: Square;
      readonly to: Square;
      readonly tone: Tone;
      readonly step?: number;
      readonly dashed?: boolean;
    }
  /** A line through squares in order, without a head: a pawn chain. Drawn under the pieces. */
  | { readonly kind: 'line'; readonly squares: readonly Square[]; readonly tone: Tone }
  /** A ring around a square: a target, or a pawn with a structural feature. */
  | { readonly kind: 'ring'; readonly square: Square; readonly tone: Tone }
  /**
   * Empty squares tinted: an open file, an area, a weak square. Pieces are
   * never shown by their square; glow or ring them instead.
   */
  | { readonly kind: 'tint'; readonly squares: readonly Square[]; readonly tone: Tone }
  /** A short tag on a square, like "3 v 2". Keep it to a few characters. */
  | { readonly kind: 'label'; readonly square: Square; readonly text: string; readonly tone: Tone }
  /** A see-through piece on `square`: where a piece was, or will be. */
  | { readonly kind: 'ghost'; readonly square: Square; readonly piece: BoardPiece }
  /** A move label's badge on the piece on `square`, which also glows in the label's color. */
  | { readonly kind: 'badge'; readonly square: Square; readonly quality: ReviewQuality }
  /** A sight on `square`: a ring with four ticks, on what a trap aims at. */
  | { readonly kind: 'crosshair'; readonly square: Square; readonly tone: Tone }
  /** A plus badge in `square`'s top left corner, clear of a move badge: a piece a trap needs. */
  | { readonly kind: 'plus'; readonly square: Square; readonly tone: Tone }
  /** Brackets on `square`'s four corners: where the square matters more than its piece. */
  | { readonly kind: 'brackets'; readonly square: Square; readonly tone: Tone }
  /** Every piece fades except those on `except`: to show a pawn structure. */
  | { readonly kind: 'fade'; readonly except: readonly Square[] };

/** A move label's badge on the piece that moved to `square`, once both are known. */
export const lastMoveBadge = (
  square: Square | undefined,
  quality: ReviewQuality | undefined,
): Drawing[] => (square && quality ? [{ kind: 'badge', square, quality }] : []);

/**
 * The reply that punishes the move just played (`refutation` in
 * src/analysis/quality.ts), written in UCI: Stockfish's best reply, so an
 * arrow in the engine tone. Not the danger tone: red on the replier's move
 * reads as the replier's own mistake (Nathaniel, 2026-12-11); the mistake's
 * badge and its trap marks say whose danger it is.
 */
export const refutationArrow = (uci: string | undefined): Drawing[] =>
  uci ? [moveArrow(uci, 'engine')] : [];

/** An arrow for a move written in UCI, numbered `step` in a sequence. */
export const moveArrow = (
  uci: string,
  tone: Tone,
  step?: number,
): Extract<Drawing, { kind: 'arrow' }> => ({
  kind: 'arrow',
  from: uci.slice(0, 2) as Square,
  to: uci.slice(2, 4) as Square,
  tone,
  step,
});

/**
 * How many squares right and down `square` is from the board's top left
 * corner, as seen from `orientation`'s side. (Chessground's key2pos does
 * this, but chessground ships only ES modules, which Jest can't load.)
 */
export function squareOffset(square: Square, orientation: Color): readonly [number, number] {
  const file = square.charCodeAt(0) - 'a'.charCodeAt(0);
  const rank = Number(square[1]) - 1;
  return orientation === 'white' ? [file, 7 - rank] : [7 - file, rank];
}

/**
 * The width of one square on a board `width` wide, in whole device pixels at
 * `pixelRatio`, as chessground draws it (its `updateBounds`), which leaves the
 * rest of the width empty around the board.
 */
export function boardSquareSize(width: number, pixelRatio: number): number {
  return Math.floor((width * pixelRatio) / 8) / pixelRatio;
}
