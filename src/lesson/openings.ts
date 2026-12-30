/**
 * The openings the app teaches, met at the start position for the side the
 * learner plays. Each lesson is picked by the moves that lead into it from
 * the start (`OpeningLine`): one move where no other lesson of its side
 * plays it (1.e4, the Caro-Kann), more where lessons share their first moves
 * (1.d4 d5 2.c4, the Slav, beside 1.d4 d5 2.Bf4, the anti-London). Until a
 * line picks one, the board shows those shared moves alone and the learner
 * plays both sides. Pure functions over the lesson index
 * (assets/lessons/index.json), like the rest of src/lesson/.
 *
 * Which guides a game is in is a fact of each position it gets to, whatever the
 * order of its moves. So is whether an opening is picked there, except that a game
 * goes on in the one it has picked where that guide knows the position (`guidePath`).
 */
import { Chess } from 'chessops/chess';
import { INITIAL_FEN } from 'chessops/fen';
import {
  afterMove,
  type Color,
  COLORS,
  keyPast,
  keyTurn,
  legalMoves,
  parsePosition,
  parsePositionKey,
  playMove,
  playUnchecked,
  positionKey,
  readPositionKey,
} from '@/game/replay';
import { positionHash } from '@/progress/progress';

import { cached } from './cache';
import { cleanEndHashes, inCleanRun, linePlace } from './cleanRun';
import { sourcesOf } from './credits';
import { impliedEnds } from './impliedEnds';
import {
  LESSON_FORMAT,
  type Lesson,
  type LessonMove,
  type Note,
  type PositionKey,
  type Uci,
  type VariationId,
} from './lesson';
import { LikeliestFirst, type Walked } from './likeliestFirst';
import { entryWithMoves, lineKeys, type VariationOf, variationPath } from './select';
import { moveGames, moveShare, positionGames } from './share';

/**
 * Moves from the start that pick a lesson: they follow its guide, and the
 * last is the first that no other lesson of its side plays there.
 */
export interface OpeningLine {
  readonly moves: readonly Uci[];
  /** The `positionHash` of the position its last move reaches, where it picks the lesson. */
  readonly picked: string;
  /**
   * The `positionHash` of every line end a clean Practice run can reach
   * through it (`cleanEndHashes`), so the start's rows can be passed without
   * loading the lesson. None when a clean run would not play one of its
   * learner's moves.
   */
  readonly lineEnds: readonly string[];
}

/**
 * What the start position needs to know of a lesson before it loads. The
 * start position's page credits its sources.
 */
export interface IndexEntry extends Pick<Lesson, 'title' | 'side' | 'sources'> {
  /** The lines that pick it, in the guide's order. */
  readonly lines: readonly OpeningLine[];
  /** Its named variations, in the file's order, each with the line that opens it. */
  readonly variations: readonly IndexVariation[];
  /** Where the opening list shows it, for a lesson that names one (`Lesson.branchOf`). */
  readonly branchOf?: BranchPlace;
  /** Its part of its side's table of guides. */
  readonly guide: GuidePlaces;
}

/**
 * A lesson's part of its side's table of guides, which says what guides a game
 * is in. At a position whose hash is in any of the side's `moves` or `ends`,
 * they are the lessons with it in `moves`, or where none has, those with it in
 * `ends`. At any other position, they are all those the game came through.
 *
 * So the table lists just the positions where they can change: those several of
 * the side's guides have moves for, those where the opening is picked, those near
 * the start (`earlyPositions`), and each guide's position or line end that a legal
 * move gets to from one with other guides. A game off every guide, past their line ends too, joins
 * one it never was in only at a position of the table.
 *
 * Positions are kept by their `positionHash`, sorted.
 */
export interface GuidePlaces {
  /** Those its guide has moves for, if only marked mistakes. */
  readonly moves: readonly string[];
  /** Those a line of it ends at (`linePlace`), if only its marked mistakes go on there. */
  readonly ends: readonly string[];
}

/**
 * Where a lesson's tree in the opening list holds another: the variation of
 * lesson `lesson` at the position where the other's lines part from the
 * lines of the lessons it shares its first moves with, `ply` moves in.
 */
export interface BranchPlace {
  readonly lesson: string;
  readonly variation: VariationId;
  readonly ply: number;
}

/** A lesson's address (`/lesson/<id>`), without a trailing slash (GitHub Pages 404s on one). */
export const lessonHref = <Id extends string>(id: Id) => `/lesson/${id}` as const;

/** The address that opens lesson `id` at `variation` (`?variation=`), or at its start without one. */
export const variationHref = <Id extends string>(id: Id, variation?: VariationId) =>
  ({ pathname: lessonHref(id), params: variation === undefined ? {} : { variation } }) as const;

/** The line variation `id` of lesson `entry` opens at; none when it names none of its variations. */
export const variationLine = (entry: Pick<IndexEntry, 'variations'>, id?: VariationId) =>
  entry.variations.find((variation) => variation.id === id)?.moves;

/** A lesson's variation as the opening list shows it, before the lesson loads. */
export interface IndexVariation extends VariationOf {
  /**
   * The line into it from the start that games play most often, after a
   * line that picks the lesson (`variationLines`): where the list opens it.
   * The opening itself, where no position is its own, has the first line that picks it.
   */
  readonly moves: readonly Uci[];
}

/**
 * How many moves from the start `earlyPositions` follows the guides: far
 * enough for the usual orders of an opening's first moves (1.Nf3 d5 2.d4,
 * 1.d4 d5 2.Nf3 Nf6 3.c4 c6); a seventh would add 6 KB to what the start page
 * downloads.
 */
