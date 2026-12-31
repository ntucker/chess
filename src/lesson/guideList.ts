/**
 * What a candidate list lists and says at a position (`listProps`): the rows
 * `guidance` shows, the words of `candidateWords`, whose games the shares
 * count, and the learner's progress marks. The lesson screen builds its list
 * with it, and the review its own (`guideList`), so a reviewed position's
 * list is the one the lesson shows there.
 */
import type { BookLabel, EngineVerdict } from '@/analysis/quality';
import type { Color } from '@/game/replay';
import type { Opponent } from '@/opponent/opponent';
import type { NamedPerson } from '@/profile/person';
import type { Mark, MarkedPositions } from '@/progress/progress';

import { type CandidateWords, candidateWords, type Leads } from './candidateWords';
import { facingText } from './facing';
import { type Guidance, guidance, type GuidanceInput, type LessonSwitches } from './guidance';
import type { Lesson, PositionKey, Uci } from './lesson';
import { listMarks } from './marks';
import type { LessonIndex } from './openings';
import type { TrapStep } from './opportunityGuide';
import { type Candidate, isGuideRow, shareSource } from './select';
import type { LessonView, TheirMoves } from './view';

/**
 * What the lesson's list and the review's both say, for `CandidateList`.
 * Nothing is optional, so `listProps` can't leave out a field for either.
 */
export interface ListProps extends Leads {
  /** The list's heading: what moves these are, and whose unless `owner` says. */
  readonly heading: string;
  /** Whose moves these are, before `heading`. */
  readonly owner: string | undefined;
  /** The position whose moves these are: another position's moves are another list */
  readonly position: PositionKey;
  /** The title of the guide the page is on, whose moves come before the other guides'. */
  readonly home: string;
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
   * The moves the guides at the position recommend, with their labels (`bookMovesAt`): also
   * another guide's than the one listed. A row an opportunity adds says its own.
   */
  readonly book: ReadonlyMap<Uci, BookLabel>;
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
   * a trap or setting it up, with how often the opponent falls in; or the
   * answer that punishes the mistake; inside an opened guide, also each
   * reply's share, its cost and the answer after it, and the best defence.
   */
  readonly steps: ReadonlyMap<Uci, TrapStep> | undefined;
  /**
   * The moves that serve an opportunity that no other row lists
   * (`Guidance.stepRows`), after them: hollow dots, since the board draws no
   * arrow for them at rest.
   */
  readonly stepRows: readonly Candidate[];
  /** The other side's guides' moves that no other row lists (`Guidance.facingRows`), last, under whose they are. */
  readonly facingRows: readonly Candidate[];
  /** What the other side's guides say of the listed moves (`facingText`). */
  readonly facing: ReadonlyMap<Uci, string>;
  /** Whose traps `steps` serve, where not the learner's (`trapWords`). */
  readonly trapsBy: Color | undefined;
  /** The person whose own games the steps' chances count first, if one's do (`personLesson`). */
  readonly person: NamedPerson | undefined;
  /** Whose games the shares count on rows that name no source of their own (`Candidate.sharedBy`): `shareSource`, said in a tooltip on the heading, or compact on each share. */
  readonly shareTip: string | undefined;
  /** The person whose games every share counts instead, or whose moves it guesses, where the list is theirs (`LessonView.theirs`). */
  readonly theirs: TheirMoves | undefined;
  /** Each row's progress mark, by its move (`rowMarks`). */
  readonly marks: ReadonlyMap<Uci, Mark>;
}

