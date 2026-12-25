/** What an import produced, for the person running it to judge. */
import { siteUrl } from '@/files/basePath';
import { positionKey } from '@/game/replay';
import type { Evaluation, Lesson, LessonSource, Uci } from '@/lesson/lesson';
import type { LessonId } from '@/resources/lesson';
import { positionHref } from '@/review/address';

import { type CorrectedVerdict, notesNaming } from './engineCheck';
import { EDGE_WORDS, edgeOf, type ChapterNotes } from './extract';
import { sans } from './lessonWalk';
import type { SourceTally } from './merge';
import type { UnmarkedTrap } from './mistakes';
import { direction } from './text';
import { chapterMoves, type Chapter } from './study';

/** A trap that lost its mark, for a person to reconsider: the guide that draws it (`LessonSource.title`) and its words. */
export type Reconsider = Omit<UnmarkedTrap, 'note'> & {
  readonly words: string;
  readonly guide?: string;
};

export function report(
  lesson: Lesson,
  chapters: readonly Chapter[],
  extracted: readonly ChapterNotes[],
): string {
  const entries = Object.values(lesson.positions);
  const studied = new Set(
    chapters.flatMap((c) => [...chapterMoves(c)].map((m) => `${positionKey(m.before)} ${m.uci}`)),
  );
  // Counted move by move, not as a difference: an engine cut leaves fewer moves than the study has.
  const textOnlyMoves = Object.entries(lesson.positions).flatMap(([key, entry]) =>
    entry.moves.filter(({ uci }) => !studied.has(`${key} ${uci}`)),
  );
  const moves = entries.flatMap((entry) => entry.moves);
  const notes = [
    ...entries.flatMap((entry) => entry.notes ?? []),
    ...moves.flatMap((move) => move.notes ?? []),
  ];
  const ideas = tally(notes.flatMap((note) => note.ideas ?? []).map((idea) => idea.type));
  const rejected = tally(
    extracted.flatMap((e) => e.rejected).map(({ idea, why }) => `${idea.type}: ${maskReason(why)}`),
  );
  const rows: [string, unknown][] = [
    ['chapters', chapters.length],
    ['positions', entries.length],
    ['moves', moves.length],
    ['book moves', moves.filter((move) => move.book).length],
    ['moves with a risk tag', moves.filter((move) => move.risk).length],
    ['moves with popularity', moves.filter((move) => move.games).length],
    ['notes', notes.length],
    ['notes without ideas (text only)', notes.filter((note) => !note.ideas).length],
    ['ideas', ideas],
    ['ideas the checker refused', rejected],
    [
      'evaluation glyphs dropped for contradicting the text',
      extracted.reduce((sum, e) => sum + e.contradicted, 0),
    ],
    // A real line this long would vanish with no other sign: check these are games.
    ['comment runs dropped as quoted games (plies)', extracted.flatMap((e) => e.quotedGamePlies)],
    ['moves only in comment text (traps and sequences)', textOnlyMoves.length],
  ];
  return rows
    .map(
      ([name, value]) =>
        `${name}: ${typeof value === 'object' ? JSON.stringify(value, null, 1) : value}`,
    )
    .join('\n');
}

/**
 * What each source gave, in priority order, and what earlier ones kept out,
 * with a warning for a source that gave nothing.
 */
export function sourceReport(
  sources: readonly LessonSource[],
  tallies: readonly (SourceTally | undefined)[],
): string {
  return sources
    .map(({ title }, i) => {
      const tally = tallies[i];
      if (!tally || tally.booked + tally.notes.size === 0)
        return `WARNING: ${title} gave no book moves and no notes`;
      return `${title}: ${tally.booked} book moves, ${tally.notes.size} notes; left out ${tally.blocked.size} moves an earlier source recommends against and ${tally.notesSkipped} notes where an earlier source explained the spot`;
    })
    .join('\n');
}

/**
 * The `limit` most common of `reasons`, with how often each came up, moves,
 * squares and numbers masked as # so one reason at different spots counts once.
 */
export function topReasons(reasons: readonly string[], limit: number): [string, number][] {
  return Object.entries(tally(reasons.map(maskReason))).slice(0, limit);
}