const EARLY_PLIES = 6;

/**
 * Every lesson's `IndexEntry`, by lesson id. Each lesson has a line
 * (`lessonIndex` throws otherwise), and no line of one is the start of
 * another's (src/resources/lesson.test.ts holds it).
 */
export type LessonIndex<Id extends string = string> = Readonly<Record<Id, IndexEntry>>;

/**
 * The index of `lessons`, in their order: each one's lines leave the others
 * of its side. Throws when another lesson of its side plays all of one's moves.
 */
export function lessonIndex(lessons: readonly Lesson[]): LessonIndex {
  const lines = new Map<Lesson, Uci[][]>(lessons.map((lesson) => [lesson, []]));
  for (const side of COLORS) {
    const ofSide = lessons.filter((lesson) => lesson.side === side);
    if (ofSide.length) walkShared(ofSide, [], new Set(), lines);
  }
  const unpicked = lessons.filter((lesson) => lines.get(lesson)!.length === 0);
  if (unpicked.length) {
    const ids = unpicked.map(({ id }) => id).join(', ');
    throw new Error(`No moves pick ${ids}: another lesson of its side plays all of them`);
  }
  const variations = new Map(
    lessons.map((lesson) => [lesson, variationLines(lesson, lines.get(lesson)!)]),
  );
  const places = new Map(
    COLORS.flatMap((side) => {
      const ofSide = lessons.filter((lesson) => lesson.side === side);
      return placesOf(
        ofSide,
        ofSide.flatMap((lesson) => lines.get(lesson)!),
      );
    }),
  );
  return Object.fromEntries(
    lessons.map((lesson) => {
      const { id, title, side, sources } = lesson;
      const picking = lines.get(lesson)!;
      const picks = picking.map((line) => ({
        moves: line,
        picked: positionHash(lineKeys(line).at(-1)!),
        lineEnds: lineEndsPast(lesson, line),
      }));
      const host = lessons.find((other) => other.id === lesson.branchOf);
      return [
        id,
        {
          title,
          side,
          sources,
          lines: picks,
          variations: variations.get(lesson)!,
          ...(host && { branchOf: branchPlace(lesson, picking, host, variations.get(host)!) }),
          guide: places.get(lesson)!,
        },
      ];
    }),
  );
}

/**
 * The part of each of `lessons`, all of one side's, in the side's table of
 * guides; `picks` are the lines that pick them.
 */
function placesOf(
  lessons: readonly Lesson[],
  picks: readonly Uci[][],
): (readonly [Lesson, GuidePlaces])[] {
  const having = lessonsHaving(lessons);
  const early = [...earlyPositions(lessons, picks)].filter((key) => having.has(key));
  const guides = withLineEnds(lessons, having);
  // Several guides' lines may end where none has moves: each is passed there.
  const table = new Set([...sharedPositions(guides), ...early, ...guideChanges(guides)]);
  return lessons.map((lesson) => {
    const hashes = (listed: (key: PositionKey) => boolean) =>
      [...table].filter(listed).map(positionHash).sort();
    return [
      lesson,
      {
        moves: hashes((key) => !!entryWithMoves(lesson, key)),
        ends: hashes((key) => linePlace(lesson, key) === 'end'),
      },
    ];
  });
}

/** The positions on the lines that pick a lesson (`picks`), before their last move. */
const beforePicks = (picks: readonly (readonly Uci[])[]) =>
  new Set(picks.flatMap((line) => lineKeys(line).slice(0, -1)));

/** Whether lessons are of more than one opening, by each one's: the lesson it branches from, or itself. */
const severalOpenings = (openings: readonly string[]) => new Set(openings).size > 1;

/** The positions several of a side's guides have, by each position's `guides` (from `lessonsHaving`). */
export const sharedPositions = (
  guides: ReadonlyMap<PositionKey, readonly Lesson[]>,
): ReadonlySet<PositionKey> =>
  new Set([...guides].flatMap(([key, there]) => (there.length > 1 ? [key] : [])));

/**
 * The lessons of `lessons`, all of one side's, whose guides have moves for
 * each position, in the order a game goes on in them (`hostsFirst`).
 */
export function lessonsHaving(
  lessons: readonly Lesson[],
): ReadonlyMap<PositionKey, readonly Lesson[]> {
  const having = new Map<PositionKey, Lesson[]>();
  for (const lesson of hostsFirst(lessons)) {
    for (const [key, { moves }] of Object.entries(lesson.positions)) {
      if (!moves.length) continue;
      const there = having.get(key);
      if (there) there.push(lesson);
      else having.set(key, [lesson]);
    }
  }
  return having;
}

/**
 * `having` (`lessonsHaving` of `lessons`) and the positions guides know
 * (`guideKnows`) but none has moves for, each with those whose line ends there.
 */
function withLineEnds(
  lessons: readonly Lesson[],
  having: ReadonlyMap<PositionKey, readonly Lesson[]>,
): ReadonlyMap<PositionKey, readonly Lesson[]> {
  const guides = new Map(having);
  for (const lesson of hostsFirst(lessons)) {
    for (const key of [...Object.keys(lesson.positions), ...impliedEnds(lesson).keys()]) {
      if (!having.has(key)) guides.set(key, [...(guides.get(key) ?? []), lesson]);
    }
  }
  return guides;
}

/**
 * Each position of `guides` (`withLineEnds`) that a legal move gets to from one
 * with other guides. Any legal move counts, the guide's last on a line or one
 * it doesn't have.
 */
