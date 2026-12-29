/**
 * The openings the app teaches, met at the start position for the side the
 * learner plays. Each lesson is picked by the moves that lead into it from
 * the start (`OpeningLine`): one move where no other lesson of its side
 * plays it (1.e4, the Caro-Kann), more where lessons share their first moves
 * (1.d4 d5 2.c4, the Slav, beside 1.d4 d5 2.Bf4, the anti-London). Until a
 * line picks one, the board shows those shared moves alone and the learner
 * plays both sides; every lesson lists them, so stepping back to them picks
 * another. Pure functions over the lesson index
 * (assets/lessons/index.json), like the rest of src/lesson/.
 *
 * A game also gets to a lesson by its positions, in another order than its
 * lines, and goes on from one lesson's guide into another's (`guidesOf`).
 */
import { Chess } from 'chessops/chess';
import { INITIAL_FEN } from 'chessops/fen';
import {
  afterMove,
  type Color,
  COLORS,
  keyPast,
  legalMoves,
  opposite,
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
import { moveGames, moveShare, positionGames, uncounted } from './share';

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
  /**
   * The `positionHash` of each early position that its guide has moves for: one
   * a guide of its side gets to within `EARLY_PLIES` moves of the start, or a
   * move off the lines that pick a lesson. A game that gets to one by another
   * order is in this guide too (`guidesOf`). Every lesson of the side that has
   * moves for one lists it, so a game leaves no guide that goes on there.
   */
  readonly early: readonly string[];
  /**
   * The same past the early ones, too many to list, for a game in its guide:
   * the positions one move from it that it has no moves for and another
   * lesson of its side has, each by its `positionHash`, with that lesson.
   */
  readonly joins?: Readonly<Record<string, string>>;
  /** Its part of its side's table of guides. */
  readonly guide: GuidePlaces;
}

/**
 * A lesson's part of its side's table of guides, which says what guides a game
 * is in. At a position whose hash is in any of the side's `moves` or `ends`,
 * they are the lessons with it in `moves`, or where none has, those with it in
 * `ends`. At any other position, they are those of a move before.
 *
 * So the table lists just the positions where they can change: those several of
 * the side's guides have moves for, those where the opening is picked, those of
 * `early`, and each guide's position or line end that a legal move gets to from
 * one with other guides. A game off every guide, past their line ends too, joins
 * one again only at a position of the table.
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
 * How many moves from the start `IndexEntry.early` follows the guides: far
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
          ...places.get(lesson)!,
        },
      ];
    }),
  );
}

/**
 * Where a game gets into the guide of each of `lessons`, all of one side's, by
 * its positions; `picks` are the lines that pick them.
 */
function placesOf(
  lessons: readonly Lesson[],
  picks: readonly Uci[][],
): (readonly [Lesson, Pick<IndexEntry, 'early' | 'joins' | 'guide'>])[] {
  const having = lessonsHaving(lessons);
  const picking = pickingPositions(picks);
  const early = new Set(earlyPositions(lessons, picking).filter((key) => having.has(key)));
  const table = new Set([...sharedPositions(having, picking), ...early]);
  const joins = new Map(lessons.map((lesson) => [lesson, new Map<string, string>()]));
  for (const { from, before, key, after } of guideChanges(withLineEnds(lessons, having))) {
    table.add(key);
    if (early.has(key) || !having.has(from) || !having.has(key)) continue;
    for (const lesson of before)
      if (!after.includes(lesson)) joins.get(lesson)!.set(positionHash(key), after[0].id);
  }
  return lessons.map((lesson) => {
    const hashes = (keys: Iterable<PositionKey>, listed: (key: PositionKey) => boolean) =>
      [...keys].filter(listed).map(positionHash).sort();
    const hasMoves = (key: PositionKey) => !!entryWithMoves(lesson, key);
    const joined = [...joins.get(lesson)!];
    return [
      lesson,
      {
        early: hashes(early, hasMoves),
        // In order of hash, so the file changes only where a join does.
        ...(joined.length > 0 && {
          joins: Object.fromEntries(joined.sort(([a], [b]) => (a < b ? -1 : 1))),
        }),
        guide: {
          moves: hashes(table, hasMoves),
          ends: hashes(table, (key) => linePlace(lesson, key) === 'end'),
        },
      },
    ];
  });
}

