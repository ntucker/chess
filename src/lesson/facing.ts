/**
 * What the other side's guides say of a game (docs: src/lesson/AGENTS.md): playing the London down
 * a line the Anti-London covers, what that guide says of the position, of each move and past the
 * learner's own guide. The lesson is about the learner's guides, so this stays apart from what they say
 * (`GameGuides`): nothing that decides what is book, what the opponent plays or what Practice
 * tests can read it. The view holds it beside its own (`LessonView.facing`), and every place that
 * shows it says which guide it is from.
 */
import { colorName, keyTurn } from '@/game/replay';
import { groupBy } from '@/group';
import { listed } from '@/words';

import type { FacingPart, FacingParts } from './facingPart';
import type { GuidePages, LessonMove, LessonSource, PositionKey, Uci } from './lesson';
import { type GuidePath, type LessonIndex, type PathStep, stepAfter } from './openings';
import { bookLabel, type Candidate, entryWithMoves, unlistedCandidates } from './select';
import type { Facing, LessonView, ShownNote } from './view';

/** The other side's guides that a game goes through, with the parts loaded of them. */
export interface FacingGuides {
  readonly index: LessonIndex;
  /** The path of the other side's guides (`guidePath`), for the moves the learner's game has. */
  readonly path: GuidePath;
  /** By lesson id: a guide not loaded, or not yet, says nothing. */
  readonly parts: Partial<FacingParts>;
}

/** What the other side's guide says of a move there, to whoever plays against it. */
export interface FacingMove {
  /** The guide's title. */
  readonly title: string;
  /**
   * - `recommends`: its own learner's move, which it teaches them.
   * - `finds`: its own learner's move too, but the opportunity finder's, not the guide's (`bookLabel`).
   * - `punishes`: a mistake of the reader's, which it teaches how to answer.
   * - `warns`: a mistake of its own learner's.
   * - `covers`: another move it goes on after.
   */
  readonly says: (typeof SENSES)[number][0];
}

/** What a guide can say of a move, in the order rows and sentences go, and how a row puts it for one guide and for several. */
const SENSES = [
  ['recommends', 'recommends this', 'recommend this'],
  ['finds', 'lists this as an opportunity', 'list this as an opportunity'],
  ['punishes', 'punishes this', 'punish this'],
  ['warns', 'warns against this', 'warn against this'],
  ['covers', 'covers this', 'cover this'],
] as const;
const ORDER = SENSES.map(([says]) => says);

/**
 * The ids of the guides to load for `path`: those of every position of the game where neither side
 * is picking an opening (`own`, the learner's path), so that stepping through it loads no more.
 */
export const facingIds = <Id extends string>(path: GuidePath<Id>, own: GuidePath<Id>): Id[] => [
  ...new Set(
    path.steps.flatMap(({ picking, guides }, n) =>
      picking || (own.steps[n]?.picking ?? true) ? [] : guides,
    ),
  ),
];

/** What each of the other side's guides at the position after `ply` moves says: none while they pick an opening, or before the start. */
export const facingAt = ({ path, parts }: FacingGuides, ply: number) =>
  ply < 0 ? [] : partsIn(parts, path.steps[ply]);

/** `facingAt` for `key`, reached by a move from the position after `ply` moves, whether the game plays it or not. */
export const facingAfter = ({ index, path, parts }: FacingGuides, ply: number, key: PositionKey) =>
  partsIn(parts, stepAfter(index, path, ply, key));

const partsIn = (
  parts: FacingGuides['parts'],
  { picking, guides, key }: PathStep,
): readonly FacingPart[] =>
  picking
    ? []
    : guides.flatMap((id) => {
        const part = parts[id];
        // The table of guides doesn't list every position: there `guides` are those the game came through.
        return part && key in part.positions ? [part] : [];
      });

/** What `parts` say of each move they have at `key`, in the order of what they say (`ORDER`). */
export function facingMoves(
  parts: readonly FacingPart[],
  key: PositionKey,
): ReadonlyMap<Uci, readonly FacingMove[]> {
  const mover = keyTurn(key);
  const all = parts.flatMap((part) =>
    (entryWithMoves(part, key)?.moves ?? []).map((move, place) => ({
      place,
      uci: move.uci,
      said: { title: part.title, says: saysOf(move, mover === part.side) },
    })),
  );
  // A part has its moves most played first (./facingPart.ts), so of moves alike each guide's most played lead.
  all.sort((a, b) => ORDER.indexOf(a.said.says) - ORDER.indexOf(b.said.says) || a.place - b.place);
  return new Map(
    [...groupBy(all, ({ uci }) => uci)].map(([uci, moves]) => [uci, moves.map(({ said }) => said)]),
  );
}