function* guideChanges(guides: ReadonlyMap<PositionKey, readonly Lesson[]>) {
  for (const [from, before] of guides) {
    for (const key of nextPositions(from)) {
      const after = guides.get(key);
      // Both are in `hostsFirst`'s order.
      const same =
        after?.length === before.length && after.every((lesson, n) => lesson === before[n]);
      if (after && !same) yield key;
    }
  }
}

/**
 * The positions a guide of `lessons`, all of one side's, gets to within
 * `EARLY_PLIES` moves of the start, and those on the lines that pick a lesson
 * (`picks`) or a move off them.
 */
function earlyPositions(
  lessons: readonly Lesson[],
  picks: readonly Uci[][],
): ReadonlySet<PositionKey> {
  const before = beforePicks(picks);
  // A move off the lines that pick a lesson, however late: 1.e4 e5 2.Nf3 Nc6 3.Bc4 Bc5 4.d3, the Italian.
  const early = new Set([...before, ...[...before].flatMap(nextPositions)]);
  for (const lesson of lessons) for (const key of firstPositions(lesson)) early.add(key);
  return early;
}

/** The positions `lesson`'s guide has moves for within `EARLY_PLIES` moves of the start. */
function firstPositions(lesson: Lesson): ReadonlySet<PositionKey> {
  const found = new Set<PositionKey>();
  let reached = new Set([positionKey(parsePosition(lesson.start)!)]);
  for (let ply = 0; ply <= EARLY_PLIES; ply++) {
    const next = new Set<PositionKey>();
    for (const key of reached) {
      const entry = entryWithMoves(lesson, key);
      if (!entry || found.has(key)) continue;
      found.add(key);
      for (const { uci } of entry.moves) next.add(keyPast(key, uci));
    }
    reached = next;
  }
  return found;
}

/**
 * `lessons` with those that branch from another (`Lesson.branchOf`) last: of
 * several with moves for a position, a game goes on in the first. Example:
 * the Italian rather than the Evans Gambit, which a later move of it picks.
 */
const hostsFirst = <L extends { readonly branchOf?: unknown }>(lessons: readonly L[]) =>
  [...lessons].sort((a, b) => Number(!!a.branchOf) - Number(!!b.branchOf));

/** Those of the lessons `ids` in the index, in the order a game goes on in them (`hostsFirst`). */
export const inGuideOrder = (index: LessonIndex, ids: ReadonlySet<string>): readonly string[] =>
  hostsFirst(Object.entries(index).map(([id, { branchOf }]) => ({ id, branchOf })))
    .map(({ id }) => id)
    .filter((id) => ids.has(id));

/** The position after each legal move at `key`. */
export function nextPositions(key: PositionKey): PositionKey[] {
  const pos = readPositionKey(key)!;
  return legalMoves(pos).map((move) => positionKey(afterMove(pos, move)));
}

/**
 * Where `lesson`, picked by `picks`, branches from `host` (`Lesson.branchOf`):
 * the variation of `host`'s position where those lines part from the shared
 * ones, or its nearest ancestor among `kept`, those the index keeps of it.
 * Throws when `host` plays the other side, branches from a lesson itself (so
 * the list holds every lesson once), or its guide doesn't reach there.
 */
function branchPlace(
  lesson: Lesson,
  picks: readonly Uci[][],
  host: Lesson,
  kept: readonly IndexVariation[],
): BranchPlace {
  const refuse = (why: string) => new Error(`${lesson.id} branches from ${host.id}, ${why}`);
  if (host.side !== lesson.side) throw refuse('a lesson of the other side');
  if (host.branchOf !== undefined) throw refuse('which branches from a lesson itself');
  const shared = beforePicking(picks);
  const at = host.positions[lineKeys(shared).at(-1)!]?.variation;
  if (at === undefined) throw refuse("whose guide doesn't reach where it starts");
  // The index keeps the opening itself, the path's first.
  const { id: variation } = variationPath(host, at)
    .filter(({ id }) => kept.some((variation) => variation.id === id))
    .at(-1)!;
  return { lesson: host.id, variation, ply: shared.length };
}

/**
 * Follows the guide moves `sharing` all play after `line`, at the learner's
 * turns only their book moves (a move a guide warns against picks nothing): a
 * move only one of them plays ends a line of its; one several play goes on. A
 * position the line passed twice ends nothing.
 */
function walkShared(
  sharing: readonly Lesson[],
  line: readonly Uci[],
  passed: ReadonlySet<PositionKey>,
  lines: Map<Lesson, Uci[][]>,
) {
  const key = lineKeys(line).at(-1)!;
  if (passed.has(key)) return;
  // `lessonIndex` walks each side's lessons apart, so they all share one side.
  const learnerMoves = readPositionKey(key)!.turn === sharing[0].side;
  const movesOf = (lesson: Lesson) =>
    (lesson.positions[key]?.moves ?? []).filter((move) => inCleanRun(move, learnerMoves));
  const ucis = new Set(sharing.flatMap((lesson) => movesOf(lesson).map(({ uci }) => uci)));
  for (const uci of ucis) {
    const playing = sharing.filter((lesson) => movesOf(lesson).some((move) => move.uci === uci));
    if (playing.length === 1) lines.get(playing[0])!.push([...line, uci]);
    else walkShared(playing, [...line, uci], new Set(passed).add(key), lines);
  }
}

/**
 * Each variation of `lesson` its guide reaches through one of the lines that
 * pick it (`picks`), in the file's order, with the line into it that games
 * play most often (`likeliestInto`). A variation is looked for past its
 * parent's line first, so the list can show it carrying on from its parent,
 * then past `picks`; the learner plays a move that isn't a book move only
 * where no line of book moves from either reaches it. The opening itself is
 * always kept, so the variations form one tree.
 */