/**
 * The list of what `shown` lists at `view`'s position, in one of three kinds: the
 * candidates, with any of Stockfish's after them; past them, Stockfish's
 * top moves alone; or only the opportunities' rows, under `stepsHeading`,
 * which end the other two as well, as the other side's guides' do every kind. Undefined where `shown` lists nothing.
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
  view,
  book,
  person,
  marks,
}: {
  readonly shown: Guidance;
  readonly words: CandidateWords;
  readonly stepsHeading: CandidateWords['heading'];
  readonly lesson: Lesson;
  readonly learner: Color;
  readonly opponent: Opponent;
  readonly view: Pick<LessonView, 'key' | 'candidates' | 'theirs' | 'facing'>;
} & Pick<ListProps, 'book' | 'person' | 'marks'>): ListProps | undefined {
  const { candidates, top, stepRows, facingRows } = shown;
  if (!candidates.length && !top.length && !stepRows.length && !facingRows.length) return undefined;
  // Beside candidates, Stockfish's rows are at most its best (`listedEngineMoves`).
  const listed = candidates.length
    ? {
        ...words.heading,
        ...(view.candidates.some(isGuideRow) ? words.inGuide : words.offGuide),
        candidates,
        engineBest: top.at(0),
        main: shown.main,
      }
    : {
        ...(top.length ? TOP_MOVES : stepRows.length ? stepsHeading : words.heading),
        ...words.offGuide,
        candidates: top,
        engineBest: undefined,
        main: top.at(0),
      };
  return {
    ...listed,
    position: view.key,
    home: lesson.title,
    rare: shown.rare,
    book,
    // Past the guide too, the opportunities' rows are judged like the guide's.
    verdicts: shown.verdicts,
    opportunities: shown.opportunities,
    steps: shown.steps,
    stepRows,
    facingRows,
    facing: facingWords(view, facingRows),
    trapsBy: learner === lesson.side ? undefined : lesson.side,
    person,
    // A trap's replies can show their guide's shares in every kind of list (`rowShares`).
    shareTip: shareSource(lesson, opponent),
    theirs: view.theirs,
    marks,
  };
}

/** `ListProps.facing` at `view`'s position, where `rows` go under the name of the guide they are from, and the learner's guides' under theirs. */
function facingWords(
  { candidates, facing }: Pick<LessonView, 'candidates' | 'facing'>,
  rows: readonly Candidate[],
): ReadonlyMap<Uci, string> {
  const named = new Set([...candidates.filter(isGuideRow), ...rows].map(({ move }) => move.uci));
  return new Map(
    [...(facing?.moves ?? [])].flatMap(([uci, moves]) => {
      const text = facingText(moves, !named.has(uci));
      return text ? [[uci, text]] : [];
    }),
  );
}

/** Stockfish's top moves alone. */
const TOP_MOVES: CandidateWords['heading'] = { heading: 'top moves', owner: 'Stockfish' };

/** The review's list: the lesson's, and the move the reviewed game played there. */
export interface GuideList extends ListProps {
  readonly played: Uci | undefined;
}

/**
 * `lesson`'s list at `view`'s position as Explore lists it, for the
 * `learner` (whose moves it calls "Your") against `opponent`, with
 * Stockfish's `verdicts` on its rows (`useRowVerdicts`). `lesson` is the one the
 * lesson screen shows there (`shownLesson`). `played`, the move a reviewed game played there, is
 * marked, and listed with the common rows even where rare (`guidance`).
 * `picking`: the moves there pick the opening (`PathStep.picking`). `steps` and
 * `stepRows` are what the moves do for the opportunities (`useListSteps`):
 * past the guide's moves only those rows list, and undefined where none do;
 * their chances count the games of `person` first.
 */
export function guideList({
  lesson,
  index,
  view,
  learner,
  opponent,
  picking,
  switches,
  progress,
  verdicts,
  played,
  steps,
  stepRows,
  facingRows,
  book,
  person,
}: {
  readonly lesson: Lesson;
  readonly index: LessonIndex;
  readonly view: LessonView;
  readonly learner: Color;
  readonly opponent: Opponent;
  readonly picking: boolean;
  readonly switches: LessonSwitches;
  readonly progress: MarkedPositions;
  readonly verdicts: ReadonlyMap<Uci, EngineVerdict>;
  readonly played?: Uci;
} & Pick<GuidanceInput, 'steps' | 'stepRows' | 'facingRows'> &
  Pick<ListProps, 'book' | 'person'>): GuideList | undefined {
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
      facingRows,
    }),
    words: candidateWords({ lesson, index, view, learner, picking }),
    stepsHeading: TRAPS_HEADING,
    lesson,
    learner,
    opponent,
    view,
    book,
    person,
    marks: listMarks({ side: lesson.side, index, progress, view, picking }),
  });
  return list && { ...list, played };
}

/** Past the guide's moves: the rows are only those a trap counts, not a side's likely ones. */
const TRAPS_HEADING: CandidateWords['heading'] = {
  heading: "Moves in the lesson's traps",
  owner: undefined,
};
