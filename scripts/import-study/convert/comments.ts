/**
 * The comments the model converts, each with the facts about its position
 * that the model needs to draw only what is true there.
 */
import { makeFen } from 'chessops/fen';
import type { Color } from 'chessops/types';

import { SAN } from '@/game/notation';
import { numberedLine } from '@/game/replay';

import { boardFields, hash, type BoardFields } from '../board';
import type { ChapterNotes, MoveNote } from '../extract';
import { lineTo } from '../line';
import type { StudyIdea } from '../mistakes';
import { trapPosition, type StudyMove } from '../study';

/** One comment as the model reads it. */
export interface Comment extends BoardFields {
  /** Stable across imports and chapters: the same comment on the same move is converted once. */
  readonly id: string;
  readonly line: string;
  readonly move: string;
  readonly moved: Color;
  readonly toMove: Color;
  readonly check: boolean;
  readonly next: readonly string[];
  /** The study's words, with a fragment that starts with "..." joined to the comment before it. */
  readonly comment: string;
  readonly previousComment: string;
  readonly chapterSummary?: true;
  /** The side the study was written for, when it is not the learner's: its "you" is the opponent. */
  readonly writtenFor?: Color;
  /**
   * Where the trap the comment warns about starts, when the lesson books the
   * commented move (`StudyMove.trapStart`): the moves after it, numbered, the
   * last being the trap's first move, and the position before that move.
   */
  readonly trapStart?: { readonly moves: string; readonly fen: string };
  /** Ideas the importer already read from this comment without AI. */
  readonly extracted: readonly StudyIdea[];
  /** Only when asked again: the model's earlier note texts the checker refused as notation. */
  readonly refusedText?: readonly string[];
  /** Only when asked again: moves the comment marks as mistakes (`3.e3?`), in SAN, whose punishment no note draws. */
  readonly mistakes?: readonly string[];
  /** Only when asked again: the model's earlier note texts, cut with "…" at the word limit. */
  readonly cutText?: readonly string[];
}

/** A comment continuing the one before it ("...and the position stays level"), not a move like "...Nd7". */
const FRAGMENT = new RegExp(String.raw`^\.\.\.(?!\s*${SAN})`);

/** The comment behind `moveNote`, or undefined for a note with no comment (an evaluation glyph alone). */
export function noteComment(moveNote: MoveNote, chapter: ChapterNotes): Comment | undefined {
  const { move, source, note } = moveNote;
  if (!source.comment) return undefined;
  // extract.ts moves a chapter's summary comment to where its main line ends, so the
  // note sits on another move than its comment; the comment before it is from elsewhere.
  const summary = move !== source;
  const previous = summary ? '' : previousComment(source);
  const fragment = FRAGMENT.test(source.comment) && previous;
  const comment = fragment ? `${previous} ${source.comment}` : source.comment;
  const extracted = [
    ...(note.ideas ?? []),
    ...chapter.positionNotes
      .filter((other) => other.source === source)
      .flatMap((other) => other.note.ideas ?? []),
  ];
  const board = boardFields(move.before, move.after);
  const trapStart = summary ? undefined : trapStartOf(source);
  return {
    id: hash(`${board.fenBefore} ${move.uci} ${summary} ${comment}`),
    line: numberedLineTo(move),
    move: move.san,
    moved: move.before.turn,
    toMove: move.after.turn,
    check: move.after.isCheck(),
    ...board,
    next: move.children.map((child) => child.san),
    comment,
    previousComment: fragment ? '' : previous,
    ...(summary && { chapterSummary: true as const }),
    ...(chapter.writtenFor && { writtenFor: chapter.writtenFor }),
    ...(trapStart && { trapStart }),
    extracted,
  };
}

/** Where the trap `move`'s comment warns about starts, for the model (`Comment.trapStart`). */
function trapStartOf(move: StudyMove): Comment['trapStart'] {
  const pos = trapPosition(move);
  if (!pos || !move.trapStart) return undefined;
  return { moves: numberedLine(move.trapStart, move.ply + 1), fen: makeFen(pos.toSetup()) };
}

/** The nearest earlier comment on `move`'s line. */
function previousComment(move: StudyMove): string {
  for (let at = move.parent; at; at = at.parent) if (at.comment) return at.comment;
  return '';
}

/** The moves up to `move`, numbered: `1.e4 c6 2.d4`. */
function numberedLineTo(move: StudyMove): string {
  const moves = lineTo(move);
  return numberedLine(
    moves.map((at) => at.san),
    moves[0].ply,
  );
}
