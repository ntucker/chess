/**
 * The fixed formats of one chapter's comments, read without AI: the chapter
 * header, traps, plan lists, choice guides, evaluation glyphs, and move
 * sequences that exist only in comment text. Each comment becomes one note on
 * its move, and an idea about another position becomes a note on that one;
 * the AI step (later) rewrites the notes' text. A chapter header is the first
 * move's comment with an "Idea:" line (extra chapters put an "Extra:" line
 * before it).
 */
import type { Chess } from 'chessops/chess';
import type { Color } from 'chessops/types';

import { MOVE_END, MOVE_NUMBER, MOVE_START, SAN } from '@/game/notation';
import type { Evaluation, Uci } from '@/lesson/lesson';

import { choiceGuide, type Choice } from './choices';
import { lineTo, placeSequence, type Found, type Spot } from './line';
import { checkStudyIdea, type StudyIdea, type StudyNote } from './mistakes';
import { planLists } from './plans';
import { chapterMoves, type Chapter, type StudyMove } from './study';
import { direction, namedMoves, shorten, textVerdicts } from './text';
import { trapLines, watchOuts } from './traps';

export interface MoveNote {
  readonly move: StudyMove;
  readonly note: StudyNote;
  /** The move whose comment the note comes from. */
  readonly source: StudyMove;
}
export interface PositionNote {
  readonly pos: Chess;
  readonly note: StudyNote;
  /** The move whose comment the note comes from. */
  readonly source: StudyMove;
}
interface Branch {
  readonly spot: Spot;
  readonly ucis: readonly Uci[];
}
interface Rejected {
  readonly idea: StudyIdea;
  readonly why: string;
  readonly comment: string;
}

export interface ChapterNotes {
  /** Notes on a move, said once it is played. */
  readonly moveNotes: readonly MoveNote[];
  /** Notes on a position, said while it is on the board. */
  readonly positionNotes: readonly PositionNote[];
  /** Move sequences from comment text, to add to the guide. */
  readonly branches: readonly Branch[];
  readonly choices: readonly Choice[];
  /** Ideas the checker refused, with why: the study's errors, or ours. */
  readonly rejected: readonly Rejected[];
  /** Evaluation glyphs dropped because the comment's text says otherwise. */
  readonly contradicted: number;
  /** The length in plies of each run of comment moves dropped as a quoted game (`MAX_LINE_PLIES`). */
  readonly quotedGamePlies: readonly number[];
  /** The side the lesson teaches. */
  readonly learner: Color;
  /** `Chapter.writtenFor`: the comments' "you" is the learner's opponent. */
  readonly writtenFor?: Color;
}

const NAG_EVALUATIONS: Readonly<Record<number, Evaluation>> = {
  10: 'equal',
  11: 'equal',
  12: 'equal',
  14: 'whiteSlightly',
  15: 'blackSlightly',
  16: 'whiteClearly',
  17: 'blackClearly',
  18: 'whiteWinning',
  19: 'blackWinning',
};

/**
 * An evaluation glyph's words to the learner, who plays `learner`: "You are
 * winning.", never "White is winning.", since notes speak to the learner.
 */
export function evaluationText(value: Evaluation, learner: Color): string {
  const favors = direction(value);
  if (favors === 'equal') return 'The position is equal.';
  const [better, worse] = EDGE_WORDS[edgeOf(value)];
  return `You are ${favors === learner ? better : worse}.`;
}

type Edge = 'Slightly' | 'Clearly' | 'Winning';

/** How big an edge `value`, which favors a side, gives it. */
export const edgeOf = (value: Evaluation) => value.replace(/^(?:white|black)/, '') as Edge;

/** How an edge of each size reads for the side that has it, and for the other. */
export const EDGE_WORDS: Readonly<Record<Edge, readonly [string, string]>> = {
  Slightly: ['slightly better', 'slightly worse'],
  Clearly: ['clearly better', 'clearly worse'],
  Winning: ['winning', 'losing'],
};

/** Two or more moves in a row, the first numbered, `join` between each two. */
const sequence = (join: string) => {
  const move = String.raw`${SAN}[!?]*`;
  return new RegExp(
    String.raw`${MOVE_START}${MOVE_NUMBER}${move}(?:${join}(?:${MOVE_NUMBER})?${move}${MOVE_END})+`,
    'g',
  );
};