/** The positions where the opening is picked: those on the lines that pick a lesson (`picks`), before their last move. */
export const pickingPositions = (picks: readonly (readonly Uci[])[]) =>
  new Set(picks.flatMap((line) => lineKeys(line).slice(0, -1)));

/**
 * The positions a side's lessons share: those several of their guides have
 * moves for (`having`, from `lessonsHaving`), and those where the opening is
 * picked (`picking`, from `pickingPositions`).
 */
export function sharedPositions(
  having: ReadonlyMap<PositionKey, readonly Lesson[]>,
  picking: ReadonlySet<PositionKey>,
): ReadonlySet<PositionKey> {
  const several = [...having].filter(([, there]) => there.length > 1);
  return new Set([...picking, ...several.map(([key]) => key)]);
}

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
 * Each legal move between two positions of `guides` (`withLineEnds`) with other
 * guides: the position before it and the one after it, each with its guides. Any
 * legal move counts, the guide's last on a line or one it doesn't have.
 */
function* guideChanges(guides: ReadonlyMap<PositionKey, readonly Lesson[]>) {
  for (const [from, before] of guides) {
    for (const key of nextPositions(from)) {
      const after = guides.get(key);
      // Both are in `hostsFirst`'s order.
      const same =
        after?.length === before.length && after.every((lesson, n) => lesson === before[n]);
      if (after && !same) yield { from, before, key, after };
    }
  }
}

/**
 * The positions past the `picking` ones that a guide of `lessons`, all of one
 * side's, gets to within `EARLY_PLIES` moves of the start, or a move off the
 * lines that pick a lesson.
 */