function variationLines(lesson: Lesson, picks: readonly Uci[][]): IndexVariation[] {
  const found = new Map<VariationId, Uci[] | undefined>();
  const lineOf = (id: VariationId): Uci[] | undefined => {
    if (found.has(id)) return found.get(id);
    found.set(id, undefined); // A parent loop finds nothing.
    const { parent } = lesson.variations[id];
    const after = parent === undefined ? undefined : lineOf(parent);
    const reach = (starts: readonly (readonly Uci[])[], bookOnly: boolean) =>
      likeliestInto(lesson, id, starts, bookOnly);
    // In order: book moves past the parent's line, then past `picks`; any move,
    // the same; the opening itself at the first line that picks it.
    const line =
      (after && reach([after], true)) ??
      reach(picks, true) ??
      (after && reach([after], false)) ??
      reach(picks, false) ??
      (parent === undefined ? [...picks[0]] : undefined);
    found.set(id, line);
    return line;
  };
  // A variation left out passes its children to its nearest ancestor kept.
  const keptAncestor = (id?: VariationId): VariationId | undefined =>
    id === undefined || lineOf(id) ? id : keptAncestor(lesson.variations[id].parent);
  return Object.entries(lesson.variations).flatMap(([id, variation]) => {
    const moves = lineOf(id);
    if (!moves) return [];
    const parent = keptAncestor(variation.parent);
    return [{ id, name: variation.name, ...(parent && { parent }), moves }];
  });
}

/**
 * The line of the guide's moves from one of `starts` into a position of
 * `variation` that games play most often: the product of each move's share
 * of its position's games (`moveShares`). Best first, so the first position
 * of `variation` reached is the likeliest; every move past it only lowers
 * the share. With `bookOnly` the learner plays only book moves past the
 * starts; a start may already hold one outside the book (`startShare`).
 */
function likeliestInto(
  lesson: Lesson,
  variation: VariationId,
  starts: readonly (readonly Uci[])[],
  bookOnly: boolean,
): Uci[] | undefined {
  const reached = new Set<PositionKey>();
  const queue = new LikeliestFirst<Walked>((walked) => walked.share);
  // Each start counts as often as games play it, so a rare line that picks
  // the lesson (1.e4 e5 2.Qf3) doesn't open a variation the main lines reach.
  for (const line of starts) {
    const pos = Chess.default();
    let share = 1;
    let legal = true;
    for (const uci of line) {
      share *= startShare(lesson, pos, uci, bookOnly); // Where it's played, so before playing it.
      legal = !!playMove(pos, uci);
      if (!legal) break;
    }
    if (legal) queue.push({ line: [...line], pos, share });
  }
  for (let next = queue.pop(); next; next = queue.pop()) {
    const { line, pos, share } = next;
    const key = positionKey(pos);
    const here = lesson.positions[key];
    if (!here || reached.has(key)) continue;
    if (here.variation === variation) return line;
    reached.add(key);
    for (const move of sharesAt(lesson, pos, bookOnly)) {
      const played = pos.clone();
      if (playMove(played, move.uci))
        queue.push({ line: [...line, move.uci], pos: played, share: share * move.share });
    }
  }
  return undefined;
}

/**
 * The share of the games at `pos` of `uci`, a move of a line `likeliestInto`
 * starts from: as `sharesAt` gives it, or, for a learner's move outside the
 * book (a line the search for any move found), its share among all the
 * moves there; 0 for a move the lesson doesn't have there.
 */
function startShare(lesson: Lesson, pos: Chess, uci: Uci, bookOnly: boolean): number {
  const shareIn = (only: boolean) =>
    sharesAt(lesson, pos, only).find((move) => move.uci === uci)?.share;
  return shareIn(bookOnly) ?? (bookOnly ? shareIn(false) : undefined) ?? 0;
}

/**
 * The moves `likeliestInto` follows from `pos` (none off `lesson`), each
 * with its share of the games (`moveShares`). The learner plays the book,
 * however rarely games do: with `bookOnly`, only its book moves share the
 * games, where it has any.
 */
function sharesAt(lesson: Lesson, pos: Chess, bookOnly: boolean) {
  const here = lesson.positions[positionKey(pos)];
  if (!here) return [];
  const learner = pos.turn === lesson.side;
  const booked = learner && here.moves.some(({ book }) => book) && bookOnly;
  const moves = booked ? here.moves.filter(({ book }) => book) : here.moves;
  // The book moves share the learner's games among themselves, however rarely games play them.
  const shares = moveShares(moves, booked ? undefined : positionGames(here, 'all'));
  return moves.map(({ uci }, i) => ({ uci, share: shares[i] }));
}

/**
 * Each move's share of the games played from its position, over every rating
 * band (`moveShare`, of `total` where measured): a move without counts beside
 * moves with them has almost none. Where no move has counts they split the
 * games equally, so a line through many choices nobody counted doesn't beat one
 * whose moves games play; of two as likely, the shorter wins, then the one
 * through the guide's earlier moves.
 */
function moveShares(moves: readonly LessonMove[], total?: number): number[] {
  const games = moves.map((move) => moveGames(move, 'all') ?? 0);
  const listed = games.reduce((sum, count) => sum + count, 0);
  if (listed === 0) return moves.map(() => 1 / moves.length);
  return games.map((count) => moveShare(Math.max(count, UNCOUNTED_GAMES), listed, total) ?? 0);
}

/**
 * The games a move without counts beside moves with them is reckoned at: less
 * than one, so it comes after every move played in a game at its position,
 * but reachable.
 */
const UNCOUNTED_GAMES = 1e-3;

