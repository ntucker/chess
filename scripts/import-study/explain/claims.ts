/**
 * Rewords each note whose claim about how often a move is played lichess's
 * counts contradict (./playClaims.ts): "Black's most common reply" on the
 * third most played one. The app shows the counts beside the moves, so the
 * learner would read both. Opus writes the note again without the claim, and
 * the note keeps its drawings and the guide's own words; a note that says and
 * draws nothing else goes. A refused text is asked again once with why, and
 * the old note stays if it is refused again.
 *
 * Runs on the finished lesson, so it reads every step's notes, and on a
 * shipped lesson file alone (`--claims`). Its answers are kept in
 * scripts/import-study/answers/<name>-claims.jsonl, so `--no-model` rebuilds
 * the notes from them.
 */
import type { Color } from 'chessops/types';

import { parsePositionKey } from '@/game/replay';
import { generatedTextProblem, noteTextProblem } from '@/lesson/check';
import type { AiModel, Idea, Lesson, Note, PositionKey, Uci } from '@/lesson/lesson';

import { hash } from '../board';
import type { Answer } from '../convert/answer';
import { claudeCli, MODELS, type Ask } from '../convert/claude';
import { played, san } from '../lessonWalk';
import type { Explorer } from '../popularity';
import { judgedAnswers, type Refusal } from './judged';
import { refusalsOf, type Explained } from './notes';
import { misstatesPlay, playClaims, playCounts, type ClaimPlaces } from './playClaims';
import { PLAY_CLAIMS, PLAY_CLAIMS_REFUSED } from './prompt';

/** One note to reword as the model reads it. */
export interface ClaimItem {
  /** Stable across imports: where the note is and its text. */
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
  return claudeCli<ClaimItem>({
    ...options,
    prompt: PLAY_CLAIMS,
    effort: 'medium',
    step: 'play claims',
  });
}

export interface ClaimsReport {
  /** Notes saying how often a move is played. */
  readonly claiming: number;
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
  const claiming = shownNotes(lesson)
    .filter(({ note }) => playClaims(note.text).length > 0)
    .map((shown) => ({ ...shown, places: claimPlaces(shown) }));
  const counts = await playCounts(
    claiming.flatMap(({ places }) => places.positions),
    explorer,
  );
  const wrong = new Map(
    claiming
      .filter(({ note, places }) => misstatesPlay(note.text, places, counts))
      .map((shown) => [noteId(shown), shown]),
  );
  const judge = (answer: Answer, { id }: ClaimItem, model: AiModel): Explained => {
    const { note, places } = wrong.get(id)!;
    const text = answer.notes[0]?.text.trim() ?? '';
    if (!text && !note.ideas) return { none: true };
    const problem = note.generated ? generatedTextProblem(text) : noteTextProblem(text);
    if (problem) return { refused: { text, why: `it ${problem}` } };
    if (misstatesPlay(text, places, counts))
      return {
        refused: { text, why: 'it still says how often a move is played, against the counts' },
      };
    return { note: reworded(note, text, model) };
  };
  const { results } = await judgedAnswers(
    MODELS.retry,
    [...wrong].map(([id, shown]) => claimItem(id, shown)),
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

const noteId = ({ key, uci = '', note }: PlacedNote) => hash(`${key} ${uci} ${note.text}`);

/** A note's words may name a move of either side: the one it is on or another there, or a reply. */
function claimPlaces({ key, uci }: PlacedNote): ClaimPlaces {
  const pos = parsePositionKey(key)!;
  return uci ? { positions: [pos, played(pos, uci)], own: { pos, uci } } : { positions: [pos] };
}

function claimItem(id: string, { note, key, uci }: PlacedNote): ClaimItem {
  const pos = parsePositionKey(key)!;
  return {
    id,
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
  wrong,
  reworded,
  dropped,
  refused,
}: ClaimsReport): string {
  const unanswered = wrong - reworded - dropped - refused.length;
  return [
    `play claims: ${claiming} notes say how often a move is played, ${wrong} against lichess's counts: ${reworded} reworded, ${dropped} saying nothing else dropped, ${refused.length} refused twice, ${unanswered} unanswered`,
    ...refused.map(({ text, why }) => `  "${text}": ${why}`),
  ].join('\n');
}
