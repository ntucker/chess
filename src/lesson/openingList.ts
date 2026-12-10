/**
 * The opening list: every lesson of each side with its named variations as
 * a tree, each with the moves that open it; a lesson that branches from
 * another (`Lesson.branchOf`) sits in that one's tree. Built from the lesson
 * index alone (`IndexEntry.variations`), so no lesson loads for it. Pure,
 * like the rest of src/lesson/.
 */
import { type Color, COLORS, lineText } from '@/game/replay';

import type { LessonSource, VariationId } from './lesson';
import {
  type IndexVariation,
  type LessonIndex,
  beforePicking,
  startsWith,
  variationLine,
} from './openings';

/** A variation as the list shows it, with the variations that branch from it. */
export interface ListedVariation<Id extends string = string> {
  /** The lesson it opens: the opening's, or one that branches from it (`IndexEntry.branchOf`). */
  readonly lesson: Id;
  readonly id: VariationId;
  /**
   * Its name, without its parent's in front ("Tal Variation", under "Advance
   * Variation"); a lesson that branches from a variation, its title.
   */
  readonly name: string;
  /**
   * Its moves in numbered SAN: past its parent's moves when it carries on from
   * them, else all; a lesson that branches from a variation, past the moves both share.
   */
  readonly line: string;
  /** Its own variations, then the lessons that branch from it. */
  readonly children: readonly ListedVariation<Id>[];
}

/**
 * A lesson as the list shows it: the opening itself, its variations and the
 * lessons that branch from them under it.
 */
export interface ListedOpening<Id extends string = string> {
  readonly id: Id;
  /** Its lesson's sources, then those of the lessons that branch from it, each once. */
  readonly sources: readonly LessonSource[];
  /** The opening itself, the variation without a parent, headed by the lesson's title. */
  readonly root: ListedVariation<Id>;
}

/** Each side's openings, in the index's order, but for the lessons that branch from one. */
export function openingList<Id extends string>(
  index: LessonIndex<Id>,
): Record<Color, ListedOpening<Id>[]> {
  const ids = Object.keys(index) as Id[];
  /** Lesson `id`'s tree, headed by its title; one that `branches`, past the moves it shares with its host. */
  const lessonTree = (id: Id, branches = false): ListedVariation<Id> | undefined => {
    const { title, variations, lines } = index[id];
    // The index keeps the lesson's one variation without a parent (`variationLines`).
    const root = variations.find(({ parent }) => parent === undefined);
    if (!root) return undefined;
    const tree = listed(root);
    return {
      ...tree,
      // The list heads each opening with its lesson's title, as the board does.
      name: title,
      line: branches
        ? lineText(root.moves, beforePicking(lines.map(({ moves }) => moves)).length)
        : tree.line,
    };

    /** `variation` and its variations, in the index's order, then the lessons that branch from it. */
    function listed(variation: IndexVariation, parent?: IndexVariation): ListedVariation<Id> {
      const prefix = parent && `${parent.name}: `;
      const carriesOn = parent && startsWith(variation.moves, parent.moves);
      return {
        lesson: id,
        id: variation.id,
        name:
          prefix && variation.name.startsWith(prefix)
            ? variation.name.slice(prefix.length)
            : variation.name,
        line: lineText(variation.moves, carriesOn ? parent.moves.length : 0),
        children: [
          ...variations
            .filter((child) => child.parent === variation.id)
            .map((child) => listed(child, variation)),
          ...ids.flatMap((other) => {
            const at = index[other].branchOf;
            const branch =
              at?.lesson === id && at.variation === variation.id && lessonTree(other, true);
            return branch ? [branch] : [];
          }),
        ],
      };
    }
  };
  return Object.fromEntries(
    COLORS.map((side) => [
      side,
      ids
        .filter((id) => index[id].side === side && !index[id].branchOf)
        .flatMap((id): ListedOpening<Id>[] => {
          const root = lessonTree(id);
          if (!root) return [];
          const sources = lessonsIn(root).flatMap((lesson) => index[lesson].sources);
          return [
            {
              id,
              sources: [...new Map(sources.map((source) => [source.url, source])).values()],
              root,
            },
          ];
        }),
    ]),
  ) as Record<Color, ListedOpening<Id>[]>;
}

/** The lessons under `variation`, it included, each once, in the list's order. */
const lessonsIn = <Id extends string>(variation: ListedVariation<Id>): Id[] => [
  ...new Set([variation.lesson, ...variation.children.flatMap(lessonsIn)]),
];

/**
 * The rows from `variation` down to `place`, both included: the branches to
 * open to show it. A place without a variation is where its lesson's tree
 * starts. Empty when `place` isn't under `variation`, or none is given.
 */
export function listedPath<Id extends string>(
  variation: ListedVariation<Id>,
  place?: ListPlace<Id>,
  parent?: ListedVariation<Id>,
): ListedVariation<Id>[] {
  if (
    variation.lesson === place?.lesson &&
    (place.variation === undefined
      ? variation.lesson !== parent?.lesson
      : variation.id === place.variation)
  )
    return [variation];
  for (const child of variation.children) {
    const path = listedPath(child, place, variation);
    if (path.length) return [variation, ...path];
  }
  return [];
}

/** Where the board was when the list opened: a lesson, and a variation of it. */
export interface ListPlace<Id extends string = string> {
  readonly lesson: Id;
  readonly variation?: VariationId;
}

/**
 * The place an address's `lesson` and `variation` name in `index`, keeping
 * only what it has: none for an unknown lesson, no variation for an unknown one.
 */
export function listPlace<Id extends string>(
  index: LessonIndex<Id>,
  lesson?: string,
  variation?: string,
): ListPlace<Id> | undefined {
  if (lesson === undefined || !Object.hasOwn(index, lesson)) return undefined;
  const entry = index[lesson as Id];
  return { lesson: lesson as Id, ...(variationLine(entry, variation) && { variation }) };
}
