/**
 * The explain step: where the guides tell the learner to play a book move and
 * never say why (./unexplained.ts), AI (`IDEA_WRITERS`) writes the move's idea
 * as one short note, marked `generated` so the app never passes it off as a guide's words.
 * Each note is checked like a converted comment and more (./notes.ts); a
 * refused note is asked again once with why, and dropped if refused again.
 * The model may also answer that it found no idea it is sure of: the move
 * then stays unexplained.
 *
 * Runs after the book is final (book filled, engine check, transpositions),
 * so it explains exactly the moves the lesson recommends. Its answers are kept
 * in scripts/import-study/answers/<name>-explain.jsonl, committed like the
 * converter's: `--no-model` rebuilds the notes from it.
 */
import type { Color } from 'chessops/types';

import type { Lesson, LessonMove, Note, PositionKey, Uci } from '@/lesson/lesson';

import type { Answer } from '../convert/answer';
import { IDEA_WRITERS, modelRunner, MODELS, type Ask } from '../convert/ask';
import type { Evaluate } from '../engineCheck';
import { topReasons } from '../report';
import { bookMoveItems, itemKey, type BookMove } from './items';
import { judgedAnswers, type Refusal } from './judged';
import { explainedNote, refusalsOf } from './notes';
import { EXPLAIN, REFUSED } from './prompt';
import { explainedCounts, unexplainedMoves, type Counts } from './unexplained';

/** Book moves per request: fewer than comments, since each needs a fresh look at its board. */
const BATCH = 10;

/** The model runner for this step, keeping its answers in `cacheFile`. */
export function explainCli(options: {
  readonly learner: Color;
  readonly cacheFile: string;
  readonly callModel: boolean;
}) {
  return modelRunner<BookMove>({
    ...options,
    prompt: EXPLAIN,
    keyOf: itemKey,
    writers: IDEA_WRITERS,
    keeps: stillExplains,
    batch: BATCH,
    step: 'explain',
  });
}

/** Words that tie a note to the moves before it, which may be others now: "steps back again". */
const LEANS_ON_LINE = /\b(?:again|still)\b/i;

/**
 * Whether a note written before the lesson changed around `move` (a guide's
 * note nearby was reworded, say) can stay: it passes the guards on the board
 * and says nothing of the line.
 */
function stillExplains(answer: Answer, move: BookMove): boolean {
  const explained = explainedNote(answer, move, answer.model ?? MODELS.explain);
  return 'note' in explained && !LEANS_ON_LINE.test(explained.note.text);
}

export interface ExplainReport {
  readonly before: Counts;
  readonly after: Counts;
  /** Moves the model was asked about (or answered from the file). */
  readonly asked: number;
  readonly written: number;
  /** Moves the model found no sure idea for. */
  readonly unsure: number;
  /** Notes refused on the first answer, and asked again. */
  readonly retried: number;
  /** Notes refused on both answers, with why the second was. */
  readonly refused: readonly Refusal[];
  /** Moves left with no usable answer (a failed request, or none stored for `--no-model`). */
  readonly unanswered: number;
}

/** `lesson` with a generated note on every unexplained book move the model explains. */
export async function explainBookMoves(
  lesson: Lesson,
  ask: Ask<BookMove>,
  evaluate: Evaluate,
): Promise<{ lesson: Lesson; report: ExplainReport }> {
  const moves = unexplainedMoves(lesson);
  const before = explainedCounts(lesson, moves);
  const jobs = await bookMoveItems(lesson, moves, evaluate);
  const { results, retried } = await judgedAnswers(
    MODELS.explain,
    jobs.map(({ item }) => item),
    ask,
    explainedNote,
    refusalsOf,
    REFUSED,
  );

  const notes = new Map<string, Note>();
  for (const { move, item } of jobs) {
    const result = results.get(item.id);
    if (result && 'note' in result) notes.set(moveKey(move.key, move.uci), result.note);
  }
  const explained = withNotes(lesson, notes);
  const values = [...results.values()];
  return {
    lesson: explained,
    report: {
      before,
      after: explainedCounts(explained),
      asked: jobs.length,
      written: notes.size,
      unsure: values.filter((result) => 'none' in result).length,
      retried,
      refused: values.flatMap(refusalsOf),
      unanswered: jobs.length - results.size,
    },
  };
}

const moveKey = (key: PositionKey, uci: Uci) => `${key} ${uci}`;

/** `lesson` with each note in `notes` first on its move, keyed by `moveKey`. */
function withNotes(lesson: Lesson, notes: ReadonlyMap<string, Note>): Lesson {
  const positions = Object.fromEntries(
    Object.entries(lesson.positions).map(([key, pos]) => [
      key,
      {
        ...pos,
        moves: pos.moves.map((move): LessonMove => {
          const note = notes.get(moveKey(key, move.uci));
          return note ? { ...move, notes: [note, ...(move.notes ?? [])] } : move;
        }),
      },
    ]),
  );
  return { ...lesson, positions };
}

/** `lesson` without the notes this step wrote, as the step reads it. */
export function withoutWrittenNotes(lesson: Lesson): Lesson {
  const guides = <T extends { readonly notes?: readonly Note[] }>(shows: T): T => {
    const notes = shows.notes?.filter((note) => !note.generated);
    return { ...shows, notes: notes?.length ? notes : undefined };
  };
  const positions = Object.fromEntries(
    Object.entries(lesson.positions).map(([key, position]) => [
      key,
      guides({ ...position, moves: position.moves.map(guides) }),
    ]),
  );
  return { ...lesson, positions };
}

/** `report` as lines for the person running the import. */
export function explainReport({
  before,
  after,
  asked,
  written,
  unsure,
  retried,
  refused,
  unanswered,
}: ExplainReport): string {
  const counts = ({ book, none, verdict, fragment }: Counts) =>
    `${none + verdict + fragment} of ${book} book moves unexplained (${none} with no note, ${verdict} with only a verdict, ${fragment} with only a fragment)`;
  return [
    `explain: before, ${counts(before)}`,
    `explain: ${asked} asked about: ${written} notes written, ${unsure} with no idea it was sure of, ${retried} asked again after a refusal, ${refused.length} refused twice, ${unanswered} unanswered`,
    ...topReasons(
      refused.map(({ why }) => why),
      10,
    ).map(([reason, count]) => `  ${count} ${reason}`),
    `explain: after, ${counts(after)}`,
  ].join('\n');
}
