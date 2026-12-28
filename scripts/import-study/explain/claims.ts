/**
 * Rewords each note whose claim about how often a move is played lichess's
 * counts contradict (./playClaims.ts): "Black's most common reply" on the
 * third most played one. The app shows the counts beside the moves, so the
 * learner would read both. Opus writes the note again without the claim, and
 * the note keeps its drawings and the guide's own words; a note that says and
 * draws nothing else goes. A refused text is asked again once with why, and
 * the old note stays if it is refused again.
 *
 * Runs on the finished lesson, so it reads every step's notes (all but
 * a set-up's idea), and on a shipped lesson file alone (`--claims`). Its answers are kept in
 * scripts/import-study/answers/<name>-claims.jsonl, so `--no-model` rebuilds
 * the notes from them.
 */
import type { Color } from 'chessops/types';

import { parsePositionKey } from '@/game/replay';
import { noteTextProblem } from '@/lesson/check';
import type { AiModel, Idea, Lesson, Note, PositionKey, Uci } from '@/lesson/lesson';

import { hash } from '../board';
import type { Answer } from '../convert/answer';
import { modelRunner, MODELS, type Ask } from '../convert/ask';
import type { Writer } from '../convert/writers';
import { san } from '../lessonWalk';
import type { Explorer } from '../popularity';
import { judgedAnswers, type Refusal } from './judged';
import { refusalsOf, type Explained } from './notes';
import { misstatesPlay, placedClaims, playClaims, playCounts, type NotePlace } from './playClaims';
import { PLAY_CLAIMS, PLAY_CLAIMS_REFUSED } from './prompt';

const WRITER: Writer = { model: MODELS.retry, effort: 'medium' };

/** One note to reword as the model reads it. */
export interface ClaimItem {
  /** Which note of the lesson it is (`noteId`). */
  readonly id: string;
  readonly text: string;
  readonly original?: string;
  /** The move the note is shown with, in SAN, and the side that plays it; absent for a position's own note. */
  readonly move?: string;
  readonly moved?: Color;
  readonly ideas: readonly Idea[];
  /** Only when asked again: the text written before and why it was refused. */
  readonly refused?: readonly Refusal[];
}

/** The model runner for this step, keeping its answers in `cacheFile`. */
export function claimsCli(options: {
  readonly learner: Color;
  readonly cacheFile: string;
  readonly callModel: boolean;
}) {
  return modelRunner<ClaimItem>({
    ...options,
    prompt: PLAY_CLAIMS,
    // The model sees no board, so its answer holds wherever the note is.
    keyOf: ({ id: _id, ...note }) => note,
    writers: [WRITER],
    step: 'play claims',
  });
}

export interface ClaimsReport {
  /** Notes saying how often a move is played. */
  readonly claiming: number;
  /** Those naming no move that can be played there, or one the store has too few games for, or was never asked about. */
  readonly unjudged: number;
  /** Those the counts contradict, all asked about (or answered from the file). */
  readonly wrong: number;
  readonly reworded: number;
  /** Notes that said nothing but the claim, which go. */
  readonly dropped: number;
  /** New texts refused on both answers, with why the second was: the old note stays. */
  readonly refused: readonly Refusal[];
}

/** A note where the lesson shows it: with the move `uci`, or on the position itself. */
interface PlacedNote {
  readonly note: Note;
  readonly key: PositionKey;
  readonly uci?: Uci;
}

