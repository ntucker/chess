/**
 * The words of the guide's candidate list at the board's position: its
 * heading, and where each row leads. The lesson screen and the review list
 * the guide's moves alike. Example: after 1.e4 c6 in the Caro-Kann the list
 * is "White's likely replies", and 2.Nc3's row leads to "Two Knights". Against
 * a person with games from there it is theirs: "ned_example's likely replies".
 */
import { type Color, colorName, opposite } from '@/game/replay';

import type { Lesson, Uci, VariationId } from './lesson';
import { type LessonIndex, lessonsAfter } from './openings';
import { type Candidate, captionName, isGuideRow, rowVariation } from './select';
import type { LessonView } from './view';

export interface CandidateWords<Id extends string = string> {
  /** The list's heading, and whose moves they are where not the learner's. */
  readonly heading: { readonly heading: string; readonly owner: string | undefined };
  /** Where the openings are picked, the lessons a move leads to. */
  readonly openings: (uci: Uci) => Id[];
  /** Where the rows of a list with the guide's moves lead: another lesson, another line, or out of the guide. */
  readonly inGuide: Leads;
  /** Where the rows of a list without them lead: back into the guide. */
  readonly offGuide: Leads;
}

/** Where a list's rows lead (`CandidateList`). */
export interface Leads {
  /** Where a row's move leads, when it enters another variation. */
  readonly leadsTo: (candidate: Candidate) => string | undefined;
  /**
   * Whether a compact list says so too, whose rows otherwise leave it to the
   * idea card: where the openings are picked, and for a move no idea card
   * names, past the guide or one only the person played against plays.
   */
  readonly leadsAlways: (candidate: Candidate) => boolean;
}

/**
 * `lesson`'s words for its list at `view`'s position, which `line` (its
 * moves) reaches, for the `learner`: "Your" means theirs, so a review judged
 * by the other side's lesson names its candidates by colour. `picking`: the
 * moves there pick the opening (`isPicking`).
 */
export function candidateWords<Id extends string>({
  lesson,
  index,
  view,
  line,
  learner,
  picking,
}: {
  readonly lesson: Lesson;
  readonly index: LessonIndex<Id>;
  readonly view: LessonView;
  readonly line: readonly Uci[];
  readonly learner: Color;
  readonly picking: boolean;
}): CandidateWords<Id> {
  const rivalMoves = !picking ? 'likely replies' : view.ply ? 'next move' : 'first move';
  const openings = (uci: Uci): Id[] =>
    picking ? lessonsAfter(index, lesson.side, [...line, uci]) : [];
  const within = view.variation.at(-1);
  // While picking, the header names no line, so a caption keeps its groups.
  const shortName = (variation: VariationId) =>
    captionName(lesson.variations[variation].name, picking ? [] : view.variation);
  const variationOf = (candidate: Candidate) => rowVariation(lesson, within?.id, candidate);
  const leadsTo = (candidate: Candidate) => {
    const into = openings(candidate.move.uci);
    if (into.length) return into.map((id) => index[id].title).join(' or ');
    const variation = variationOf(candidate);
    if (variation === undefined) return 'Leaves the guide';
    return variation === within?.id ? undefined : shortName(variation);
  };
  const rejoins = (candidate: Candidate) => {
    const variation = variationOf(candidate);
    return variation === undefined ? undefined : `Rejoins ${shortName(variation)}`;
  };
  return {
    heading: !view.learnerToMove
      ? { heading: rivalMoves, owner: view.theirs?.name ?? colorName(opposite(lesson.side)) }
      : learner === lesson.side
        ? { heading: 'Your candidates', owner: undefined }
        : { heading: 'candidates', owner: colorName(lesson.side) },
    openings,
    inGuide: {
      leadsTo,
      leadsAlways: (row) => picking || (!!row.theirGames && !isGuideRow(row)),
    },
    offGuide: { leadsTo: rejoins, leadsAlways: () => true },
  };
}
