/**
 * Which moves a note gives away: those it names in its text or draws, and
 * those the learner's side plays next, which Practice tests. Practice holds
 * a note naming one of them until it no longer does (src/lesson/guidance.ts).
 * Moves are compared by UCI alone: a note that names the move from another
 * position, deeper in a line, still names it.
 */
import type { SquareName } from 'chessops/types';
import { makeSquare, parseUci } from 'chessops/util';

import { keyTurn, lastStep, readPositionKey } from '@/game/replay';

import { cached } from './cache';
import { type GuidePages, playsAsBook, type PositionKey, type Uci } from './lesson';
import { noteParts } from './mentions';
import type { BoardIdea, BoardNote } from './mistakes';
import type { NotePlace } from './view';

/** What a note names, which Practice compares with the learner's next moves (`NextMoves`). */
export interface Names {
  /** The moves it names or draws, either side's. */
  readonly moves: ReadonlySet<Uci>;
  /** The squares its text names, which name a pawn move there ("just keep playing d5"). */
  readonly squares: ReadonlySet<SquareName>;
}

/** What the learner's side plays next, which Practice tests. */
export interface NextMoves {
  readonly moves: ReadonlySet<Uci>;
  /** The squares those of them that move a pawn go to. */
  readonly pawnsTo: ReadonlySet<SquareName>;
}

/**
 * What `shown` names: a move its text names where the idea card shows it as
 * one (`noteParts`), every move its ideas draw as an arrow, and the squares
 * its text names as a move's ("just keep playing d5", not "the d5 pawn").
 * Example: the Anti-Sicilian's note "you win on the spot with a bishop
 * sacrifice" that draws Bxh7+ names Bxh7+.
 */
export const namedMoves = (shown: NotePlace): Names =>
  cached(namedIn(shown.lesson), shown.note, `${shown.after}|${shown.before ?? ''}`, () => {
    const parts = noteParts(shown);
    // A square in a list ("h6 and g5", "Nc3 and e4") is a move where the list's first is.
    const squares: SquareName[] = [];
    let listed = false;
    parts.forEach((part, n) => {
      if (typeof part === 'string') return;
      const words = parts[n - 1];
      const before = typeof words === 'string' ? words : '';
      const movedTo =
        part.kind === 'square' && (MOVE_WORDS.test(before) || (listed && LISTED.test(before)));
      if (movedTo) squares.push(...part.lit);
      listed = movedTo || part.kind === 'move';
    });
    return {
      moves: new Set([
        ...parts.flatMap((part) =>
          typeof part !== 'string' && part.kind === 'move' ? [part.uci] : [],
        ),
        ...(shown.note.ideas ?? []).flatMap(ideaMoves),
      ]),
      squares: new Set(squares),
    };
  });

/** Words just before a square that make it a pawn move's: "keep playing d5", "strike with c5". */
const MOVE_WORDS =
  /\b(?:play|plays|playing|push|pushing|prepare|prepares|preparing|try|tries|advance|advances|with|then|next|break|answer|meet|after)\s*$/i;

/** The words between two squares of one list: "h6 and g5", "d5 or g6", "a4, b4". */
const LISTED = /^\s*(?:,\s*)?(?:and|or)?\s*$/i;

/**
 * `namedMoves`'s values for `lesson`'s notes. Keyed by the lesson too: a
 * mention is placed by its guide (`noteParts`), and saved set-ups make a new
 * lesson on the same notes.
 */
function namedIn(lesson: GuidePages): WeakMap<BoardNote, Map<string, Names>> {
  let byNote = named.get(lesson);
  if (!byNote) named.set(lesson, (byNote = new WeakMap()));
  return byNote;
}

const named = new WeakMap<GuidePages, WeakMap<BoardNote, Map<string, Names>>>();

/**
 * The moves `idea` draws as arrows, as `ideaDrawings` (src/lesson/drawings.ts)
 * draws them; what only plays back isn't drawn. named.test.ts holds the two
 * together.
 */
export function ideaMoves(idea: BoardIdea): readonly Uci[] {
  switch (idea.type) {
    case 'line':
      return idea.moves.slice(0, 1);
    case 'trap':
      // The tempting move and the reply that punishes it.
      return idea.moves.slice(0, 2);
    case 'threat':
      return idea.answer ? [idea.move, idea.answer] : [idea.move];
    case 'plan':
      return idea.routes.map(({ from, to }) => from + to);
    case 'purpose':
      return idea.targets.map((target) => idea.from + target);
    case 'structure':
      return idea.features.flatMap((feature) =>
        feature.kind === 'pawnBreak' ? [feature.move] : [],
      );
    case 'pressure':
    case 'imbalance':
    case 'evaluation':
      return [];
  }
}

/**
 * The moves the learner's side plays next from `key` that Practice tests:
 * the guide's book moves (`playsAsBook`) there, or, with the other side to
 * move, after each of its guide moves. Example: after the Anti-Sicilian's
 * 1.e4 c5 2.Nf3 d6 3.Bc4, Bxf7+ is among them, the answer to 3...Bg4.
 */
export const nextMoves = (lesson: GuidePages, key: PositionKey): NextMoves =>
  cached(nexts, lesson, key, () => {
    const moves = new Set<Uci>();
    const pawnsTo = new Set<SquareName>();
    for (const { at, moves: booked } of nextPlays(lesson, key)) {
      const board = readPositionKey(at)?.board;
      for (const uci of booked) {
        moves.add(uci);
        const move = parseUci(uci);
        if (move && 'from' in move && board?.get(move.from)?.role === 'pawn')
          pawnsTo.add(makeSquare(move.to));
      }
    }
    return { moves, pawnsTo };
  });

/** Each position the learner's side plays next in from `key`, with its book moves there. */
function nextPlays(lesson: GuidePages, key: PositionKey): { at: PositionKey; moves: Uci[] }[] {
  const booked = (at: PositionKey) => ({
    at,
    moves: (lesson.positions[at]?.moves ?? []).filter(playsAsBook).map(({ uci }) => uci),
  });
  if (keyTurn(key) === lesson.side) return [booked(key)];
  const pos = readPositionKey(key);
  if (!pos) return [];
  const replies = lesson.positions[key]?.moves ?? [];
  return replies.map(({ uci }) => booked(lastStep([uci], pos.clone()).key));
}

const nexts = new WeakMap<GuidePages, Map<PositionKey, NextMoves>>();

/** Whether `names` names one of `next`: one of its moves, or a pawn move to one of its squares. */
export function namesAny(names: Names, next: NextMoves): boolean {
  for (const uci of names.moves) if (next.moves.has(uci)) return true;
  for (const square of names.squares) if (next.pawnsTo.has(square)) return true;
  return false;
}