function earlyPositions(
  lessons: readonly Lesson[],
  picking: ReadonlySet<PositionKey>,
): PositionKey[] {
  // A move off the lines that pick a lesson, however late: 1.e4 e5 2.Nf3 Nc6 3.Bc4 Bc5 4.d3, the Italian.
  const early = new Set([...picking].flatMap(nextPositions));
  for (const lesson of lessons) for (const key of firstPositions(lesson)) early.add(key);
  return [...early].filter((key) => !picking.has(key));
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

/** The position after each legal move at `key`. */
function nextPositions(key: PositionKey): PositionKey[] {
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

/** Whether the opening line `moves` and `line` agree as far as both go: `line` leads to it, or it picked `line`'s lesson. */
export const meets = (moves: readonly Uci[], line: readonly Uci[]) =>
  startsWith(moves, line) || startsWith(line, moves);

/** Each line of `side`'s lessons, with the lesson it picks. */
const linesOf = <Id extends string>(index: LessonIndex<Id>, side: Color) =>
  (Object.keys(index) as Id[]).flatMap((id) =>
    index[id].side === side ? index[id].lines.map((line) => ({ id, line })) : [],
  );

/** A guide a game goes through: the lesson, from the position after its first `ply` moves on. */
export interface GuideStretch<Id extends string = string> {
  readonly id: Id;
  readonly ply: number;
}

/**
 * The lessons of `side` whose guides `line` goes through, in order; none where
 * nothing picks one. A line it begins with picks the first, which it is in
 * from the start (`OpeningLine`); else the first position one has moves for
 * does, from there on: 1.d4 e6 2.e4 is the French. The game stays in a guide
 * while that has moves for the position, and past it until it reaches one
 * another has moves for (`IndexEntry.early`, `joins`). Example: 1.e4 e5 2.Nf3
 * Nf6 picks the Boden-Kieseritzky, whose guide has no move after 3.Bc4 Nc6, a
 * position of the Italian's: from there it is the Italian. The same answer
 * for the same array of moves.
 */
export function guidesOf<Id extends string>(
  index: LessonIndex<Id>,
  side: Color,
  line: readonly Uci[],
): readonly GuideStretch<Id>[] {
  let ofIndex = guidesFound.get(index);
  if (!ofIndex) guidesFound.set(index, (ofIndex = new WeakMap()));
  return cached(ofIndex, line, side, () => findGuides(index, side, line)) as GuideStretch<Id>[];
}

/** `guidesOf` as `side`, or where that is none, as the other side. */
export function guidesOfEither<Id extends string>(
  index: LessonIndex<Id>,
  side: Color,
  line: readonly Uci[],
): readonly GuideStretch<Id>[] {
  const own = guidesOf(index, side, line);
  return own.length ? own : guidesOf(index, opposite(side), line);
}

/** `guidesOf`'s answers by the game's moves, which a page asks for several times at each render. */
const guidesFound = new WeakMap<
  LessonIndex,
  WeakMap<readonly Uci[], Map<string, readonly GuideStretch[]>>
>();

/** `guidesOf`, worked out. */
function findGuides<Id extends string>(
  index: LessonIndex<Id>,
  side: Color,
  line: readonly Uci[],
): readonly GuideStretch<Id>[] {
  const byLine = linesOf(index, side).find(({ line: { moves } }) => startsWith(line, moves));
  const early = earlyLessons(index, side);
  const guides: GuideStretch<Id>[] = byLine ? [{ id: byLine.id, ply: 0 }] : [];
  const pos = Chess.default();
  for (let ply = 0; ply <= line.length; ply++) {
    // The page plays only legal moves, so `playLine`'s check and SAN are skipped: a list of
    // imported games asks this of every whole game as it draws.
    if (ply > 0) playUnchecked(pos, line[ply - 1]);
    // The line that picks a lesson picks it whichever others have its positions.
    if (!byLine || ply > byLine.line.moves.length) {
      const last = guides.at(-1)?.id;
      const hash = positionHash(positionKey(pos));
      const having = early.get(hash);
      const next = having
        ? (having.find((id) => id === last) ?? having[0])
        : last && (index[last].joins?.[hash] as Id | undefined);
      if (next && next !== last) guides.push({ id: next, ply });
    }
  }
  return guides;
}

/** The lessons of `side` that have each early position (`IndexEntry.early`), by its hash (`hostsFirst`). */
const earlyLessons = <Id extends string>(index: LessonIndex<Id>, side: Color) =>
  cached(
    earlyFound as WeakMap<LessonIndex<Id>, Map<string, ReadonlyMap<string, Id[]>>>,
    index,
    side,
    () => {
      const ofSide = (Object.keys(index) as Id[])
        .filter((id) => index[id].side === side)
        .map((id) => ({ id, early: index[id].early, branchOf: index[id].branchOf }));
      const found = new Map<string, Id[]>();
      for (const { id, early } of hostsFirst(ofSide))
        for (const hash of early) found.set(hash, [...(found.get(hash) ?? []), id]);
      return found;
    },
  );
const earlyFound = new WeakMap<LessonIndex, Map<string, ReadonlyMap<string, string[]>>>();

/** The place among `guides` of the one a game is in after `ply` moves; -1 before the first. */
export const guideIndexAt = (guides: readonly { readonly ply: number }[], ply: number): number =>
  guides.findLastIndex((guide) => guide.ply <= ply);

/** The one of `guides` a game is in after `ply` moves; none before the first. */
export const guideAt = <Guide extends { readonly ply: number }>(
  guides: readonly Guide[],
  ply: number,
): Guide | undefined => guides[guideIndexAt(guides, ply)];

/**
 * The lesson of `side` that `line` has got to (`guidesOf`); none before one
 * is picked.
 */
export const lessonOf = <Id extends string>(
  index: LessonIndex<Id>,
  side: Color,
  line: readonly Uci[],
): Id | undefined => guidesOf(index, side, line).at(-1)?.id;

/** The lessons of `side` whose guides have moves at `position` (its `positionHash`), as far as the table of guides goes (`GuidePlaces`). */
export const lessonsAt = <Id extends string>(
  index: LessonIndex<Id>,
  side: Color,
  position: string,
): readonly Id[] =>
  cached(
    foundAt as WeakMap<LessonIndex<Id>, Map<string, readonly Id[]>>,
    index,
    `${side} ${position}`,
    () =>
      (Object.keys(index) as Id[]).filter(
        (id) => index[id].side === side && index[id].guide.moves.includes(position),
      ),
  );
const foundAt = new WeakMap<LessonIndex, Map<string, readonly string[]>>();

/**
 * Whether `line` is among the moves `side`'s lessons share before a line
 * picks one, where the board lists the openings: the start, at least.
 */
export const isPicking = (index: LessonIndex, side: Color, line: readonly Uci[]) =>
  linesOf(index, side).some(
    ({ line: { moves } }) => moves.length > line.length && startsWith(moves, line),
  );

/**
 * How many of `line`'s first moves pick the opening: those played where
 * `isPicking` holds that go on along a lesson's line, which a Practice run
 * judges as no move of the learner's. A move that leaves every lesson isn't
 * one, unless the game then gets to a lesson by another order (`guidesOf`):
 * all the moves to there pick it, 1.d4 e6 2.e4 the French.
 */
export function pickingMoves(index: LessonIndex, side: Color, line: readonly Uci[]): number {
  const first = guidesOf(index, side, line)[0];
  // At 0 a line picks it, whose moves are counted below.
  if (first && first.ply > 0) return first.ply;
  let picks = 0;
  while (
    picks < line.length &&
    isPicking(index, side, line.slice(0, picks)) &&
    linesThrough(index, side, line.slice(0, picks + 1)).length > 0
  )
    picks++;
  return picks;
}

/**
 * The lines of `side`'s lessons that `line` still leads to, or the one that
 * picked its lesson, each with that lesson, in the index's order.
 */
export const linesThrough = <Id extends string>(
  index: LessonIndex<Id>,
  side: Color,
  line: readonly Uci[],
) => linesOf(index, side).filter(({ line: { moves } }) => meets(moves, line));

/** The lessons of `side` that `line` still leads to, or the one it picked, in the index's order. */
export function lessonsAfter<Id extends string>(
  index: LessonIndex<Id>,
  side: Color,
  line: readonly Uci[],
): Id[] {
  return [...new Set(linesThrough(index, side, line).map(({ id }) => id))];
}

/** The lessons a piece on `square` leads to from `line`, which the board shows while picking. */
export function lessonsFrom<Id extends string>(
  index: LessonIndex<Id>,
  side: Color,
  line: readonly Uci[],
  square: string,
): Id[] {
  return lessonsAfter(index, side, line).filter((id) =>
    index[id].lines.some(
      ({ moves }) => startsWith(moves, line) && moves[line.length]?.slice(0, 2) === square,
    ),
  );
}

/** A move listed before a lesson is picked, naming the lessons it leads to. */
type OpeningMove = LessonMove & { readonly notes: readonly Note[] };

/**
 * The moves `side`'s lessons share and the moves that pick them, at each
 * position before a line picks one, each naming the lessons it leads to.
 * A learner's move is a book move where a clean run can go on through it.
 */
function openingMoves(index: LessonIndex, side: Color): Map<PositionKey, OpeningMove[]> {
  const at = new Map<PositionKey, Map<Uci, { readonly ids: string[]; book: boolean }>>();
  for (const { id, line } of linesOf(index, side)) {
    const keys = lineKeys(line.moves);
    for (const [n, uci] of line.moves.entries()) {
      const key = keys[n];
      const moves = at.get(key) ?? new Map();
      at.set(key, moves);
      const found = moves.get(uci) ?? { ids: [], book: false };
      moves.set(uci, found);
      if (!found.ids.includes(id)) found.ids.push(id);
      // Lines play from the start, so white moves at even plies.
      found.book ||= line.lineEnds.length > 0 && (n % 2 === 0 ? 'white' : 'black') === side;
    }
  }
  return new Map(
    [...at].map(([key, moves]) => [
      key,
      [...moves].map(([uci, { ids, book }]) => ({
        uci,
        ...(book && { book }),
        // A note object per move: the idea card tells notes apart by identity.
        notes: ids.map((id) => ({ text: index[id].title })),
      })),
    ]),
  );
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
      [...openingMoves(index, side)].map(([key, moves]) => [
        key,
        { variation: OPENINGS_VARIATION, moves },
      ]),
    ),
  };
}

/**
 * `lesson` with the openings of its side listed where they are picked, so
 * the learner can step back and pick another; its own moves keep what the
 * file says of them, after the openings' notes, but not their counts (nor do
 * its other moves there), so the openings list in the index's order whichever
 * lesson is loaded. A person chosen to play against lists them by their games
 * and their level's instead (`againstPerson`).
 */
export function withOpenings(lesson: Lesson, index: LessonIndex): Lesson {
  const positions = { ...lesson.positions };
  for (const [key, openings] of openingMoves(index, lesson.side)) {
    const here = positions[key];
    if (!here) continue;
    const own = new Map(here.moves.map((move) => [move.uci, move]));
    const moves = openings.map((move) => {
      const file = own.get(move.uci);
      return file ? { ...uncounted(file), notes: [...move.notes, ...(file.notes ?? [])] } : move;
    });
    const rest = here.moves
      .filter(({ uci }) => !openings.some((move) => move.uci === uci))
      .map(uncounted);
    positions[key] = { ...here, moves: [...moves, ...rest] };
  }
  return { ...lesson, positions };
}
