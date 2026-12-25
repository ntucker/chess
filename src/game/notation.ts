import { NAMED_MOVE } from './replay';

const MOVE_IN_TEXT = new RegExp(NAMED_MOVE, 'g');

/**
 * `text` cut around the moves it names, each with its number, which are its
 * odd parts: "After 5.d3" is ["After ", "5.d3", ""].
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
