import { pawnAttacks } from 'chessops/attacks';
import type { Board } from 'chessops/board';
import { castlingSide, Chess } from 'chessops/chess';
import { chessgroundDests, chessgroundMove } from 'chessops/compat';
import { makeCastlingFen, makeFen, parseBoardFen, parseFen } from 'chessops/fen';
import { makeSanAndPlay, parseSan } from 'chessops/san';
import { SquareSet } from 'chessops/squareSet';
import {
  type Color,
  type Move,
  type NormalMove,
  type Piece,
  type Role,
  ROLES,
  type Square,
  type SquareName,
} from 'chessops/types';
import { kingCastlesTo, makeUci, opposite, parseSquare, parseUci, roleToChar } from 'chessops/util';

export { COLORS, type Color } from 'chessops/types';
export { opposite } from 'chessops/util';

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

export const colorName = (color: Color) => (color === 'white' ? 'White' : 'Black');

/**
 * `san` numbered as the move played at `ply` (1 is White's first move):
 * `2.e5`, or for Black `1...c6`, with `blackMark` in place of the dots if given.
 */
export function numberedMove(san: string, ply: number, blackMark = '...'): string {
  return `${Math.ceil(ply / 2)}${ply % 2 === 1 ? '.' : blackMark}${san}`;
}

/** The move on the board as the stepper names it, "12…Nc6" (`ply` moves in), or "Start" before any. */
export const shownMove = (san: string | undefined, ply: number) =>
  san ? numberedMove(san, ply, '…') : 'Start';

/** `sans` numbered, the first played at `firstPly` (1 is White's first move): `1.e4 c6 2.d4`, or `2...d5 3.e5`. */
export function numberedLine(sans: readonly string[], firstPly = 1): string {
  return numberedSans(sans, firstPly).join(' ');
}

/**
 * Each of `sans` as `numberedLine` writes it: White's moves and the first
 * numbered, `blackMark` in place of the first Black move's dots if given.
 */
export function numberedSans(sans: readonly string[], firstPly = 1, blackMark = '...'): string[] {
  return sans.map((san, i) => {
    const ply = firstPly + i;
    return ply % 2 === 1 || i === 0 ? numberedMove(san, ply, blackMark) : san;
  });
}

/** One position in a game, as the move list shows it. */
export interface Ply {
  readonly fen: string;
  readonly turn: Color;
  /** The move that led here: absent for the starting position. */
  readonly move?: {
    readonly uci: string;
    readonly san: string;
    readonly from: SquareName;
    readonly to: SquareName;
    /** The piece it took, as it stood (a promoted pawn as what it became), if any. */
    readonly captured?: TakenRole;
  };
  /** How many times this position has occurred so far, counting this time. */
  readonly repetitions: number;
}

/** A ply with what the board needs to show it (see `analyze`). */
export interface Position extends Ply {
  /** Legal moves by origin square; empty once the game is over. */
  readonly dests: Record<string, string[]>;
  readonly check: boolean;
  readonly result?: GameResult;
}

/** What drew a game. */
export type DrawReason =
  'stalemate' | 'insufficient material' | 'threefold repetition' | 'fifty-move rule';

/** How a game ended: a mate has a winner, and a draw has none. */
export type GameResult =
  | { readonly reason: 'checkmate'; readonly winner: Color }
  | { readonly reason: DrawReason; readonly winner?: undefined };

/**
 * `pos` as a FEN without the move counters (placement, turn, castling, and
 * en passant only when a capture there is legal): equal for the same position
 * however it was reached, so it counts repetitions and keys lessons.
 */
export function positionKey(pos: Chess): string {
  // Walking a big lesson keys every guide move, and without a JIT (Hermes)
  // makeFen(pos.toSetup()) took 3.5x as long as this for those moves: its
  // board FEN asks each square for its piece, toSetup copies the board, and it
  // searches the en passant capture's legality, which only a pawn attacking
  // the square needs.
  const ep = pos.epSquare;
  if (
    ep !== undefined &&
    pawnAttacks(opposite(pos.turn), ep).intersects(pos.board.pieces(pos.turn, 'pawn'))
  ) {
    return makeFen(pos.toSetup(), { epd: true });
  }
  return `${boardFen(pos.board)} ${pos.turn[0]} ${makeCastlingFen(pos.board, pos.castles.castlingRights)} -`;
}

