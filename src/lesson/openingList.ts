/**
 * The opening list: every lesson of each side with its named variations as
 * a tree, each with the moves that open it; a lesson that branches from
 * another (`Lesson.branchOf`) sits in that one's tree. Built from the lesson
 * index alone (`IndexEntry.variations`), so no lesson loads for it. Pure,
 * like the rest of src/lesson/.
 */
import { type Color, COLORS, lineText } from '@/game/replay';

import { uniqueSources } from './credits';
import type { LessonSource, VariationId } from './lesson';
import {
  type BranchPlace,
  type IndexVariation,
  type LessonIndex,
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
  const branches = new Map<string, Branch<Id>[]>();
  for (const id of ids) {
    const at = index[id].branchOf;
    if (!at) continue;
    const key = placeKey(at);
    branches.set(key, [...(branches.get(key) ?? []), { id, ply: at.ply }]);
  }
  const trees = { index, branches };
  return Object.fromEntries(
    COLORS.map((side) => [
      side,
      ids
        .filter((id) => index[id].side === side && !index[id].branchOf)
        .flatMap((id): ListedOpening<Id>[] => {
          const root = lessonTree(trees, id);
          if (!root) return [];
          const sources = lessonsIn(root).flatMap((lesson) => index[lesson].sources);
          return [{ id, sources: uniqueSources(sources), root }];
        }),
    ]),
  ) as Record<Color, ListedOpening<Id>[]>;
}

/** What the list's trees are built from: the index, and the lessons that branch from each variation (`placeKey`). */
interface Trees<Id extends string> {
  readonly index: LessonIndex<Id>;
  readonly branches: ReadonlyMap<string, readonly Branch<Id>[]>;
}

/** A lesson that branches from a variation, its moves from ply `ply` on (`BranchPlace`). */
interface Branch<Id extends string> {
  readonly id: Id;
  readonly ply: number;
}

const placeKey = ({ lesson, variation }: Pick<BranchPlace, 'lesson' | 'variation'>) =>
  `${lesson}/${variation}`;

/**
 * Lesson `id`'s variations as a tree, headed by its title, its moves from ply
 * `from` on; none without the opening itself.
 */
function lessonTree<Id extends string>(
  trees: Trees<Id>,
  id: Id,
  from = 0,
): ListedVariation<Id> | undefined {
  const { title, variations } = trees.index[id];
  // The index keeps the lesson's one variation without a parent (`variationLines`).
  const root = variations.find(({ parent }) => parent === undefined);
  // The list heads each opening with its lesson's title, as the board does.
  return root && { ...listed(trees, id, root), name: title, line: lineText(root.moves, from) };
}

/** Variation `variation` of lesson `id`, its own variations under it in the index's order, then the lessons that branch from it. */
function listed<Id extends string>(
  trees: Trees<Id>,
  id: Id,
  variation: IndexVariation,
  parent?: IndexVariation,
): ListedVariation<Id> {
  const { index, branches } = trees;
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
      ...index[id].variations
        .filter((child) => child.parent === variation.id)
        .map((child) => listed(trees, id, child, variation)),
      ...(branches.get(placeKey({ lesson: id, variation: variation.id })) ?? []).flatMap(
        (branch) => lessonTree(trees, branch.id, branch.ply) ?? [],
      ),
    ],
  };
}

/** The lessons under `variation`, it included, each once, in the list's order. */
const lessonsIn = <Id extends string>(variation: ListedVariation<Id>): Id[] => [
  ...new Set([variation.lesson, ...variation.children.flatMap(lessonsIn)]),
];

/**
 * The rows from `variation` down to `place`, both included: the branches to
 * open to show it. A place without a variation is where its lesson's tree
 * starts, its first row. Empty when `place` isn't under `variation`, or none is given.
 */
export function listedPath<Id extends string>(
  variation: ListedVariation<Id>,
  place?: ListPlace<Id>,
): ListedVariation<Id>[] {
  // A lesson's first row comes first in this walk, so a place without a variation stops there.
  if (variation.lesson === place?.lesson && (place.variation ?? variation.id) === variation.id)
    return [variation];
  for (const child of variation.children) {
    const path = listedPath(child, place);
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
