/**
 * Marked mistakes (`LessonMove.mistake`) read from the guide tree: the line
 * each one starts (its stored `line`, else the guide's choice rule), and a
 * note's reference to one (`MistakeIdea`) as the trap the board draws and
 * plays back. The `Trap` is derived on demand, never stored: the marker and
 * the guide's moves are the one home of a trap's line.
 */
import { parseUci } from 'chessops/util';

import { type Color, keyTurn, opposite, positionKey, readPositionKey } from '@/game/replay';

import { cached } from './cache';
import type {
  Idea,
  Lesson,
  LessonMove,
  LessonPosition,
  Mistake,
  MistakeIdea,
  Note,
  PositionKey,
  Uci,
} from './lesson';
import { playsAsBook } from './lesson';
import { sameLine } from './openings';
import { guideMove, offGuide } from './select';
import { mostPlayedFirst } from './share';

/** A marked mistake's line, as the board draws and plays it back. */
export interface Trap {
  readonly type: 'trap';
  /** The marked move, then the guide's moves after it (`mistakeLine`). */
  readonly moves: readonly Uci[];
  readonly verdict?: Mistake['verdict'];
  /** The learner's side plays the mistake: a trap the learner can fall into, not an opportunity. */
  readonly learnerFalls: boolean;
}

/** How many of `moves` `line` plays from its move `from` on: "Nxe5 c6 Bc4" on a line that played "Nxe5 c6 Nf3" plays 2. */
export function followedMoves(moves: readonly Uci[], line: readonly Uci[], from: number): number {
  const missed = moves.findIndex((uci, step) => uci !== line[from + step]);
  return missed === -1 ? moves.length : missed;
}

/** What a note shown on the board draws: its ideas, with each mistake it names read as its trap. */
export type BoardIdea = Exclude<Idea, MistakeIdea> | Trap;

/** A note as the board shows it (`boardNote`). */
export type BoardNote = Note<BoardIdea>;

/**
 * The guide's moves at `key` that a line through it may play, in the file's
 * order: where the learner punishes, its book moves and an opened guide's
 * (`playsAsBook`), or off the book, where it has none, every move it doesn't
 * mark as a mistake; where the opponent punishes, every move it doesn't mark;
 * where the erring side is to move, every move.
 */
export function guideMoves(
  lesson: Lesson,
  key: PositionKey,
  punishing: Color,
): readonly LessonMove[] {
  const moves = lesson.positions[key]?.moves ?? [];
  const toMove = keyTurn(key);
  const booked = moves.filter(playsAsBook);
  return toMove !== punishing
    ? moves
    : toMove === lesson.side && booked.length > 0
      ? booked
      : moves.filter((move) => !move.mistake);
}

/**
 * `guideMoves` in the order a mistake's line picks from them: the opponent's
 * most played first over every band, moves without counts last, ties in the
 * file's order; the learner's in the file's order, since the learner can
 * play whichever move it learns. Act III picks the same way
 * (docs/plans/opportunities.md).
 * Example: past 5...Qc8, a move Black's guide doesn't book, 6.Qxd5? Qxc1#
 * follows the guide's 6...Qxc1#.
 */
export function guideOrder(
  lesson: Lesson,
  key: PositionKey,
  punishing: Color,
): readonly LessonMove[] {
  const moves = guideMoves(lesson, key, punishing);
  if (keyTurn(key) === lesson.side) return moves;
  // Array.sort is stable, so equal counts keep the file's order.
  return [...moves].sort(mostPlayedFirst);
}

/**
 * The line that `move`, a marked mistake at `key`, starts: the move, then
 * its stored line (`Mistake.line`), or else the guide's (`guideOrderLine`).
 * Example: a marked 5.e6? with only 5...fxe6 after it in the guide, and
 * nothing after that, starts the line 5.e6 fxe6.
 */
export function mistakeLine(lesson: Lesson, key: PositionKey, move: LessonMove): Uci[] {
  return move.mistake?.line
    ? [move.uci, ...move.mistake.line]
    : guideOrderLine(lesson, key, move.uci);
}