/** `OpeningLine.lineEnds` for `moves` in `lesson`. */
function lineEndsPast(lesson: Lesson, moves: readonly Uci[]): string[] {
  const keys = lineKeys(moves);
  const clean = moves.every((uci, n) =>
    inCleanRun(
      lesson.positions[keys[n]].moves.find((move) => move.uci === uci)!,
      parsePositionKey(keys[n])!.turn === lesson.side,
    ),
  );
  return clean ? cleanEndHashes(lesson, keys.at(-1)!) : [];
}

/** Whether `line` begins with every move of `start`. */
export const startsWith = (line: readonly Uci[], start: readonly Uci[]) =>
  start.length <= line.length && start.every((uci, i) => line[i] === uci);

/** How many moves `a` and `b` share from the start. */
export function sharedMoves(a: readonly Uci[], b: readonly Uci[]): number {
  let n = 0;
  while (n < a.length && n < b.length && a[n] === b[n]) n++;
  return n;
}

/**
 * The moves every line that picks a lesson (`picks`) plays before its last:
 * where they leave the lessons that share them.
 */
export const beforePicking = (picks: readonly (readonly Uci[])[]) =>
  picks.map((line) => line.slice(0, -1)).reduce((a, b) => a.slice(0, sharedMoves(a, b)));

/** Whether `a` and `b` are the same line. */
export const sameLine = (a: readonly Uci[], b: readonly Uci[]) =>
  a.length === b.length && startsWith(a, b);

/** Each line of `side`'s lessons, with the lesson it picks. */
const linesOf = <Id extends string>(index: LessonIndex<Id>, side: Color): OpeningRow<Id>[] =>
  (Object.keys(index) as Id[]).flatMap((id) =>
    index[id].side === side ? index[id].lines.map((line) => ({ id, line })) : [],
  );

/** What guides a game is in at one of its positions (`GuidePlaces`). */
export interface PathStep<Id extends string = string> {
  readonly key: PositionKey;
  /**
   * The opening is picked here (`openingRows`): the board lists the openings,
   * whichever moves led here. Not where the guide of an opening already picked knows the
   * position too, unless the game is back where it picked.
   */
  readonly picking: boolean;
  /**
   * The position's guides, first one first (`hostsFirst`), as the table has them
   * (`GuidePlaces`). At a position it doesn't list, which may be in one guide or none, all those
   * the game came through, the latest first: 1.e4 e6 2.d4 c5 ends a line of the Sicilian, and
   * 3.e5 d5 is the French's again. None while picking, nor before the game gets to
   * a guide. Then the lesson `named` here, if it isn't one of them.
   */
  readonly guides: readonly Id[];
  /** The lessons with a line that ends here; undefined at a position the table doesn't list. */
  readonly ends?: readonly Id[];
  /** Several guides have moves here, so the side's shared file has what each says. Not while picking. */
  readonly shared: boolean;
  /**
   * The opening the game is in: the one a line ending here picks, else the one it
   * came through if its guide has the position, else the first of `guides`. At a
   * position the table doesn't list, the one of `guides` that has it, once their lessons have
   * loaded (`knownPath`), else the one before. None where there are none.
   */
  readonly opening?: Id;
  /** The lesson the page names here in place of `opening` (`namedPath`). */
  readonly named?: Id;
}

/** The guides a game of `side` goes through. */
export interface GuidePath<Id extends string = string> {
  readonly side: Color;
  /** After each number of moves, from none. */
  readonly steps: readonly PathStep<Id>[];
  /** The lesson of `namedPath`, which the page names at every step, also those before it is named. */
  readonly named?: Id;
}

/**
 * The guides of `side`'s lessons that `line` goes through. Example: 1.e4 e5
 * 2.Nf3 Nf6 picks the Boden-Kieseritzky, whose guide has no move after 3.Bc4
 * Nc6, a position of the Italian's: from there it is the Italian. The same
 * answer for the same array of moves.
 */
export function guidePath<Id extends string>(
  index: LessonIndex<Id>,
  side: Color,
  line: readonly Uci[],
): GuidePath<Id> {
  let ofIndex = pathsFound.get(index);
  if (!ofIndex) pathsFound.set(index, (ofIndex = new WeakMap()));
  return cached(ofIndex, line, side, () => findPath(index, side, line)) as GuidePath<Id>;
}

/** `guidePath`'s answers by the game's moves, which a page asks for several times at each render. */
const pathsFound = new WeakMap<LessonIndex, WeakMap<readonly Uci[], Map<string, GuidePath>>>();

/** `guidePath`, worked out. */
function findPath<Id extends string>(
  index: LessonIndex<Id>,
  side: Color,
  line: readonly Uci[],
): GuidePath<Id> {
  const steps: PathStep<Id>[] = [];
  const pos = Chess.default();
  for (let ply = 0; ply <= line.length; ply++) {
    // The page plays only legal moves, so `playLine`'s check and SAN are skipped: a list of
    // imported games asks this of every whole game as it draws.
    if (ply > 0) playUnchecked(pos, line[ply - 1]);
    steps.push(nextStep(index, side, steps, positionKey(pos)));
  }
  return { side, steps };
}

/** The lessons loaded, by id. */
export type LoadedLessons = Readonly<Partial<Record<string, Lesson>>>;

/**
 * `path` with the openings its `lessons` tell, which the index can't: which guide has a position the
 * table doesn't list. Example: as Black, 1.e4 e6 2.d4 c5 3.e5 d5 is in the Sicilian, whose line
 * 2...c5 ends, until the French's lesson says it has the position.
 */
