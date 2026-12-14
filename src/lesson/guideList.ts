/**
 * The guide's candidate list at a position, as Explore lists it: the rows
 * `guidance` shows from `lessonView`, the words of `candidateWords`, and the
 * learner's progress marks. The review lists the guide's moves with it, so a
 * reviewed position's list is the one the lesson shows there.
 */
import type { EngineVerdict } from '@/analysis/quality';
import type { Opponent } from '@/opponent/opponent';
import { type SavedProgress, UNTOUCHED } from '@/progress/progress';

import { candidateWords } from './candidateWords';
import { guidance, type LessonSwitches } from './guidance';
import type { Lesson, Uci } from './lesson';
import { openingMarks, rowMarks } from './marks';
import { isPicking, type LessonIndex } from './openings';
import { shareSource } from './select';
import { lessonView } from './view';

/**
 * `lesson`'s list at the position `line` reaches, for `opponent`, with
 * Stockfish's `verdicts` on its moves. `lesson` is as the screen plays it,
 * with the other openings' first moves (`withOpenings`).
 */
export function guideList({
  lesson,
  index,
  line,
  opponent,
  switches,
  progress,
  verdicts,
}: {
  readonly lesson: Lesson;
  readonly index: LessonIndex;
  readonly line: readonly Uci[];
  readonly opponent: Opponent;
  readonly switches: LessonSwitches;
  readonly progress: SavedProgress;
  readonly verdicts?: ReadonlyMap<Uci, EngineVerdict>;
}) {
  const view = lessonView({ lesson, line, ply: line.length, opponent });
  const picking = isPicking(index, lesson.side, line);
  const shown = guidance({ view, mode: 'explore', switches, picking, engine: { verdicts } });
  const { heading, leadsTo } = candidateWords({ lesson, index, view, line, picking });
  return {
    ...heading,
    position: view.key,
    candidates: shown.candidates,
    rare: shown.rare,
    main: shown.main,
    verdicts: shown.verdicts,
    opportunities: shown.opportunities,
    shareTip: shareSource(lesson, opponent),
    marks: picking
      ? openingMarks(index, lesson.side, line, progress, view)
      : rowMarks(lesson, progress[lesson.id] ?? UNTOUCHED, view),
    leadsTo,
    // At the start each move's opening is the point, as the lesson shows it.
    leadsAlways: picking,
  };
}

/** A position's list: what `guideList` returns. */
export type GuideList = ReturnType<typeof guideList>;