/** The titles of the guides that say something of a move: `moves` is what they say of each. */
export const facingTitles = (moves: Iterable<readonly FacingMove[]>): string[] => [
  ...new Set([...moves].flatMap((said) => said.map(({ title }) => title))),
];

/** What a guide says of `move`, its own learner's (`own`) or the reader's. */
function saysOf(move: LessonMove, own: boolean): FacingMove['says'] {
  const label = own ? bookLabel(move) : undefined;
  if (label) return label === 'book' ? 'recommends' : 'finds';
  if (move.mistake) return own ? 'warns' : 'punishes';
  return 'covers';
}

/** How many moves the other side's guides only cover the list has at most (`facingRows`). */
const COVERED_ROWS = 3;

/**
 * The rows of `view`'s other side's moves that `taken` lacks, under a heading of their own
 * (`Candidate.under`) that says whose guide they are from. As moves alone: a guide's labels are its
 * own learner's, so none may read as the reader's book move. Of those the guides only cover, just
 * the first `COVERED_ROWS`, each guide's most played before any guide's next, since a study can
 * have twenty at one position and says nothing here of any.
 */
export function facingRows(
  view: Pick<LessonView, 'key' | 'facing'> | undefined,
  taken: readonly Candidate[],
): Candidate[] {
  if (!view?.facing) return [];
  const { moves, guides } = view.facing;
  const { side } = guides.path;
  const unlisted = unlistedCandidates(view.key, moves.keys(), taken);
  // `moves` has them last, in the order `facingMoves` gives.
  const covered = unlisted.filter(({ move }) =>
    moves.get(move.uci)!.every(({ says }) => says === 'covers'),
  );
  const left = new Set(covered.slice(COVERED_ROWS));
  const rows = unlisted.filter((row) => !left.has(row));
  const title = onlyGuide(rows, moves);
  const under = title ? facingHeading({ side, title }) : `${colorName(side)}'s guides`;
  return rows.map((row) => ({ ...row, facing: true, under }));
}

/** The title of the guide that all of `rows` are from, where it is one. */
function onlyGuide(rows: readonly Candidate[], moves: Facing['moves']): string | undefined {
  const [title, ...others] = facingTitles(rows.map(({ move }) => moves.get(move.uci)!));
  return others.length ? undefined : title;
}

/** A guide's title where the page is about the other side's: "Black's guide: Anti-London". */
export const facingHeading = ({ side, title }: Pick<GuidePages, 'side' | 'title'>) =>
  `${colorName(side)}'s guide: ${title}`;

/**
 * What the list says under its rows of what the other side's guides think of each move, by move
 * (`facingText`). That a guide covers a move goes without saying on a row of the learner's `own`
 * guides, and on one of `rows` (`facingRows`) whose heading names the guide.
 */
export function facingWords(
  facing: LessonView['facing'],
  own: readonly Candidate[],
  rows: readonly Candidate[],
): ReadonlyMap<Uci, string> {
  if (!facing) return new Map();
  const { moves } = facing;
  const told = new Set(
    [...own, ...(onlyGuide(rows, moves) ? rows : [])].map(({ move }) => move.uci),
  );
  return new Map(
    [...moves].flatMap(([uci, said]) => {
      const text = facingText(said.filter(({ says }) => says !== 'covers' || !told.has(uci)));
      return text ? [[uci, text]] : [];
    }),
  );
}

/** What `moves` say of one move: "Anti-London recommends this". */
export function facingText(moves: readonly FacingMove[]): string | undefined {
  const bySense = groupBy(moves, ({ says }) => says);
  const said = SENSES.flatMap(([says, one, several]) => {
    const titles = bySense.get(says)?.map(({ title }) => title) ?? [];
    return titles.length ? [`${listed(titles)} ${titles.length > 1 ? several : one}`] : [];
  });
  return said.join('; ') || undefined;
}

/**
 * The sources of the other side's guides that the page shows after `ply` moves: those with the
 * position, and those of the notes at rest and of `shown`, the notes in the card.
 */
export function facingSources(
  facing: Facing | undefined,
  ply: number,
  shown: readonly ShownNote[],
): readonly LessonSource[] {
  if (!facing) return [];
  const { guides, notes } = facing;
  const noting = [...notes, ...shown].map(({ lesson }) => lesson).filter((guide) => guide.facing);
  return [...facingAt(guides, ply), ...noting].flatMap(({ id }) => guides.index[id].sources);
}
