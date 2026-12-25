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
import { guidance, type GuidanceInput, type LessonSwitches } from './guidance';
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
 * marked, and listed with the common rows even where rare (`guidance`); its
 * own step is left out while the review still hides the answer to it
 * (`answerHidden`), which the step can name ("Then Nxe4!"). `steps` and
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
  switches,
  progress,
  verdicts,
  played,
  answerHidden = false,
  steps,
  stepRows,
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
  readonly answerHidden?: boolean;
} & Pick<GuidanceInput, 'steps' | 'stepRows'>) {
  const picking = isPicking(index, lesson.side, line);
  const shown = guidance({
    view,
    mode: 'explore',
    switches,
    picking,
    engine: { verdicts },
    played,
    steps: answerHidden && played !== undefined ? without(steps, played) : steps,
    stepRows,
  });
  if (!shown.candidates.length && !shown.stepRows.length) return undefined;
  const { heading, leadsTo, rejoins } = candidateWords({
    lesson,
    index,
    view,
    line,
    learner,
    picking,
  });
  return {
    ...heading,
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
    // As the lesson says it: a row past the guide's moves can only lead back into it.
    leadsTo: shown.candidates.length ? leadsTo : rejoins,
    // At the start each move's opening is the point, as the lesson shows it.
    leadsAlways: picking,
  };
}

/** A position's list: what `guideList` returns where it lists any move. */
export type GuideList = NonNullable<ReturnType<typeof guideList>>;

/** `steps` but `uci`'s. */
const without = (steps: GuidanceInput['steps'], uci: Uci) =>
  steps && new Map([...steps].filter(([move]) => move !== uci));