/**
 * `makeFen(pos.toSetup())` from `pos`'s `positionKey`: the key with the move
 * counters, clamped as toSetup clamps them.
 */
function fenFromKey(key: string, pos: Chess): string {
  return `${key} ${Math.min(pos.halfmoves, 150)} ${Math.max(1, Math.min(pos.fullmoves, 9999))}`;
}

/** Each role with its FEN letter, Black's then White's. */
const LETTERS = ROLES.map(
  (role) => [role, roleToChar(role), roleToChar(role).toUpperCase()] as const,
);

/** `makeBoardFen(board)`, read from each role's squares rather than every square's piece. */
function boardFen(board: Board): string {
  const letters = new Array<string>(64).fill('');
  // A SquareSet holds squares 0–31 in `lo` and 32–63 in `hi`.
  for (const [role, black, white] of LETTERS) {
    placeLetters(letters, 0, board[role].lo, board.white.lo, black, white);
    placeLetters(letters, 32, board[role].hi, board.white.hi, black, white);
  }
  let fen = '';
  for (let rank = 7; rank >= 0; rank--) {
    let empty = 0;
    for (let square = rank * 8; square < rank * 8 + 8; square++) {
      const letter = letters[square];
      if (!letter) empty++;
      else {
        if (empty) fen += empty;
        empty = 0;
        fen += letter;
      }
    }
    if (empty) fen += empty;
    if (rank) fen += '/';
  }
  return fen;
}

/** Writes a role's letter on each of the 32 squares from `first` that `bits` holds, White's where `whites` does. */
function placeLetters(
  letters: string[],
  first: number,
  bits: number,
  whites: number,
  black: string,
  white: string,
) {
  for (let left = bits; left !== 0; left &= left - 1) {
    const bit = 31 - Math.clz32(left & -left);
    letters[first + bit] = (whites >>> bit) & 1 ? white : black;
  }
}

/** Whose move it is at `key` (see `positionKey`), read from its turn field alone, without parsing the position. */
export const keyTurn = (key: string): Color => (key.split(' ', 2)[1] === 'b' ? 'black' : 'white');

/** `pos` after `move`, legal there, leaving `pos` as it was. */
export function afterMove(pos: Chess, move: Move): Chess {
  const after = pos.clone();
  after.play(move);
  return after;
}

/** A copy of `pos` with `color` to move, as if the other side passed. */
export function withTurn(pos: Chess, color: Color): Chess {
  const copy = pos.clone();
  if (copy.turn !== color) {
    copy.turn = color;
    copy.epSquare = undefined;
  }
  return copy;
}

/** The position `fen` describes, or undefined if it is not a legal position. */
export function parsePosition(fen: string): Chess | undefined {
  const setup = parseFen(fen);
  if (setup.isErr) return undefined;
  const pos = Chess.fromSetup(setup.value);
  return pos.isOk ? pos.value : undefined;
}

/** The position `key` (see `positionKey`) stands for, or undefined if it is not a position key. */
export function parsePositionKey(key: string): Chess | undefined {
  const pos = readPositionKey(key);
  return pos && positionKey(pos) === key ? pos : undefined;
}

/**
 * The position a key stands for, without checking that `positionKey` writes
 * it back the same: for keys already checked, such as a shipped lesson's.
 */
export const readPositionKey = (key: string) => parsePosition(`${key} 0 1`);

/** The board of the position a key stands for: cheaper than `readPositionKey`, which also sets up the rest. */
export const readBoardKey = (key: string): Board => parseBoardFen(key.split(' ', 1)[0]).unwrap();

/** `uci` written as the scoresheet would, played at `key` (`readPositionKey`): "Nxe4". */
export const sanAt = (key: string, uci: string) => playMove(readPositionKey(key)!, uci)!.san;

/** A position reached while playing a line (see `playLine`). */
export interface Step {
  /** The position. Every step shares one object, so read it before the next. */
  readonly pos: Chess;
  /** The position's key (see `positionKey`). */
  readonly key: string;
  /** How many times this position has occurred so far, counting this time. */
  readonly repetitions: number;
  /** The move that led here: absent for the starting position. */
  readonly move?: Ply['move'];
}

