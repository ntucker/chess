/**
 * The guide's candidate list at a position, as Explore lists it: the rows
 * `guidance` shows at a `lessonView`, the words of `candidateWords`, and the
 * learner's progress marks (`listMarks`), as the lesson screen lists them.
 * The review lists the guide's moves with it, so a reviewed position's list
 * is the one the lesson shows there.
 */
import type { EngineVerdict } from '@/analysis/quality';
import type { Color } from '@/game/replay';
import type { Opponent } from '@/opponent/opponent';
import type { SavedProgress } from '@/progress/progress';

import { candidateWords } from './candidateWords';
import { guidance, type LessonSwitches } from './guidance';
import type { Lesson, Uci } from './lesson';
import { listMarks } from './marks';
import { isPicking, type LessonIndex } from './openings';
import { shareSource } from './select';
import type { LessonView } from './view';

/**
 * `lesson`'s list at `view`'s position, which `line` reaches, for the
 * `learner` (whose moves it calls "Your") against `opponent`, with
 * Stockfish's `verdicts` on its rows (`useRowVerdicts`). `lesson` is as the
 * lesson screen plays it, with the other openings' first moves
 * (`withOpenings`). `played`, the move a reviewed game played there, is
 * checked; a rare row of it lists with the common ones, so its check shows
 * while the rarer rows stay hidden.
 */
export function guideList({
  lesson,
  index,
  view,
  line,
  learner,
  opponent,
  switches,
  progress,
  verdicts,
  played,
}: {
  readonly lesson: Lesson;
  readonly index: LessonIndex;
  readonly view: LessonView;
  readonly line: readonly Uci[];
  readonly learner: Color;
  readonly opponent: Opponent;
  readonly switches: LessonSwitches;
  readonly progress: SavedProgress;
  readonly verdicts: ReadonlyMap<Uci, EngineVerdict>;
  readonly played?: Uci;
}) {
  const picking = isPicking(index, lesson.side, line);
  const shown = guidance({ view, mode: 'explore', switches, picking, engine: { verdicts } });
  const { heading, leadsTo } = candidateWords({ lesson, index, view, line, learner, picking });
  const rarePlayed = shown.rare.find(({ move }) => move.uci === played);
  return {
    ...heading,
    position: view.key,
    played,
    candidates: rarePlayed ? [...shown.candidates, rarePlayed] : shown.candidates,
    rare: rarePlayed ? shown.rare.filter((row) => row !== rarePlayed) : shown.rare,
    main: shown.main,
    verdicts: shown.verdicts,
    opportunities: shown.opportunities,
    shareTip: shareSource(lesson, opponent),
    marks: listMarks({ lesson, index, line, progress, view, picking }),
    leadsTo,
    // At the start each move's opening is the point, as the lesson shows it.
    leadsAlways: picking,
  };
}

/** A position's list: what `guideList` returns. */
export type GuideList = ReturnType<typeof guideList>;