/**
 * Two or more moves in a row, the first numbered: `9...Qa5+ 10.Nc3 e6`, or
 * joined by an ellipsis: `7.Qxd4...Qxd4`. Each is a whole word, so prose
 * between two moves ends the run: "2...Nc6: because 2.Nc3" names no line
 * 2...Nc6 2.Nc3. The first number follows neither a word nor a dot, so the
 * tail of `Nxd4...Qxd4` is no run "4...Qxd4"; a run written straight after a
 * full stop ("good.2.Nc3 d5") is missed with it.
 */
const SEQUENCE = sequence(String.raw`(?:\s+|\s*\.\.\.\s*)`);

/**
 * Runs joined by spaces alone: the pieces of a SEQUENCE run whose ellipsis
 * can't be played. In `2.Nf3 Nc6...Bb5` it means "later" (reading Bb5 as
 * Black's fails), so the run keeps `2.Nf3 Nc6`.
 */
const SPACED = sequence(String.raw`\s+`);

/**
 * The most plies a comment's run of moves can have and still be a line to learn. Longer, it is a
 * game score quoted in full: one Wikibooks note plays a Bishop's Opening game out to a king and
 * pawn ending. The longest lines in today's studies run 22 plies; quoted games, 82 and more.
 */
const MAX_LINE_PLIES = 32;

export function extractChapter(chapter: Chapter, learner: Color): ChapterNotes {
  const { writtenFor } = chapter;
  // Whom the comments call "you".
  const reader = writtenFor ?? learner;
  const moveNotes: MoveNote[] = [];
  const positionNotes: PositionNote[] = [];
  const branches: Branch[] = [];
  const choices: Choice[] = [];
  const rejected: Rejected[] = [];
  let contradicted = 0;
  const quotedGamePlies: number[] = [];

  for (const move of chapterMoves(chapter)) {
    const { comment } = move;
    const header = move.ply === 1 ? readHeader(chapter, comment) : undefined;
    // A header is about the whole chapter: it goes where the chapter's main line ends, not on move 1.
    const target = header?.mainLineEnd ?? move;
    const traps = trapLines(move, learner);
    const evaluation = glyphEvaluation(move, learner, reader);
    if (evaluation === 'contradicted') contradicted++;
    const found: Found[] = [
      ...plans(chapter, move, header, learner),
      ...traps,
      ...(evaluation && evaluation !== 'contradicted' ? [evaluation] : []),
    ];
    const runs = sequences(move, learner);
    branches.push(...traps.map(({ spot, idea }) => ({ spot, ucis: idea.moves })), ...runs.lines);
    quotedGamePlies.push(...runs.quotedGamePlies);
    // A choice guide picks among the moves of the side it was written for.
    if (!writtenFor) choices.push(...choiceGuide(move, learner));

    const own: Found[] = [];
    for (const item of found) {
      const { spot, idea } = item;
      const why = checkStudyIdea(idea, spot.pos);
      if (why) rejected.push({ idea, why, comment });
      else if (spot.move === target) own.push(item);
      // An idea about another position (often the one before the commented move) is said there.
      else positionNotes.push({ pos: spot.pos, note: awayNote(item), source: move });
    }
    // Without a comment, an evaluation glyph's text is the note.
    const text = comment || own.find(({ idea }) => idea.type === 'evaluation')?.text;
    if (text)
      moveNotes.push({
        move: target,
        note: note(
          text,
          own.map(({ idea }) => idea),
        ),
        source: move,
      });
  }
  return {
    moveNotes,
    positionNotes,
    branches,
    choices,
    rejected,
    contradicted,
    quotedGamePlies,
    learner,
    ...(writtenFor && { writtenFor }),
  };
}

/** The plans `move`'s comment states; a chapter header's watch-outs count as plans of the chapter. */
function plans(
  chapter: Chapter,
  move: StudyMove,
  header: Header | undefined,
  learner: Color,
): Found[] {
  if (header)
    return [
      ...planLists(move, header.idea, learner, true),
      ...watchOuts(chapter, header.watchOut, learner),
    ];
  return move.comment ? planLists(move, move.comment, learner) : [];
}