export function knownPath<Id extends string>(
  index: LessonIndex<Id>,
  path: GuidePath<Id>,
  lessons: LoadedLessons,
): GuidePath<Id> {
  const { side, named } = path;
  const steps: PathStep<Id>[] = [];
  for (const { key } of path.steps) steps.push(nextStep(index, side, steps, key, lessons));
  if (named === undefined) return { side, steps };
  const isNamed = (step: PathStep<Id>) => step.named !== undefined;
  const from = path.steps.findIndex(isNamed);
  const to = path.steps.findLastIndex(isNamed) + 1;
  return namedPath({ side, steps }, named, from === -1 ? to : from, to);
}

/** What guides a game of `side`, which got through `steps`, is in at `key`, its next position, as far as the index and `lessons` tell. */
function nextStep<Id extends string>(
  index: LessonIndex<Id>,
  side: Color,
  steps: readonly PathStep<Id>[],
  key: PositionKey,
  lessons: LoadedLessons = {},
): PathStep<Id> {
  const { moves, ends, picked } = guideTable(index, side);
  const from = steps.at(-1);
  const hash = positionHash(key);
  const having = moves.get(hash);
  const ending = ends.get(hash);
  if (openingRows(index, side).has(key)) {
    // An opening once picked goes on where its guide knows a position others pick from: 1.e4 e5
    // 2.Bc4 Bc5 3.Nf3 Nc6 stays in the Open Game, whose opponent replies. Not back where the game
    // has picked, as when the pieces go home: there it picks again.
    const last = from?.opening;
    const known = last !== undefined && (having?.includes(last) || ending?.includes(last));
    const back = steps.some((step) => step.picking && step.key === key);
    if (!known || back) return { key, picking: true, guides: [], shared: false };
  }
  const guides = having ?? ending;
  if (!guides) {
    const through = cameThrough(steps);
    const has = (id: Id) => !!lessons[id] && !!entryWithMoves(lessons[id], key);
    const opening = through.find(has) ?? from?.opening;
    return { key, picking: false, guides: through, shared: false, opening };
  }
  const through = guides.find((id) => id === from?.opening);
  return {
    key,
    picking: false,
    guides,
    ends: ending ?? [],
    shared: guides.length > 1 && !!having,
    opening: picked.get(hash) ?? through ?? guides[0],
  };
}

/** The guides a game that got through `steps` has been in, the latest first. */
function cameThrough<Id extends string>(steps: readonly PathStep<Id>[]): readonly Id[] {
  const last = steps.at(-1);
  // A step the table doesn't list, which has no `ends`, holds them all already.
  if (!last || (!last.picking && !last.ends)) return last?.guides ?? [];
  return [...new Set([...steps].reverse().flatMap(({ guides }) => guides))];
}

/** What guides the game of `path` would be in at `key`, reached by a move after its first `ply`, as far as `lessons` tell. */
export const stepAfter = <Id extends string>(
  index: LessonIndex<Id>,
  { side, steps }: GuidePath<Id>,
  ply: number,
  key: PositionKey,
  lessons?: LoadedLessons,
): PathStep<Id> => nextStep(index, side, steps.slice(0, ply + 1), key, lessons);

/** The path of a game of `line` that is all in lesson `id`'s guide, whatever the index says of its positions. */
export const pathAlone = (id: string, side: Color, line: readonly Uci[]): GuidePath => ({
  side,
  steps: lineKeys(line).map((key) => ({
    key,
    picking: false,
    guides: [id],
    shared: false,
    opening: id,
  })),
});

/** `side`'s table of guides: the lessons at each position it lists, by its hash, in the order of `hostsFirst`. */
interface GuideTable<Id extends string> {
  readonly moves: ReadonlyMap<string, readonly Id[]>;
  readonly ends: ReadonlyMap<string, readonly Id[]>;
  /** The hashes of `moves` that more than one opening has (`severalOpenings`). */
  readonly several: ReadonlySet<string>;
  /** The lesson a line ending there picks (`OpeningLine.picked`). */
  readonly picked: ReadonlyMap<string, Id>;
}

const guideTable = <Id extends string>(index: LessonIndex<Id>, side: Color): GuideTable<Id> =>
  cached(tables as WeakMap<LessonIndex<Id>, Map<string, GuideTable<Id>>>, index, side, () => {
    const ofSide = (Object.keys(index) as Id[])
      .filter((id) => index[id].side === side)
      .map((id) => ({ id, ...index[id] }));
    const table = { moves: new Map<string, Id[]>(), ends: new Map<string, Id[]>() };
    const picked = new Map<string, Id>();
    for (const { id, guide, lines } of hostsFirst(ofSide)) {
      for (const part of ['moves', 'ends'] as const)
        for (const hash of guide[part])
          table[part].set(hash, [...(table[part].get(hash) ?? []), id]);
      for (const line of lines) if (!picked.has(line.picked)) picked.set(line.picked, id);
    }
    const several = [...table.moves].flatMap(([hash, ids]) =>
      severalOpenings(ids.map((id) => index[id].branchOf?.lesson ?? id)) ? [hash] : [],
    );
    return { ...table, several: new Set(several), picked };
  });
const tables = new WeakMap<LessonIndex, Map<string, GuideTable<string>>>();

/**
 * `path` with the page naming `id` from its ply `from` until `to`, or wherever the game goes
 * from there, except where an opening is picked: the lesson of an opportunity
 * opened from its list, or the one a review judges a game by. The same object
 * for the same path, lesson and plies.
 */
