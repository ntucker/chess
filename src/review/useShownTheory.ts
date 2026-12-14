import { useSuspense } from '@data-client/react';
import { use, useMemo } from 'react';

import type { FinalAnalysis } from '@/evaluation/evaluation';
import type { Color, Ply } from '@/game/replay';
import { guideList } from '@/lesson/guideList';
import type { Lesson, Uci } from '@/lesson/lesson';
import type { Candidate } from '@/lesson/select';
import { useRowVerdicts } from '@/lesson/useRowVerdicts';
import { lessonView } from '@/lesson/view';
import { LessonIndexContext } from '@/resources/lesson';
import { getProgress } from '@/resources/progress';
import { useSettings } from '@/settings/SettingsProvider';

import type { Theory } from './theory';

/** No rows to judge, the same each render. */
const NO_ROWS: readonly Candidate[] = [];

/**
 * The game against the guide at the move the review shows, `plies[ply]`
 * (from 1): where the game stopped following the guide, the move's
 * `GuideStep` (none at the start), and the guide's list where it was played
 * (`guideList`), as the lesson lists it there: its rows judged by Stockfish
 * (`useRowVerdicts`, from `before`, that position's final analysis) and
 * marked by the learner's progress, once read. None without a `theory`.
 * `lesson` is as the lesson screen plays it (`playedLesson`).
 */
export function useShownTheory({
  lesson,
  theory,
  moves,
  plies,
  ply,
  learner,
  before,
}: {
  readonly lesson?: Lesson;
  readonly theory?: Theory;
  readonly moves: readonly Uci[];
  readonly plies: readonly Ply[];
  readonly ply: number;
  readonly learner: Color;
  readonly before?: FinalAnalysis;
}) {
  const index = use(LessonIndexContext);
  const { opponent, auto, showMoves, showTraps } = useSettings();
  // Read from the device, as the lesson's list reads it.
  const progress = useSuspense(getProgress);
  const listed = lesson && theory && ply > 0;
  // The moves to the position the move was played in.
  const line = useMemo(() => moves.slice(0, Math.max(ply - 1, 0)), [moves, ply]);
  const view = useMemo(
    () => (listed ? lessonView({ lesson, line: moves, ply: ply - 1, opponent }) : undefined),
    [listed, lesson, moves, ply, opponent],
  );
  const verdicts = useRowVerdicts(
    line,
    view?.candidates ?? NO_ROWS,
    before,
    plies[Math.max(ply - 1, 0)].turn,
    learner,
  );
  const list = useMemo(
    () =>
      lesson && view
        ? guideList({
            lesson,
            index,
            view,
            line,
            opponent,
            switches: { auto, showMoves, showTraps },
            progress,
            verdicts,
          })
        : undefined,
    [lesson, view, index, line, opponent, auto, showMoves, showTraps, progress, verdicts],
  );
  return useMemo(
    () =>
      theory && {
        departure: theory.departure,
        step: ply > 0 ? theory.steps[ply - 1] : undefined,
        list,
      },
    [theory, ply, list],
  );
}