/**
 * Plays `line` (UCI moves) from `pos` (the starting position unless given,
 * and played on in place), yielding it and then the position after each move.
 * Stops early at the first move that isn't legal.
 */
export function* playLine(line: readonly string[], pos = Chess.default()): Generator<Step> {
  const seen = new Map<string, number>();
  const step = (move?: Ply['move']): Step => {
    const key = positionKey(pos);
    const repetitions = (seen.get(key) ?? 0) + 1;
    seen.set(key, repetitions);
    return { pos, key, repetitions, move };
  };

  yield step();
  for (const uci of line) {
    const move = playMove(pos, uci);
    if (!move) return;
    yield step(move);
  }
}

/** `line`'s moves in SAN from `pos`, up to the first illegal one, leaving `pos` as it was. */
export const lineSans = (line: readonly string[], pos?: Chess): string[] =>
  Array.from(playLine(line, pos?.clone()), ({ move }) => move?.san).filter(
    (san): san is string => san !== undefined,
  );

/** `moves` from the start, numbered from the one after `from` on: `1.e4 c6`, or `3...dxe4 4.Nxe4`. */
export function lineText(moves: readonly string[], from: number): string {
  return numberedLine(lineSans(moves).slice(from), from + 1);
}

/**
 * Plays `uci` on `pos` and describes it as a ply records it, or returns
 * undefined, playing nothing, if it isn't legal there.
 */
export function playMove(pos: Chess, uci: string): Ply['move'] {
  const move = parseUci(uci);
  if (!move || !pos.isLegal(move)) return undefined;
  const [from, to] = chessgroundMove(move);
  const captured = 'from' in move ? takenRole(pos, move) : undefined;
  const san = makeSanAndPlay(pos, move);
  return { uci, san, from, to, captured };
}

/**
 * Every position of `line` from `start` (the starting position unless
 * given), so that index `n` is the position after `n` moves. Stops early at
 * the first move that isn't legal.
 */
export function replay(line: readonly string[], start?: Chess): Ply[] {
  return Array.from(playLine(line, start?.clone()), ({ pos, key, repetitions, move }) => ({
    fen: fenFromKey(key, pos),
    turn: pos.turn,
    move,
    repetitions,
  }));
}

/** Adds the legal moves, check and result, which cost a move search each. */
export function analyze(ply: Ply): Position {
  const pos = Chess.fromSetup(parseFen(ply.fen).unwrap()).unwrap();
  const result = gameResult(pos, ply.repetitions);
  return {
    ...ply,
    dests: result ? {} : Object.fromEntries(chessgroundDests(pos)),
    check: pos.isCheck(),
    result,
  };
}

/** How the game stands over at `pos`, seen `repetitions` times in it; undefined while it goes on. */
export function gameResult(pos: Chess, repetitions: number): GameResult | undefined {
  if (pos.isCheckmate()) return { winner: opposite(pos.turn), reason: 'checkmate' };
  if (pos.isStalemate()) return { reason: 'stalemate' };
  if (pos.isInsufficientMaterial()) return { reason: 'insufficient material' };
  if (repetitions >= 3) return { reason: 'threefold repetition' };
  if (pos.halfmoves >= 100) return { reason: 'fifty-move rule' };
  return undefined;
}

/** The position (FEN) after playing `uci` from `fen`, if it's legal there. */
export function fenAfter(fen: string, uci: string): string | undefined {
  const pos = parsePosition(fen);
  return pos && playMove(pos, uci) ? makeFen(pos.toSetup()) : undefined;
}

/** The position after `line`, ready for the board. */
export function lastPosition(line: readonly string[]): Position {
  const plies = replay(line);
  return analyze(plies[plies.length - 1]);
}

/**
 * How many moves are legal in the position after `line`, as an engine counts
 * them: a pawn's promotion is four moves, one for each piece.
 */
export function legalMoveCount(line: readonly string[]): number {
  let last: Chess | undefined;
  for (const { pos } of playLine(line)) last = pos;
  return legalMoves(last!).length;
}

/**
 * `pos` after `line`, played on in place without checking each move's
 * legality or writing its SAN: for lines the checker passed or the app's own
 * walk played, where those cost most of a big lesson's walk without a JIT (Hermes).
 */
