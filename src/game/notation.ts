/** How text writes moves: patterns that find them, and what they are made of. */

/** A castling or piece move in SAN, without check or glyphs: `O-O`, `Nbxd2`. */
const PIECE_SAN = String.raw`O-O-O|O-O|[KQRBN][a-h]?[1-8]?x?[a-h][1-8]`;
/** One move in SAN, without annotation glyphs, as a regular expression source. */
export const SAN = String.raw`(?:${PIECE_SAN}|[a-h](?:x[a-h])?[1-8](?:=[QRBN])?)[+#]?`;

/** A move's number as text writes it: `9.`, `9...`, `9. `. */
export const MOVE_NUMBER = String.raw`\d+\s?\.(?:\.\.)?\s?`;

/** A move as text writes it, numbered or not, with any glyph: `6...Nd7`, `...Nd7`, `Nd7?`. */
export const WRITTEN_MOVE = String.raw`(?:${MOVE_NUMBER}|\.\.\.)?${SAN}[!?]*`;

/**
 * What a hyphen may join to a move in a sequence (`Ne5-Nxf7`, `Bc4-O-O`): a piece move or castling.
 * A square after it is a route's (`Nb1-d2`), and so is a word (`d4-Queen`).
 */
const SEQUENCE_NEXT = String.raw`(?:${PIECE_SAN})(?!\w)`;
/**
 * Where a move in text may start: not in a word or a route, nor after a dot (`Nb1-d2`, `x5.e4`).
 * A single hyphen joins a route's squares, or a sequence's moves when `SEQUENCE_NEXT` follows it
 * (`Ne5-Nxf7`); a double one is a dash (`it--c4`).
 */
export const MOVE_START = String.raw`(?<![\w.])(?:(?<!(?:^|[^-])-)|(?=${SEQUENCE_NEXT}))`;
/**
 * Where a move in text may end: not inside a word or a route (`Qxd4Nf6`, `Nb1-d2`, `Nf3-file`).
 * The next move of a sequence (`Ne5-Nxf7`), an evaluation sign (`Kxf3-+`, `-/+`) or a dash
 * (`c5--leave`) may follow.
 */
export const MOVE_END = String.raw`(?!\w|-(?![-+/]|${SEQUENCE_NEXT}))`;

/**
 * A move as text names it (`4.g4`, `...Bf5`, `5...Nh5`, `e5`), as a regular expression source.
 * Its groups: the number, `..` for a numbered Black move, `...` for an unnumbered one, and the SAN.
 * It starts at `MOVE_START` and ends at `MOVE_END`, but `...` may follow a word (`Qxd4...Qxd4`).
 */
export const NAMED_MOVE = String.raw`(?:${MOVE_START}(?:(\d+)\s?\.(\.\.)?\s?)?|(\.\.\.))(${SAN})${MOVE_END}`;

const MOVE_IN_TEXT = new RegExp(NAMED_MOVE, 'g');

/**
 * `text` cut around the moves it names, which are its odd parts, numbers
 * included: "After 5.d3" is ["After ", "5.d3", ""].
 */
export const splitMoves = (text: string) => cutMoves(text, (move) => [0, move.length]);

/**
 * `text` cut around the piece letters of the moves it names, which are its
 * odd parts: "Good move. 23…Qb6" is ["Good move. 23…", "Q", "b6"]. A piece
 * letter leads a piece's move (the N of Nbd7) or follows a promotion's `=`.
 */
export const splitPieceLetters = (text: string) =>
  cutMoves(text, (move) => {
    // A move holds at most one, never in its number: castling and pawn moves have none.
    const piece = move.search(/[KQRBN]/);
    return piece < 0 ? undefined : [piece, piece + 1];
  });

/** `text` cut around `span` of each move it names, from its start to its end; none leaves the move whole. */
function cutMoves(
  text: string,
  span: (move: string) => readonly [start: number, end: number] | undefined,
): string[] {
  const parts: string[] = [];
  let from = 0;
  for (const { 0: move, index } of text.matchAll(MOVE_IN_TEXT)) {
    const cut = span(move);
    if (!cut) continue;
    const [start, end] = cut;
    parts.push(text.slice(from, index + start), move.slice(start, end));
    from = index + end;
  }
  parts.push(text.slice(from));
  return parts;
}