/** `lesson` with every note the counts of `explorer` contradict reworded, where the model manages. */
export async function correctPlayClaims(
  lesson: Lesson,
  ask: Ask<ClaimItem>,
  explorer: Explorer,
): Promise<{ lesson: Lesson; report: ClaimsReport }> {
  const claiming = shownNotes(lesson).flatMap((shown) => {
    const claims = placedClaims(shown.note.text, placeOf(shown));
    return claims.length > 0 ? [{ shown, claims }] : [];
  });
  const counts = await playCounts(
    claiming.flatMap(({ claims }) => claims),
    explorer,
  );
  const verdicts = claiming.map(({ shown, claims }) => ({
    shown,
    misstated: misstatesPlay(claims, counts),
  }));
  const wrong = new Map(
    verdicts.flatMap(({ shown, misstated }) => (misstated ? [[noteId(shown), shown]] : [])),
  );
  const judge = (answer: Answer, { id }: ClaimItem, model: AiModel): Explained => {
    const { note } = wrong.get(id)!;
    const text = answer.notes[0]?.text.trim() ?? '';
    if (!text && !note.ideas) return { none: true };
    const refuse = (why: string): Explained => ({ refused: { text, why } });
    const problem = noteTextProblem({ ...note, text });
    if (problem) return refuse(`it ${problem}`);
    if (playClaims(text).length > 0) return refuse('it still says how often a move is played');
    return { note: reworded(note, text, model) };
  };
  const { results } = await judgedAnswers(
    WRITER.model,
    [...wrong.values()].map(claimItem),
    ask,
    judge,
    refusalsOf,
    PLAY_CLAIMS_REFUSED,
  );
  const judged = [...results.values()];
  return {
    lesson: withRewordings(lesson, results),
    report: {
      claiming: claiming.length,
      unjudged: verdicts.filter(({ misstated }) => misstated === undefined).length,
      wrong: wrong.size,
      reworded: judged.filter((result) => 'note' in result).length,
      dropped: judged.filter((result) => 'none' in result).length,
      refused: judged.flatMap(refusalsOf),
    },
  };
}

/** `note` saying `text`, which `model` wrote; a note in the guide's own words keeps them as its `original`. */
const reworded = (note: Note, text: string, model: AiModel): Note => ({
  ...note,
  text,
  ...(!note.generated && { original: note.original ?? note.text }),
  model,
});

/** By the whole note, since two in one place can say the same with another original or other drawings. */
const noteId = ({ key, uci = '', note }: PlacedNote) =>
  hash(`${key} ${uci} ${JSON.stringify(note)}`);

const placeOf = ({ key, uci }: PlacedNote): NotePlace => ({ pos: parsePositionKey(key)!, uci });

function claimItem(shown: PlacedNote): ClaimItem {
  const { note } = shown;
  const { pos, uci } = placeOf(shown);
  return {
    id: noteId(shown),
    text: note.text,
    ...(note.original && { original: note.original }),
    ...(uci && { move: san(pos, uci), moved: pos.turn }),
    ideas: note.ideas ?? [],
  };
}

/** Every note `lesson` shows on a position or with a move. */
const shownNotes = (lesson: Lesson): PlacedNote[] =>
  Object.entries(lesson.positions).flatMap(([key, { notes = [], moves }]) => [
    ...notes.map((note) => ({ note, key })),
    ...moves.flatMap(({ uci, notes: own = [] }) => own.map((note) => ({ note, key, uci }))),
  ]);

/** `lesson` with the notes `results` rewords, by `noteId`, and without those it leaves nothing of. */
function withRewordings(lesson: Lesson, results: ReadonlyMap<string, Explained>): Lesson {
  const changed = <T extends { readonly notes?: readonly Note[] }>(
    shows: T,
    key: PositionKey,
    uci?: Uci,
  ): T => {
    const kept = shows.notes?.flatMap((note) => {
      const result = results.get(noteId({ note, key, uci }));
      if (!result || 'refused' in result) return [note];
      return 'note' in result ? [result.note] : [];
    });
    return { ...shows, notes: kept?.length ? kept : undefined };
  };
  const positions = Object.fromEntries(
    Object.entries(lesson.positions).map(([key, position]) => [
      key,
      changed(
        { ...position, moves: position.moves.map((move) => changed(move, key, move.uci)) },
        key,
      ),
    ]),
  );
  return { ...lesson, positions };
}

/** `report` as lines for the person running the import. */
export function claimsReport({
  claiming,
  unjudged,
  wrong,
  reworded,
  dropped,
  refused,
}: ClaimsReport): string {
  const unanswered = wrong - reworded - dropped - refused.length;
  return [
    `play claims: ${claiming} notes say how often a move is played, ${wrong} against lichess's counts and ${unjudged} it can't judge (no such move, or too few games stored: \`yarn stats\` asks lichess for what is missing): ${reworded} reworded, ${dropped} saying nothing else dropped, ${refused.length} refused twice, ${unanswered} unanswered`,
    ...refused.map(({ text, why }) => `  "${text}": ${why}`),
  ].join('\n');
}