export const namedPath = <Id extends string>(
  path: GuidePath<Id>,
  id: Id,
  from = 0,
  to = path.steps.length,
): GuidePath<Id> =>
  cached(namedPaths, path, `${id} ${from} ${to}`, () => ({
    ...path,
    named: id,
    steps: path.steps.map((step, ply) => {
      if (step.picking || ply < from || ply >= to) return step;
      const guides = step.guides.includes(id as Id) ? step.guides : [...step.guides, id];
      return { ...step, guides, named: id };
    }),
  })) as GuidePath<Id>;
const namedPaths = new WeakMap<GuidePath, Map<string, GuidePath>>();

/** The first ply at which the game of `path` is in lesson `id`; undefined where it never is. */
export function plyOf<Id extends string>({ steps }: GuidePath<Id>, id: Id): number | undefined {
  const ply = steps.findIndex(({ opening }) => opening === id);
  return ply === -1 ? undefined : ply;
}

/**
 * The plies, `from` until `to`, of the positions in a row that the guide of lesson `id` has,
 * though the game of `path` is in another there: those the board is at after `ply` moves, else the
 * next ones ahead. Undefined where the game has left the guide for good by then, or never got to
 * it. Example: 1.d4 Nf6 is a position of the Blackmar-Diemer too, until the London's 2.Bf4.
 */
export function guideStretch<Id extends string>(
  { steps }: GuidePath<Id>,
  id: Id,
  ply: number,
): { readonly from: number; readonly to: number } | undefined {
  let from: number | undefined;
  let goesOn = false;
  for (const [n, { picking, guides, ends }] of steps.entries()) {
    // Where an opening is picked no guide speaks, so the game leaves none there.
    if (picking) continue;
    // A position the table doesn't list has every guide the game came through, also those it has
    // left, or whose line ended where another's went on.
    goesOn = guides.includes(id) && (!!ends || goesOn);
    if (goesOn || ends?.includes(id)) from ??= n;
    else {
      if (from !== undefined && n > ply) return { from, to: n };
      from = undefined;
    }
  }
  return from === undefined ? undefined : { from, to: steps.length };
}

/** Whether lesson `id` is among the guides of a position of the game of `path`, though the game may be in another there. */
export const hasGuide = ({ steps }: GuidePath, id: string) =>
  steps.some(({ guides }) => guides.includes(id));

/** Whether `path` goes through lesson `id`: the game is in it at one of its positions. */
export const goesThrough = <Id extends string>(path: GuidePath<Id>, id: Id) =>
  plyOf(path, id) !== undefined;

/**
 * The opening the page names after `ply` moves of `path`: the one the game is in,
 * unless `namedPath` names another. None while picking, or before any guide.
 */
export const openingAt = <Id extends string>({ steps }: GuidePath<Id>, ply: number) =>
  steps[ply].named ?? steps[ply].opening;

/** The opening `path` has got to; none before one is picked. One named stays, also back where one is picked. */
export const latestOpening = <Id extends string>(path: GuidePath<Id>) =>
  path.named ?? openingAt(path, path.steps.length - 1);

/** The opening the page names after `ply` moves of `path` or, where one is picked there, the one the game's next moves pick. */
const openingFrom = <Id extends string>(path: GuidePath<Id>, ply: number): Id | undefined => {
  const picked = pickedFrom(path, ply);
  return picked === undefined ? undefined : openingAt(path, picked);
};

/** The first ply from `ply` on where no opening is picked any more; none where `path` ends before. */
export function pickedFrom({ steps }: GuidePath, ply: number): number | undefined {
  let picked = ply;
  while (steps[picked]?.picking) picked++;
  return picked < steps.length ? picked : undefined;
}

/**
 * The lesson the page names, whose opened guide it shows, after `ply` moves of
 * `path`: the one named, whose opened guide stays wherever the game is stepped
 * to, else `openingFrom`.
 */
export const homeAt = <Id extends string>(path: GuidePath<Id>, ply: number): Id | undefined =>
  path.named ?? openingFrom(path, ply);

/** The first ply from which the page names what it does after `ply` moves of `path`. */
export function namedSince(path: GuidePath, ply: number): number {
  const opening = openingAt(path, ply);
  let since = ply;
  while (since > 0 && openingAt(path, since - 1) === opening) since--;
  return since;
}

/** The lesson of `side` that `line` has got to; none while one is still, or again, to pick. */
export const lessonOf = <Id extends string>(
  index: LessonIndex<Id>,
  side: Color,
  line: readonly Uci[],
): Id | undefined => latestOpening(guidePath(index, side, line));

/**
 * How many of the first moves of `path` pick the opening, which a Practice run
 * judges as no move of the learner's: all those to the first position with a
 * guide, 1.d4 e6 2.e4 to the French; before one, all to the last where the
 * opening is picked.
 */
export function pickingMoves(path: GuidePath): number {
  return firstGuidePly(path) ?? path.steps.findLastIndex(({ picking }) => picking);
}

/** The ply at which `path` gets to its first guide; undefined where it gets to none. */
export function firstGuidePly({ steps }: GuidePath): number | undefined {
  const ply = steps.findIndex(({ opening }) => opening !== undefined);
  return ply === -1 ? undefined : ply;
}

/** A line that picks an opening, with its lesson. */
interface OpeningRow<Id extends string> {
  readonly id: Id;
  readonly line: OpeningLine;
}

/**
 * The lines of `side`'s lessons through each position where the opening is picked, by the move they
 * play there, in the index's order: the positions on the lines that pick a lesson, before their
 * last move, while more than one opening has moves there, and the start always. A lesson that
 * branches from another counts as that one, so the opening is picked once only they go on: after
 * 1.e4 e5 2.Nf3 Nc6 3.Bc4 the Italian is, though a later move picks its Evans Gambit.
 */