/** `reason` with its moves, squares and numbers as #, so one reason at different spots reads the same. */
function maskReason(reason: string): string {
  return reason.replace(/[KQRBN]?[a-h]?x?[a-h][1-8][+#]?|\d+/g, '#');
}

function tally(values: readonly string[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const value of values) counts[value] = (counts[value] ?? 0) + 1;
  return Object.fromEntries(Object.entries(counts).sort(([, a], [, b]) => b - a));
}

/** A line's moves before a trap and the trap's own, where the first can be empty (the lesson's start). */
const titled = (line: string, trap: string) => (line ? `${line} ${trap}` : trap);

/** Each trap that lost its mark, with why and the guide's words that draw it, for a person to reconsider. */
export const reconsiderReport = (unmarked: readonly Reconsider[]) =>
  unmarked
    .map(
      ({ line, study, guide, words, reason }) =>
        `  reconsider ${titled(line, study)}: ${reason ?? 'no reason kept'}; ${guide ?? 'a guide'} says "${words}"`,
    )
    .join('\n');

/** `text` as a Markdown quotation. */
const quoted = (text: string) => text.split('\n').map((row) => `> ${row}`.trimEnd());

/** `verdict` in words for a person: "Black clearly better". */
function verdictWords(verdict: Evaluation): string {
  const favors = direction(verdict);
  if (favors === 'equal') return 'equal';
  const [edge] = EDGE_WORDS[edgeOf(verdict)];
  return `${favors === 'white' ? 'White' : 'Black'} ${edge}`;
}

/** A page section's lines under `heading`: its `intro`, then `body`; none when `body` is empty. */
const section = (heading: string, intro: string, body: string) =>
  body ? ['', `## ${heading}`, '', intro, '', body] : [];

/**
 * What a person should judge in `lesson`'s traps, as a page: each trap that
 * lost its mark (`unmarked`), linked to the live lesson at its mistake where
 * a line still reaches it, with why and the guide's words; and each mark
 * whose verdict Stockfish corrected (`corrected`), with the notes naming it
 * that `lesson` keeps. Pass the lesson as written, after every step that drops
 * notes. Undefined when there are none.
 */
export function reconsiderPage(
  lesson: Lesson,
  unmarked: readonly Reconsider[],
  corrected: readonly CorrectedVerdict[],
): string | undefined {
  if (unmarked.length === 0 && corrected.length === 0) return undefined;
  const link = (text: string, moves: readonly Uci[], ply: number) =>
    `[${text}](${siteUrl(positionHref(moves, ply, lesson.side, lesson.id as LessonId))})`;
  const traps = unmarked.map(({ line, study, board, guide, words, reason }) => {
    const heading = board
      ? link(sans(lesson, board.moves), board.moves, board.ply)
      : `${titled(line, study)} (no line of the lesson reaches it)`;
    return [
      `### ${heading}`,
      '',
      `Why its mark went: ${reason ?? 'no reason kept'}. ${guide ?? 'A guide'} says:`,
      '',
      ...quoted(words),
    ].join('\n');
  });
  const naming = notesNaming(lesson);
  const notesUnder = (label: string, texts: readonly string[]) =>
    texts.flatMap((text) => ['', `  ${label}:`, '', ...quoted(text).map((row) => `  ${row}`)]);
  const verdicts = corrected.map(({ mark, moves, said, engine, droppedNotes }) =>
    [
      `- ${link(sans(lesson, moves), moves, moves.length)}: the guide said ${verdictWords(said)}, Stockfish ${verdictWords(engine)}.`,
      ...notesUnder('A note the lesson keeps', naming.get(mark) ?? []),
      ...notesUnder("A note that went for repeating the guide's side", droppedNotes),
    ].join('\n'),
  );
  return [
    `# ${lesson.title}: traps to reconsider`,
    '',
    'What the importer changed in the traps the guides draw, for a person to judge. Each import of the lesson writes this page again.',
    ...section('Marks that went', "With the guide's words that draw each.", traps.join('\n\n')),
    ...section(
      'Verdicts Stockfish corrected',
      "The trap holds; only the verdict written for where its line ends was wrong, so it takes Stockfish's.",
      verdicts.join('\n'),
    ),
    '',
  ].join('\n');
}