/**
 * The sequences of two or more moves that `move`'s comment writes out, placed in the tree: the
 * lines to learn, and the length of each run too long to be one (`MAX_LINE_PLIES`).
 */
function sequences(move: StudyMove, learner: Color) {
  const place = (run: string) => placeSequence(move, namedMoves(run));
  const placed = (move.comment.match(SEQUENCE) ?? []).flatMap((run) => {
    const whole = place(run);
    return whole ? [whole] : (run.match(SPACED) ?? []).flatMap((part) => place(part) ?? []);
  });
  return {
    lines: placed.filter(
      ({ spot, ucis }) =>
        ucis.length >= 2 &&
        ucis.length <= MAX_LINE_PLIES &&
        (spot.move || !namesOtherOpening(ucis, move, learner)),
    ),
    quotedGamePlies: placed
      .filter(({ ucis }) => ucis.length > MAX_LINE_PLIES)
      .map(({ ucis }) => ucis.length),
  };
}

/**
 * Whether `ucis`, from the chapter's start, leaves the line to `move` at its
 * first move or at a move of the learner's: then it names another opening
 * ("the Open Game, 1.e4 e5" in a Caro-Kann chapter), not a line of this one,
 * while leaving at an opponent's later move is another move order ("1.e4 c6
 * 2.Nc3 d5 3.d4").
 */
function namesOtherOpening(ucis: readonly Uci[], move: StudyMove, learner: Color): boolean {
  const line = lineTo(move);
  const left = ucis.findIndex((uci, ply) => ply < line.length && uci !== line[ply].uci);
  return left === 0 || (left > 0 && line[left].before.turn === learner);
}

/** The note of an idea that lands away from its comment, with the study's words in `original`. */
function awayNote({ idea, text, original }: Found): StudyNote {
  return { text, ...(original && { original }), ideas: [idea] };
}

/**
 * A note on `source` (a comment, or an evaluation glyph's text): its first sentence
 * without a "Plan:" or "Trap:" label, since the note's ideas show its kind,
 * and the full wording in `original` when that differs.
 */
function note(source: string, ideas: readonly StudyIdea[]): StudyNote {
  const text = shorten(source).replace(/^(?:Plan|Trap):\s*/, '');
  return { text, ...(text !== source && { original: source }), ...(ideas.length > 0 && { ideas }) };
}

interface Header {
  readonly idea: string;
  readonly watchOut: string;
  /** The last move of the header's "Main line:" that the chapter's tree has. */
  readonly mainLineEnd?: StudyMove;
}

/** The rest of `comment`'s line that starts with `name:`, if it has one. */
const commentPart = (comment: string, name: string) =>
  comment.match(new RegExp(`^${name}:[ \\t]*(.*)$`, 'm'))?.[1];

/** The chapter header in `comment`, the first move's, if it has an "Idea:" line. */
function readHeader(chapter: Chapter, comment: string): Header | undefined {
  const idea = commentPart(comment, 'Idea');
  if (idea === undefined) return undefined;
  const part = (name: string) => commentPart(comment, name) ?? '';
  let mainLineEnd: StudyMove | undefined;
  let next = chapter.moves;
  for (const named of namedMoves(part('Main line'))) {
    const found = next.find((move) => move.san === named.san);
    if (!found) break;
    mainLineEnd = found;
    next = found.children;
  }
  return { idea, watchOut: part('Watch out'), mainLineEnd };
}

/**
 * The move's evaluation glyph, worded for `learner`, unless its comment
 * (whose "you" is `reader`) states verdicts and none agrees with the glyph:
 * then the text wins and the glyph is dropped.
 */
function glyphEvaluation(
  move: StudyMove,
  learner: Color,
  reader: Color,
): Found | 'contradicted' | undefined {
  const value = move.nags.map((nag) => NAG_EVALUATIONS[nag]).find(Boolean);
  if (!value) return undefined;
  const verdicts = textVerdicts(move.comment, reader);
  if (verdicts.size > 0 && !verdicts.has(direction(value))) return 'contradicted';
  return {
    spot: { move, pos: move.after },
    idea: { type: 'evaluation', value },
    text: evaluationText(value, learner),
  };
}
