/**
 * One comment's answer turned into lesson notes: moves replayed from SAN to
 * UCI, the rules the checker can't know applied, and every idea the checker
 * refuses dropped, so the comment's idea stays in the note's text.
 */
import type { Chess } from 'chessops/chess';
import type { Color } from 'chessops/types';
import { opposite } from 'chessops/util';
import { isDeepStrictEqual } from 'node:util';

import { sanToUci, withTurn } from '@/game/replay';
import {
  MAX_NOTE_WORDS,
  type AiModel,
  type AiWriter,
  type StructureFeature,
  type Uci,
} from '@/lesson/lesson';

import { checkStudyIdea, type StudyIdea, type StudyNote } from '../mistakes';
import { played } from '../lessonWalk';
import { condemnedMoves, direction, nextMoves, NUMBER_SLACK, shorten } from '../text';
import {
  writerOf,
  type Answer,
  type AnswerFeature,
  type AnswerIdea,
  type NoteAbout,
} from './answer';
import type { Comment } from './comments';

export interface Converted {
  /** Notes on the commented move. */
  readonly move: readonly StudyNote[];
  /** Notes on the position before it. */
  readonly before: readonly StudyNote[];
  /** Notes on the position where the comment's trap starts (`Comment.trapStart`). */
  readonly trap: readonly StudyNote[];
  /** Ideas the model wrote that the lesson keeps. */
  readonly kept: number;
  readonly rejected: readonly { readonly idea: AnswerIdea; readonly why: string }[];
  /** Note texts cut mid-sentence at the word limit, as cut: the model's, or the comment's where it wrote no note on the move. */
  readonly cut: readonly string[];
}

/** Every note in `result`, on the move, before it and where its trap starts. */
export const notesOf = (result: Converted): readonly StudyNote[] => [
  ...result.move,
  ...result.before,
  ...result.trap,
];

/**
 * `answer` for `comment` as notes credited to who wrote it (`asked`, unless the answer says otherwise), checked
 * in `positions`, its trap notes only where `positions` has `trap`. `own` is
 * the importer's ideas on the move's note: they join the model's first note on
 * the move. Ideas repeating anything in
 * `comment.extracted` (those, plus the importer's notes on other positions)
 * are dropped. A line from a move of `learner`'s opponent that the comment
 * condemns becomes a trap (`lineAsTrap`).
 */
export function convertedNotes(
  comment: Comment,
  answer: Answer,
  asked: AiModel,
  positions: { readonly before: Chess; readonly after: Chess; readonly trap?: Chess },
  own: readonly StudyIdea[],
  learner: Color,
): Converted {
  const writer = answer.writerUnknown ? undefined : writerOf(answer, asked);
  const rejected: { idea: AnswerIdea; why: string }[] = [];
  const extractedEvaluation = comment.extracted.some((idea) => idea.type === 'evaluation');
  let kept = 0;
  const cut: string[] = [];
  /** `noteText`, remembering a text it cuts mid-sentence (not just to its first sentence). */
  const shown = (written: string) => {
    const text = noteText(written);
    if (text !== labelless(written) && text.endsWith('…')) cut.push(text);
    return text;
  };
  const condemnedNamed = condemnedMoves(comment.comment);
  const notesAbout = (about: NoteAbout, pos: Chess) => {
    // Only the opponent's: the learner's condemned move is often booked, and a mark there goes
    // with its note. A study's numbers are often off, and the line starting with the move is proof.
    const condemned =
      pos.turn === learner ? new Set<Uci>() : nextMoves(condemnedNamed, pos, NUMBER_SLACK);
    return answer.notes
      .filter((note) => note.about === about)
      .map((note): StudyNote => {
        const ideas = note.ideas.flatMap((raw) => {
          const checked = lessonIdea(raw, pos, extractedEvaluation);
          if (typeof checked === 'string') {
            rejected.push({ idea: raw, why: checked });
            return [];
          }
          const result = lineAsTrap(checked, condemned, pos.turn);
          if (comment.extracted.some((idea) => isDeepStrictEqual(idea, result))) return [];
          kept++;
          return [result];
        });
        return lessonNote(shown(note.text), comment.comment, ideas, writer);
      })
      .filter((note) => note.text);
  };
  const before = notesAbout('before', positions.before);
  // A trap note without the comment's trap start has no position to be said in.
  const trap = positions.trap ? notesAbout('trap', positions.trap) : [];
  const moves = notesAbout('move', positions.after);
  const [first, ...rest] = moves;
  const move =
    own.length === 0
      ? moves
      : [
          // With no note of the model's on the move, the comment's own words stand, credited to no model.
          lessonNote(
            first?.text ?? shown(comment.comment),
            comment.comment,
            [...own, ...(first?.ideas ?? [])],
            first ? writer : undefined,
          ),
          ...rest,
        ];
  return { move, before, trap, kept, rejected, cut };
}

