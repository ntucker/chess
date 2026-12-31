/**
 * The words of the guide's candidate list at the board's position: its
 * heading, where each row leads, and the guides a row names. The lesson screen and the review list
 * the guides' moves alike. Example: after 1.e4 c6 in the Caro-Kann the list
 * is "White's likely replies", and 2.Nc3's row leads to "Two Knights". Against
 * a person with games from there, or whose replies are guessed, it is theirs:
 * "ned_example's likely replies". Past where they are guessed, it is the Maia's that plays on.
 */
import { type Color, colorName, opposite } from '@/game/replay';

import { goesOnIn } from './guides';
import type { GuidePages, Lesson, Uci, VariationId } from './lesson';
import { type LessonIndex, lessonsAfter } from './openings';
import {
  type Candidate,
  captionName,
  guideMove,
  guideMoveVariation,
  isGuideRow,
  isTheirs,
  rowVariation,
  SHARED,
  variationPath,
} from './select';
import type { LessonView } from './view';

export interface CandidateWords<Id extends string = string> {
  /** The list's heading, and whose moves they are where not the learner's. */
  readonly heading: { readonly heading: string; readonly owner: string | undefined };
  /** Where the openings are picked, the lessons a move leads to. */
  readonly openings: (uci: Uci) => Id[];
  /** Where the rows of a list with the guides' moves lead: another lesson, another line, or out of the guides. */
  readonly inGuide: Leads;
  /** Where the rows of a list without them lead: back into a guide. */
  readonly offGuide: Leads;
}

/** Where a list's rows lead (`CandidateList`). */
export interface Leads {
  /** Where a row's move leads, when it enters another variation. */
  readonly leadsTo: (candidate: Candidate) => string | undefined;
  /**
   * Whether a compact list says so too, whose rows otherwise leave it to the
   * idea card: where the openings are picked, for a move that ends its guide's
   * line where another's goes on, and for a move no idea card names, past the
   * guide or one only the person played against plays.
   */
  readonly leadsAlways: (candidate: Candidate) => boolean;
}

/**
 * `lesson`'s words for its list at `view`'s position, for the `learner`: "Your"
 * means theirs, so a review judged by the other side's lesson names its
 * candidates by colour. `picking`: the moves there pick the opening
 * (`PathStep.picking`).
 */
export function candidateWords<Id extends string>({
  lesson,
  index,
  view,
  learner,
  picking,
}: {
  readonly lesson: Lesson;
  readonly index: LessonIndex<Id>;
  readonly view: LessonView;
  readonly learner: Color;
  readonly picking: boolean;
}): CandidateWords<Id> {
  const rivalMoves = !picking ? 'likely replies' : view.ply ? 'next move' : 'first move';
  const openings = (uci: Uci): Id[] =>
    picking ? lessonsAfter(index, lesson.side, view.key, uci) : [];
  const { through, guides, ply, key } = view;
  const guideOf = (id: string) => guides.find((guide) => guide.id === id);
  // The guide a guide row's caption reads: the one it goes under, or where that is none or several,
  // the page's if that has the move, else the row's own.
  const speaker = ({ guide, under, move: { uci } }: Candidate): GuidePages => {
    const own =
      guide !== undefined &&
      ((under !== undefined && under !== SHARED) || !guideMove(lesson, key, uci));
    return (own && guideOf(guide)) || lesson;
  };
  // Each row's variation is one of its own guide's, whose path its caption is read beside.
  const pathIn = (guide: GuidePages) =>
    guide.id === lesson.id ? view.variation : variationPath(guide, guide.positions[key].variation);
  // While picking, the header names no line, so a caption keeps its groups.
  const shortName = (guide: GuidePages, variation: VariationId) =>
    captionName(guide.variations[variation].name, picking ? [] : pathIn(guide));
  const variationOf = (candidate: Candidate) =>
    rowVariation(lesson, view.variation.at(-1)?.id, candidate);
  /** None for the variation the board is in. */
  const caption = (guide: GuidePages, variation: VariationId) =>
    variation === pathIn(guide).at(-1)?.id ? undefined : shortName(guide, variation);
  /** The other guide the row's own ends in, or, on a row that is no guide's, the one it reaches. */
  const goesOn = (candidate: Candidate) => {
    const from = isGuideRow(candidate) ? speaker(candidate).id : undefined;
    const opening = goesOnIn(through, ply, candidate.next, from);
    return opening && `Goes on in ${opening}`;
  };
  const leadsTo = (candidate: Candidate): string | undefined => {
    const into = openings(candidate.move.uci);
    if (into.length) return into.map((id) => index[id].title).join(' or ');
    // A move the learner's guides don't have: its heading says whose it is.
    if (candidate.facing) return rejoins(candidate);
    if (!isGuideRow(candidate)) {
      const variation = variationOf(candidate);
      return variation === undefined
        ? (goesOn(candidate) ?? 'Leaves the guide')
        : caption(lesson, variation);
    }
    const guide = speaker(candidate);
    return (
      goesOn(candidate) ??
      caption(guide, guideMoveVariation(guide, guide.positions[key], candidate.next))
    );
  };
  const rejoins = (candidate: Candidate) => {
    const variation = variationOf(candidate);
    const into =
      variation === undefined
        ? goesOnIn(through, ply, candidate.next)
        : shortName(lesson, variation);
    return into && `Rejoins ${into}`;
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
      leadsAlways: (row) =>
        picking || (isGuideRow(row) ? goesOn(row) !== undefined : isTheirs(row)),
    },
    offGuide: { leadsTo: rejoins, leadsAlways: () => true },
  };
}
