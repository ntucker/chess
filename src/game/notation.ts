import { NAMED_MOVE } from './replay';

const MOVE_IN_TEXT = new RegExp(NAMED_MOVE, 'g');

/**
 * `text` cut around the piece letters of the moves it names, which are its
 * odd parts: "Good move. 23…Qb6" is ["Good move. 23…", "Q", "b6"]. A piece
 * letter leads a piece's move (the N of Nbd7) or follows a promotion's `=`.
 */
export function splitPieceLetters(text: string): string[] {
  const parts: string[] = [];
  let from = 0;
  for (const { 0: named, 4: san, index } of text.matchAll(MOVE_IN_TEXT)) {
    // A move holds at most one: castling and pawn moves have none.
    const piece = san.search(/[KQRBN]/);
    if (piece < 0) continue;
    // The SAN ends the match, after any move number.
    const at = index + named.length - san.length + piece;
    parts.push(text.slice(from, at), text[at]);
    from = at + 1;
  }
  parts.push(text.slice(from));
  return parts;
}