/**
 * The line a mark on `uci` at `key` starts by the guide's choice rule alone
 * (`guideOrder`), whatever line the mark stores: `uci`, then at each position
 * the first of the guide's moves there, ending where the guide has no move to
 * pick, before any illegal move (`uci` included, giving none; the checker
 * reports it), or once it comes back to a position it passed.
 */
function guideOrderLine(lesson: Lesson, key: PositionKey, uci: Uci): Uci[] {
  const pos = readPositionKey(key)!;
  const punishing = opposite(pos.turn);
  const line: Uci[] = [];
  const passed = new Set([key]);
  for (let next: Uci | undefined = uci; next !== undefined;) {
    const move = parseUci(next);
    if (!move || !pos.isLegal(move)) break;
    pos.play(move);
    line.push(next);
    const at = positionKey(pos);
    if (passed.has(at)) break;
    passed.add(at);
    next = guideOrder(lesson, at, punishing)[0]?.uci;
  }
  return line;
}

/** Whether `line`, from `key`, is the one the guide's choice rule gives, so a mark stores none. */
export const isGuideOrderLine = (lesson: Lesson, key: PositionKey, line: readonly Uci[]) =>
  sameLine(guideOrderLine(lesson, key, line[0]), line);

/** A mark's id: the position its move is played in, and the move. */
export const markId = (key: PositionKey, uci: Uci) => `${key} ${uci}`;

/** A marked mistake in the tree: the position it is played in, and the move. */
export interface MarkedMove {
  readonly key: PositionKey;
  readonly move: LessonMove & { readonly mistake: Mistake };
}

/** Every marked move of `lesson`, either side's, in the file's order. */
export const markedMoves = (lesson: Lesson): MarkedMove[] =>
  Object.entries(lesson.positions).flatMap(([key, { moves }]) =>
    moves.filter(isMarked).map((move) => ({ key, move })),
  );

/**
 * `lesson` with no trap at `key`: neither its set-up nor its marks there, so
 * whatever reads its opportunities finds only the others. Kept per lesson and
 * position; the lesson itself where it has none there.
 */
export function withoutTrapAt(lesson: Lesson, key: PositionKey): Lesson {
  const at = lesson.positions[key];
  if (!at || !(at.setup || at.moves.some(isMarked))) return lesson;
  return cached(untrapped, lesson, key, () => {
    const { setup: _setup, ...entry } = at;
    const moves = at.moves.map(({ mistake: _mistake, ...move }) => move);
    return { ...lesson, positions: { ...lesson.positions, [key]: { ...entry, moves } } };
  });
}
const untrapped = new WeakMap<Lesson, Map<PositionKey, Lesson>>();

const isMarked = (move: LessonMove): move is MarkedMove['move'] => move.mistake !== undefined;

/**
 * The trap a note's reference names: `uci`, the guide's move at `key`, and its
 * line. A walk's note naming a mark the walk drops reads it from the lesson
 * the walk was cut from (`Lesson.walk`); a mark the walk plays keeps the
 * walk's line, the one its run plays and holds the note for.
 */
function trapAt(shown: Lesson, key: PositionKey, uci: Uci): Trap {
  const lesson = guideMove(shown, key, uci)?.mistake ? shown : (shown.walk?.of ?? shown);
  let byKey = traps.get(lesson);
  if (!byKey) traps.set(lesson, (byKey = new Map()));
  const id = markId(key, uci);
  let trap = byKey.get(id);
  if (!trap) {
    // checkLesson proves the reference names a marked guide move here.
    const move = guideMove(lesson, key, uci);
    if (!move?.mistake) throw new Error(`No marked guide move ${uci} at ${key}`);
    trap = {
      type: 'trap',
      moves: mistakeLine(lesson, key, move),
      ...(move.mistake.verdict && { verdict: move.mistake.verdict }),
      learnerFalls: readPositionKey(key)!.turn === lesson.side,
    };
    byKey.set(id, trap);
  }
  return trap;
}