type OpeningRows<Id extends string> = ReadonlyMap<
  PositionKey,
  ReadonlyMap<Uci, readonly OpeningRow<Id>[]>
>;

const openingRows = <Id extends string>(index: LessonIndex<Id>, side: Color): OpeningRows<Id> =>
  cached(rowsFound as WeakMap<LessonIndex<Id>, Map<string, OpeningRows<Id>>>, index, side, () => {
    const { several } = guideTable(index, side);
    const at = new Map<PositionKey, Map<Uci, OpeningRow<Id>[]>>();
    for (const row of linesOf(index, side)) {
      const keys = lineKeys(row.line.moves);
      for (const [n, uci] of row.line.moves.entries()) {
        // Where one opening is left, it is picked (`GuideTable.several`).
        if (n > 0 && !several.has(positionHash(keys[n]))) continue;
        const moves = at.get(keys[n]) ?? new Map<Uci, OpeningRow<Id>[]>();
        at.set(keys[n], moves.set(uci, [...(moves.get(uci) ?? []), row]));
      }
    }
    return at;
  });
const rowsFound = new WeakMap<LessonIndex, Map<string, OpeningRows<string>>>();

/** The lines of `side`'s lessons that play `uci` at `key`, where the opening is picked; none elsewhere. */
export const linesThrough = <Id extends string>(
  index: LessonIndex<Id>,
  side: Color,
  key: PositionKey,
  uci: Uci,
) => openingRows(index, side).get(key)?.get(uci) ?? [];

const lessonsOfRows = <Id extends string>(rows: Iterable<OpeningRow<Id>>): Id[] => [
  ...new Set(Array.from(rows, ({ id }) => id)),
];

/** The lessons of `side` that `uci` leads to from `key`, where the opening is picked. */
export const lessonsAfter = <Id extends string>(
  index: LessonIndex<Id>,
  side: Color,
  key: PositionKey,
  uci: Uci,
): Id[] => lessonsOfRows(linesThrough(index, side, key, uci));

/** The lessons a piece on `square` leads to from `key`, where the opening is picked. */
export const lessonsFrom = <Id extends string>(
  index: LessonIndex<Id>,
  side: Color,
  key: PositionKey,
  square: string,
): Id[] =>
  lessonsOfRows(
    [...(openingRows(index, side).get(key) ?? [])].flatMap(([uci, rows]) =>
      uci.startsWith(square) ? rows : [],
    ),
  );

/** Whether `path` gets to a position lesson `id`'s guide has, or its last position is on a line that picks it. */
export const leadsTo = <Id extends string>(index: LessonIndex<Id>, path: GuidePath<Id>, id: Id) =>
  goesThrough(path, id) ||
  hasGuide(path, id) ||
  index[id].lines.some(({ moves }) => lineKeys(moves).includes(path.steps.at(-1)!.key));

/** A move listed before a lesson is picked, naming the lessons it leads to. */
type OpeningMove = LessonMove & { readonly notes: readonly Note[] };

/**
 * The moves `side`'s lessons share and the moves that pick them, at each
 * position before a line picks one, each naming the lessons it leads to.
 * A learner's move is a book move where a clean run can go on through it.
 */
function openingMoves(index: LessonIndex, side: Color): [PositionKey, OpeningMove[]][] {
  return [...openingRows(index, side)].map(([key, moves]) => [
    key,
    [...moves].map(([uci, rows]) => ({
      uci,
      ...(keyTurn(key) === side && rows.some(({ line }) => line.lineEnds.length) && { book: true }),
      // A note object per move: the idea card tells notes apart by identity.
      notes: lessonsOfRows(rows).map((id) => ({ text: index[id].title })),
    })),
  ]);
}

/**
 * The id of `side`'s `openingsLesson`: one each, since the learner's progress
 * and finds there are kept under it, and a pass for one side says nothing of
 * the other's answers.
 */
export const openingsId = (side: Color) => `openings-${side}`;
/** Whether `lesson` is its side's `openingsLesson`: choices of a guide, not one. */
export const isOpenings = ({ id, side }: Pick<Lesson, 'id' | 'side'>) => id === openingsId(side);
/** `openingsLesson`'s one variation. */
const OPENINGS_VARIATION = 'openings';

/** The lessons that teach `side`, by id, and its openings before one is picked. */
export const sideLessons = (index: LessonIndex, side: Color): readonly string[] => [
  openingsId(side),
  ...Object.keys(index).filter((id) => index[id].side === side),
];

/** `openingsLesson`'s answers: one object each, as a loaded lesson is, since callers keep things by lesson. */
const openingsLessons = new WeakMap<LessonIndex, Map<string, Lesson>>();

/**
 * The lesson shown before an opening is picked: only the moves before a line
 * picks one of `side`'s lessons, the start's first. One per index and side.
 */
export const openingsLesson = (index: LessonIndex, side: Color): Lesson =>
  cached(openingsLessons, index, side, () => makeOpeningsLesson(index, side));

function makeOpeningsLesson(index: LessonIndex, side: Color): Lesson {
  const ofSide = Object.fromEntries(
    Object.entries(index).filter(([, entry]) => entry.side === side),
  );
  return {
    format: LESSON_FORMAT,
    id: openingsId(side),
    title: 'Openings',
    side,
    start: INITIAL_FEN,
    // Its moves are the lessons' lines, so it credits their sources.
    sources: sourcesOf(ofSide),
    variations: { [OPENINGS_VARIATION]: { name: 'Openings' } },
    positions: Object.fromEntries(
      openingMoves(index, side).map(([key, moves]) => [
        key,
        { variation: OPENINGS_VARIATION, moves },
      ]),
    ),
  };
}