/**
 * `idea` as a trap when it is a line from a move the comment condemns (`condemned`, played by
 * `erring`) to a verdict for the other side, so the move gets its mark however the model drew it:
 * "11. Nxg5 is a dubious move because after Bxg5 Bxg5 Qxg5 Nxd5, Black has Kf8", drawn as that
 * line ending ⩱, marks 11.Nxg5. A line the comment's words condemn but that ends well for
 * `erring` ("looks dubious, but it is not") stays a line.
 */
function lineAsTrap(idea: StudyIdea, condemned: ReadonlySet<Uci>, erring: Color): StudyIdea {
  if (idea.type !== 'line' || !condemned.has(idea.moves[0])) return idea;
  if (direction(idea.verdict) !== opposite(erring)) return idea;
  return { type: 'trap', moves: idea.moves, verdict: idea.verdict };
}

/** The note's text without a label the card already shows, cut to the word limit. */
function noteText(text: string): string {
  const plain = labelless(text);
  return plain.split(/\s+/).filter(Boolean).length > MAX_NOTE_WORDS ? shorten(plain) : plain;
}

/** `text` without a label the card already shows ("Plan:"). */
const labelless = (text: string) =>
  text.trim().replace(/^(?:Plan|Trap|Threat|Idea|Line)\s*:\s*/i, '');

function lessonNote(
  text: string,
  original: string,
  ideas: readonly StudyIdea[],
  writer: AiWriter | undefined,
): StudyNote {
  return {
    text,
    ...(text !== original && { original }),
    ...writer,
    ...(ideas.length > 0 && { ideas }),
  };
}

/**
 * `raw` as a lesson idea in `pos`, or why it is dropped: a move that is not
 * legal, a rule from the spike (a threat by the side to move, an evaluation
 * where the importer already read one), or the checker's verdict.
 */
export function lessonIdea(
  raw: AnswerIdea,
  pos: Chess,
  extractedEvaluation: boolean,
): StudyIdea | string {
  try {
    const idea = withUci(raw, pos);
    if (idea.type === 'threat' && idea.side === pos.turn)
      return 'a threat is never a move by the side to move';
    if (idea.type === 'evaluation' && extractedEvaluation)
      return 'an evaluation was already extracted';
    return checkStudyIdea(idea, pos) ?? idea;
  } catch (error) {
    if (error instanceof IllegalSan) return error.message;
    throw error;
  }
}

class IllegalSan extends Error {}

/** `san` in `pos` as UCI. */
function uci(pos: Chess, san: string): Uci {
  const move = sanToUci(pos, san);
  if (!move) throw new IllegalSan(`${san} is not legal for ${pos.turn} here`);
  return move;
}

/** The UCI moves of `sans`, played one after another from `pos`. */
function line(pos: Chess, sans: readonly string[]): Uci[] {
  let at = pos;
  return sans.map((san) => {
    const move = uci(at, san);
    at = played(at, move);
    return move;
  });
}

function withUci(raw: AnswerIdea, pos: Chess): StudyIdea {
  switch (raw.type) {
    case 'threat': {
      const threatening = withTurn(pos, raw.side);
      const move = uci(threatening, raw.move);
      if (raw.answer === undefined) return { type: 'threat', side: raw.side, move };
      const answerFrom = pos.turn === raw.side ? played(threatening, move) : pos;
      return { type: 'threat', side: raw.side, move, answer: uci(answerFrom, raw.answer) };
    }
    case 'trap':
    case 'line':
      return { ...raw, moves: line(pos, raw.moves) };
    case 'structure':
      return {
        ...raw,
        features: raw.features.map((feature) => structureFeature(feature, pos, raw.side)),
      };
    default:
      return raw;
  }
}

function structureFeature(
  feature: AnswerFeature,
  pos: Chess,
  side: Chess['turn'],
): StructureFeature {
  if (feature.kind !== 'pawnBreak') return feature;
  return { kind: 'pawnBreak', move: uci(withTurn(pos, side), feature.move) };
}