export function playUnchecked(pos: Chess, ...line: readonly string[]): Chess {
  for (const uci of line) pos.play(parseUci(uci)!);
  return pos;
}

/**
 * The key of the position after `line` and the move that reached it, without
 * the rest of the line's steps; from `pos`, played on in place, as `playLine`.
 */
export function lastStep(line: readonly string[], pos?: Chess): Pick<Step, 'key' | 'move'> {
  let last: Pick<Step, 'key' | 'move'> | undefined;
  // Each step is one object, changed by the next: keep what it holds now.
  for (const { key, move } of playLine(line, pos)) last = { key, move };
  return last!;
}

/** `legalMoveCount` of the position `fen`, without replaying the moves to it. */
export const legalMoveCountAt = (fen: string) => legalMoves(parsePosition(fen)!).length;

/** `legalMoveCountAt` of each of `plies`' positions. */
export const legalMoveCounts = (plies: readonly Ply[]) =>
  plies.map(({ fen }) => legalMoveCountAt(fen));

const PROMOTIONS = ['queen', 'rook', 'bishop', 'knight'] as const;

/**
 * Every legal move in `pos`, a pawn reaching the last rank once per piece it
 * may become, castling as the king taking its rook (`e1h1`).
 */
export function legalMoves(pos: Chess): NormalMove[] {
  return [...pos.allDests()].flatMap(([from, dests]) =>
    [...dests].flatMap((to) =>
      pos.board.pawn.has(from) && SquareSet.backranks().has(to)
        ? PROMOTIONS.map((promotion) => ({ from, to, promotion }))
        : [{ from, to }],
    ),
  );
}

/**
 * `uci` as a line records it, or undefined if it isn't legal in `fen`.
 * Castling is written as the king's two-square move (`e1g1`), whether it
 * comes that way or as the king taking its rook (`e1h1`), as Maia and a king
 * dragged onto its rook write it.
 */
export function lineMove(fen: string, uci: string): string | undefined {
  return recordedMove(Chess.fromSetup(parseFen(fen).unwrap()).unwrap(), uci);
}

/** `san` in `pos` as UCI, castling as the game records it (`recordedMove`), if legal. */
export function sanToUci(pos: Chess, san: string): string | undefined {
  const move = parseSan(pos, san);
  return move && recordedMove(pos, makeUci(move));
}

/** A variation that holds no other: removed again and again until none is left. */
const INNERMOST_VARIATION = /\([^()]*\)/g;

/**
 * The main line's words of PGN movetext, as typed or pasted: tag pairs,
 * comments, variations, NAGs, move numbers ("1.e4", "1...e5", "...e5"),
 * annotations ("!?") and the result left out.
 */
function movetextWords(text: string): string[] {
  let movetext = text.replace(/\[[^\]]*\]|\{[^}]*\}|;[^\n]*|\$\d+/g, ' ');
  while (movetext.match(INNERMOST_VARIATION)) movetext = movetext.replace(INNERMOST_VARIATION, ' ');
  return movetext
    .split(/\s+/)
    .map((word) => word.replace(/^\d*\.+/, '').replace(/[!?]+$/, ''))
    .filter((word) => word && !/^(?:1-0|0-1|1\/2-1\/2|\*)$/.test(word));
}

/**
 * Typed or pasted move text as UCI moves from `start` (the starting position
 * unless given; left as it was): the main line's words (`movetextWords`),
 * each a move in SAN or UCI. Any other word throws, naming it, so a typo
 * never quietly cuts the line short.
 */
export function parseMoves(text: string, start = Chess.default()): string[] {
  const pos = start.clone();
  return movetextWords(text).map((word) => {
    const uci = sanToUci(pos, word) ?? recordedMove(pos, word);
    if (!uci) throw new Error(`Not a legal move here: ${word} (in "${text}")`);
    playMove(pos, uci);
    return uci;
  });
}

/** `lineMove` for a position already parsed. */
export function recordedMove(pos: Chess, uci: string): string | undefined {
  const move = parseUci(uci);
  if (!move || !pos.isLegal(move)) return undefined;
  const side = castlingSide(pos, move);
  if (!side || !('from' in move)) return uci;
  return makeUci({ from: move.from, to: kingCastlesTo(pos.turn, side) });
}