/** `trapAt` answers by lesson: a lesson never changes, and the screen asks on every render. */
const traps = new WeakMap<Lesson, Map<string, Trap>>();

/**
 * `note`, checked at `at` (its position, or the position after its move), as
 * the board shows it: each mistake it names read as that mistake's trap.
 * The same object every time, so the screen can tell notes apart by identity;
 * a note that names none is itself.
 */
export function boardNote(lesson: Lesson, note: Note, at: PositionKey): BoardNote {
  if (!note.ideas?.some(({ type }) => type === 'mistake')) return note as BoardNote;
  let byNote = boardNotes.get(lesson);
  if (!byNote) boardNotes.set(lesson, (byNote = new WeakMap()));
  let shown = byNote.get(note);
  if (!shown) {
    const ideas = note.ideas.map((idea) =>
      idea.type === 'mistake' ? trapAt(lesson, at, idea.move) : idea,
    );
    byNote.set(note, (shown = { ...note, ideas }));
  }
  return shown;
}

/** `boardNote` answers by lesson and note: a note sits in one place, so it has one `at`. */
const boardNotes = new WeakMap<Lesson, WeakMap<Note, BoardNote>>();

/**
 * `after` with each mark's line as `before` has it, which a change to the
 * tree's counts (popularity) would otherwise move where the line is the
 * guide's choice. Example: a mark whose line followed the only reply then
 * counted keeps it, stored, once another reply turns out more played.
 */
export function keepMistakeLines(before: Lesson, after: Lesson): Lesson {
  return withLinesOf(after, before);
}

/**
 * `lesson` with each mark's line, as `intended` (the same marks on another
 * tree) reads it, stored only where the guide's choice rule doesn't give it.
 */
export function withLinesOf(lesson: Lesson, intended: Lesson): Lesson {
  return {
    ...lesson,
    positions: mapMoves(lesson, (move, key) =>
      move.mistake ? fitLine(lesson, key, move, mistakeLine(intended, key, move)) : move,
    ),
  };
}

/**
 * `lesson`, cut from another (`guideWalk`) so that it may lack moves of its marks'
 * stored lines, with each such line cut to the moves it plays. A line needs an
 * answer to the mark, or the mark cues nothing: where `lesson` lacks the stored
 * one, the guide's choice rule gives the line, and where nothing answers the
 * mark, the stored line stays whole.
 */
export function withPlayedLines(lesson: Lesson): Lesson {
  return {
    ...lesson,
    positions: mapMoves(lesson, (move, key) => {
      if (!move.mistake?.line) return move;
      const stored = mistakeLine(lesson, key, move);
      const played = offGuide(lesson, readPositionKey(key)!, stored);
      if (played === undefined) return move;
      const line = played > 1 ? stored.slice(0, played) : guideOrderLine(lesson, key, move.uci);
      return line.length > 1 ? fitLine(lesson, key, move, line) : move;
    }),
  };
}

/**
 * `move`, a mark at `key` whose line is `line`, with that line stored only
 * where the guide's choice rule doesn't give it.
 */
function fitLine(
  lesson: Lesson,
  key: PositionKey,
  move: LessonMove,
  line: readonly Uci[],
): LessonMove {
  if (!move.mistake) return move;
  const { line: _line, ...mark } = move.mistake;
  return {
    ...move,
    mistake: isGuideOrderLine(lesson, key, line) ? mark : { ...mark, line: line.slice(1) },
  };
}

/** `lesson`'s positions with each move as `edit` makes it. */
export function mapMoves(
  lesson: Lesson,
  edit: (move: LessonMove, key: PositionKey) => LessonMove,
): Record<PositionKey, LessonPosition> {
  return Object.fromEntries(
    Object.entries(lesson.positions).map(([key, entry]) => [
      key,
      { ...entry, moves: entry.moves.map((move) => edit(move, key)) },
    ]),
  );
}
