/** What an import produced, for the person running it to judge. */
import { LIVE_SITE } from '@/files/basePath';
import { positionKey } from '@/game/replay';
import type { Lesson, LessonSource } from '@/lesson/lesson';
import type { LessonId } from '@/resources/lesson';
import { positionHref } from '@/review/address';

import type { ChapterNotes } from './extract';
import type { SourceTally } from './merge';
import type { UnmarkedTrap } from './mistakes';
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

/** Each trap that lost its mark, with why and the guide's words that draw it, for a person to reconsider. */
export const reconsiderReport = (unmarked: readonly Reconsider[]) =>
  unmarked
    .map(
      ({ line, study, guide, words, reason }) =>
        `  reconsider ${line} ${study}: ${reason ?? 'no reason kept'}; ${guide ?? 'a guide'} says "${words}"`,
    )
    .join('\n');

/**
 * The traps that lost their mark in `lesson`, as a page a person reads: each
 * one's line, linked to the live lesson at its mistake, why the mark went,
 * and the guide's words that draw it.
 */
export function reconsiderPage(lesson: Lesson, unmarked: readonly Reconsider[]): string {
  const entries = unmarked.map(({ line, study, moves, ply, guide, words, reason }) => {
    const { pathname, params } = positionHref(moves, ply, lesson.side, lesson.id as LessonId);
    // Spaces as %20, as the app's own links write them, not URLSearchParams' +.
    const query = new URLSearchParams(params).toString().replaceAll('+', '%20');
    const quote = words.split('\n').map((text) => `> ${text}`.trimEnd());
    return [
      `## [${line} ${study}](${LIVE_SITE}${pathname}?${query})`,
      '',
      `Stockfish: ${reason ?? 'no reason kept'}. ${guide ?? 'A guide'} says:`,
      '',
      ...quote,
    ].join('\n');
  });
  return [
    `# ${lesson.title}: traps to reconsider`,
    '',
    "Traps a guide draws whose mark the importer took off, with the guide's words, for a person to judge. Each import of the lesson writes this page again.",
    '',
    ...entries.flatMap((entry) => [entry, '']),
  ].join('\n');
}