/** A piece a move can take, as material counts it: any but a king. */
export type TakenRole = Exclude<Role, 'king'>;

/**
 * The piece `move`, legal in `pos`, takes: on its square, or a pawn en passant.
 * A king taking its own rook, as castling may be written, takes nothing.
 */
export function takenRole(pos: Chess, move: NormalMove): TakenRole | undefined {
  const square = takenSquare(pos, move);
  return square === undefined ? undefined : (pos.board.get(square)!.role as TakenRole);
}

/**
 * Where the piece `move`, legal in `pos`, takes stands: on its landing square,
 * or behind it en passant. Always the opponent's piece, never a king; none for
 * a move that takes nothing.
 */
export function takenSquare(pos: Chess, { from, to }: NormalMove): Square | undefined {
  if (pos.board.get(from)?.role === 'pawn' && to === pos.epSquare)
    return to + (pos.turn === 'white' ? -8 : 8);
  const piece = pos.board.get(to);
  return piece?.color === opposite(pos.turn) && piece.role !== 'king' ? to : undefined;
}

/**
 * The moves the side that played `move`, from `before` to `after`, had in its place, for a board
 * showing `after`: keyed by where each piece stands there, the one that moved by its new square
 * (`move.to`). Each piece's targets are where it could have gone from `before` instead, not moves
 * from where it stands now: after 2.Nf3, the knight on f3 has e2 and h3 (2.Ne2, 2.Nh3). A piece
 * that moved along with it (a castling rook) has none; none goes onto a square the side's own
 * pieces hold in `after`, which the board couldn't show (after 2.Nf3, the queen has no f3), nor
 * plays `move` itself (after O-O, the king has no h1). `placeDrop` plays a drop on them.
 */
export function placeDests(
  before: string,
  after: string,
  move: { readonly uci: string; readonly from: string; readonly to: string },
): Record<string, string[]> {
  const pos = parsePosition(before)!;
  const now = readBoardKey(after);
  const notOwn = (square: string) => now.get(parseSquare(square)!)?.color !== pos.turn;
  return Object.fromEntries(
    [...chessgroundDests(pos)].flatMap(([from, dests]) => {
      const was = pos.board.get(parseSquare(from));
      const is = now.get(parseSquare(from));
      const stands = from === move.from || (is?.role === was?.role && is?.color === was?.color);
      // The moved piece's target that plays the move again (castling as the king takes its rook).
      const again = (dest: string) =>
        from === move.from && recordedMove(pos, from + dest)?.slice(0, 4) === move.uci.slice(0, 4);
      const to = dests.filter((dest) => notOwn(dest) && !again(dest));
      return stands && to.length ? [[from === move.from ? move.to : from, to]] : [];
    }),
  );
}

/** The move a drop from `from` to `to` on `placeDests`' squares plays from `before`, if legal. */
export const placeDrop = (
  before: string,
  move: { readonly from: string; readonly to: string },
  from: string,
  to: string,
) => dropMove(before, from === move.to ? move.from : from, to);

/** The piece on `square` (a name like `e4`) in `fen`, if any. */
export function pieceAt(fen: string, square: string): Piece | undefined {
  const index = parseSquare(square);
  return index === undefined ? undefined : parseFen(fen).unwrap().board.get(index);
}

/** The UCI for a move between two squares, promoting pawns to queens. */
export function toUci(ply: Ply, from: string, to: string): string {
  return promotingUci(ply.fen, from, to);
}

/**
 * The move a piece dropped from `from` onto `to` plays in `fen`, as a line
 * records it (`lineMove`), or undefined if it isn't legal. A pawn promotes
 * to a queen, and a king dropped on its rook castles: `e1h1` is `e1g1`.
 */
export function dropMove(fen: string, from: string, to: string): string | undefined {
  return lineMove(fen, promotingUci(fen, from, to));
}

function promotingUci(fen: string, from: string, to: string): string {
  const piece = pieceAt(fen, from);
  const promotes = piece?.role === 'pawn' && (to[1] === '8' || to[1] === '1');
  return `${from}${to}${promotes ? 'q' : ''}`;
}
