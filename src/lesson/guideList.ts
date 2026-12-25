/**
 * What a candidate list lists and says at a position (`listProps`): the rows
 * `guidance` shows, the words of `candidateWords`, whose games the shares
 * count, and the learner's progress marks. The lesson screen builds its list
 * with it, and the review its own (`guideList`), so a reviewed position's
 * list is the one the lesson shows there.
 */
import type { EngineVerdict } from '@/analysis/quality';
import type { Color } from '@/game/replay';
import type { Opponent } from '@/opponent/opponent';
import type { Mark, SavedProgress } from '@/progress/progress';

import { type CandidateWords, candidateWords } from './candidateWords';
import { type Guidance, guidance, type GuidanceInput, type LessonSwitches } from './guidance';
import type { Lesson, PositionKey, Uci } from './lesson';
import { listMarks } from './marks';
import type { LessonIndex } from './openings';
import type { TrapStep } from './opportunityGuide';
import { type Candidate, shareSource } from './select';
import type { LessonView } from './view';

/**
 * What the lesson's list and the review's both say, for `CandidateList`.
 * Nothing is optional, so `listProps` can't leave out a field for either.
 */
export interface ListProps {
  /** The list's heading: what moves these are, and whose unless `owner` says. */
  readonly heading: string;
  /** Whose moves these are, before `heading`. */
  readonly owner: string | undefined;
  /** The position whose moves these are: another position's moves are another list */
  readonly position: PositionKey;
  readonly candidates: readonly Candidate[];
  /**
   * Stockfish's best move, listed after the guide's candidates and marked as
   * the top engine move, for when the guide doesn't list it.
   */
  readonly engineBest: Candidate | undefined;
  /** Rare candidates, listed after the others only when asked for. */
  readonly rare: readonly Candidate[];
  /** The candidate the board draws as the main one (see `candidateDrawings`). */
  readonly main: Candidate | undefined;
  /**
   * Stockfish's verdict on each row, by move, from its latest search: a badge after its
   * move, whose tooltip says the verdict, and the change for the learner in pawns at
   * the row's end. Given, even empty, where Stockfish judges the list's moves.
   */
  readonly verdicts: ReadonlyMap<Uci, EngineVerdict> | undefined;
  /**
   * The rows to point out as opportunities (`Guidance.opportunities`): a dot
   * in the danger tone, and the cost in its badge's tooltip once Stockfish
   * has judged the move.
   */
  readonly opportunities: ReadonlySet<Uci>;
  /**
   * What each row's move does for an opportunity (`TrapStep`): on the way to
   * a trap, with the chance of getting there; the move that sets it up, or
   * the answer that punishes the mistake; inside an opened guide, also each
   * reply's share, its cost and the answer after it, and the best defence.
   */
  readonly steps: ReadonlyMap<Uci, TrapStep> | undefined;
  /**
   * The moves that serve an opportunity that no other row lists
   * (`Guidance.stepRows`), after them: hollow dots, since the board draws no
   * arrow for them at rest.
   */
  readonly stepRows: readonly Candidate[];
  /** Whose traps `steps` serve, where not the learner's (`trapWords`). */
  readonly trapsBy: Color | undefined;
  /** Whose games the rows' shares count (`shareSource`), said in a tooltip on the heading, or compact on each share. */
  readonly shareTip: string | undefined;
  /** Each row's progress mark, by its move (`rowMarks`). */
  readonly marks: ReadonlyMap<Uci, Mark>;
  /** Where each move leads, when it enters another variation. */
  readonly leadsTo: (candidate: Candidate) => string | undefined;
  /**
   * Each row says where it leads at any density. A compact list's rows
   * otherwise leave it to the idea card, which names it for the row pointed
   * at: set it where nothing does, or where the list is about where each
   * move leads.
   */
  readonly leadsAlways: boolean;
}

/**
 * The list of what `shown` lists at `position`, in one of three kinds: the
 * guide's moves, with any of Stockfish's after them; past them, Stockfish's
 * top moves alone; or only the opportunities' rows, under `stepsHeading`,
 * which end the other two as well. Undefined where `shown` lists nothing.
 * `words` are `candidateWords` there, for the `learner` of `lesson`; `marks`
 * are `listMarks`.
 */
export function listProps({
  shown,
  words,
  stepsHeading,
  lesson,
  learner,
  opponent,
  position,
  marks,
}: {
  readonly shown: Guidance;
  readonly words: CandidateWords;
  readonly stepsHeading: CandidateWords['heading'];
  readonly lesson: Lesson;
  readonly learner: Color;
  readonly opponent: Opponent;
} & Pick<ListProps, 'position' | 'marks'>): ListProps | undefined {
  const { candidates, top, stepRows } = shown;
  if (!candidates.length && !top.length && !stepRows.length) return undefined;
  const { heading, owner } = candidates.length
    ? words.heading
    : top.length
      ? { heading: 'top moves', owner: 'Stockfish' }
      : stepsHeading;
  return {
    heading,
    owner,
    ...(candidates.length
      ? // Inside the guide, Stockfish's rows are at most its best (`listedEngineMoves`).
        { candidates, engineBest: top.at(0), main: shown.main, ...words.inGuide }
      : { candidates: top, engineBest: undefined, main: top.at(0), ...words.offGuide }),
    position,
    rare: shown.rare,
    // Past the guide too, the opportunities' rows are judged like the guide's.
    verdicts: shown.verdicts,
    opportunities: shown.opportunities,
    steps: shown.steps,
    stepRows,
    trapsBy: learner === lesson.side ? undefined : lesson.side,
    // An opened guide's replies show their shares in every kind of list.
    shareTip: shareSource(lesson, opponent),
    marks,
  };
}

/** The review's list: the lesson's, and the move the reviewed game played there. */
export interface GuideList extends ListProps {
  readonly played: Uci | undefined;
}

/**
 * `lesson`'s list at `view`'s position as Explore lists it, which `line` reaches, for the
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
} & Pick<GuidanceInput, 'steps' | 'stepRows'>): GuideList | undefined {
  const list = listProps({
    shown: guidance({
      view,
      mode: 'explore',
      switches,
      picking,
      engine: { verdicts },
      played,
      steps,
      stepRows,
    }),
    words: candidateWords({ lesson, index, view, line, learner, picking }),
    stepsHeading: TRAPS_HEADING,
    lesson,
    learner,
    opponent,
    position: view.key,
    marks: listMarks({ lesson, index, line, progress, view, picking }),
  });
  return list && { ...list, played };
}

/** Past the guide's moves: the rows are only those a trap counts, not a side's likely ones. */
const TRAPS_HEADING: CandidateWords['heading'] = { heading: "Moves in the lesson's traps" };
