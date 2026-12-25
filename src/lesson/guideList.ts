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

import { type CandidateWords, candidateWords } from './candidateWords';
import { guidance, type GuidanceInput, type LessonSwitches } from './guidance';
import type { Lesson, Uci } from './lesson';
import { listMarks } from './marks';
import type { LessonIndex } from './openings';
import { shareSource } from './select';
import type { LessonView } from './view';

/**
 * `lesson`'s list at `view`'s position, which `line` reaches, for the
 * `learner` (whose moves it calls "Your") against `opponent`, with
 * Stockfish's `verdicts` on its rows (`useRowVerdicts`). `lesson` is as the
 * lesson screen plays it, with the other openings' first moves
 * (`withOpenings`). `played`, the move a reviewed game played there, is
 * marked, and listed with the common rows even where rare (`guidance`).
 * `picking`: the moves there pick the opening (`isPicking`). `steps` and
 * `stepRows` are what the moves do for the opportunities (`useListSteps`):
 * past the guide's moves only those rows list, and undefined where none do.
 */
export function guideList({
  lesson,
  index,
  view,
  line,
  learner,
  opponent,
  picking,
  switches,
  progress,
  verdicts,
  played,
  steps,
  stepRows,
}: {
  readonly lesson: Lesson;
  readonly index: LessonIndex;
  readonly view: LessonView;
  readonly line: readonly Uci[];
  readonly learner: Color;
  readonly opponent: Opponent;
  readonly picking: boolean;
  readonly switches: LessonSwitches;
  readonly progress: SavedProgress;
  readonly verdicts: ReadonlyMap<Uci, EngineVerdict>;
  readonly played?: Uci;
} & Pick<GuidanceInput, 'steps' | 'stepRows'>) {
  const shown = guidance({
    view,
    mode: 'explore',
    switches,
    picking,
    engine: { verdicts },
    played,
    steps,
    stepRows,
  });
  if (!shown.candidates.length && !shown.stepRows.length) return undefined;
  const { heading, inGuide, offGuide } = candidateWords({
    lesson,
    index,
    view,
    line,
    learner,
    picking,
  });
  return {
    ...(shown.candidates.length ? { ...heading, ...inGuide } : { ...TRAPS_HEADING, ...offGuide }),
    position: view.key,
    played,
    candidates: shown.candidates,
    rare: shown.rare,
    main: shown.main,
    verdicts: shown.verdicts,
    opportunities: shown.opportunities,
    steps: shown.steps,
    stepRows: shown.stepRows,
    // Whose traps the steps serve, where not the learner's.
    trapsBy: learner === lesson.side ? undefined : lesson.side,
    shareTip: shareSource(lesson, opponent),
    marks: listMarks({ lesson, index, line, progress, view, picking }),
  };
}

/** Past the guide's moves: the rows are only those a trap counts, not a side's likely ones. */
const TRAPS_HEADING: CandidateWords['heading'] = { heading: "Moves in the lesson's traps" };

/** A position's list: what `guideList` returns where it lists any move. */
export type GuideList = NonNullable<ReturnType<typeof guideList>>;
