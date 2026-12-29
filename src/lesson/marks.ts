/**
 * The progress marks on the candidate list's rows, read from those of every
 * lesson of the side together (`sideMarks`), so a position marked in one guide
 * is marked in each that has it. A row is seen once Explore has shown the
 * position its move leads to. It is passed once clean Practice runs have
 * reached every guide line end that counts through it (`cleanRun.ts`), in any
 * order of moves: a clean run plays only the learner's book moves, so the line
 * ends below a learner's non-book move never count, and that move's own row
 * can't be passed; nor do the ends below an opponent's rare reply. The same
 * walk steers a clean Practice run's opponent to the lines still to pass
 * (`steering`).
 */
import type { Color } from '@/game/replay';
import {
  type Mark,
  type MarkedPositions,
  marksOf,
  positionHash,
  type SavedProgress,
} from '@/progress/progress';

import { countedReplies, inCleanRun, walkClean } from './cleanRun';
import { type GuideSource, isLesson, type PlayedEnd } from './guides';
import { type BoardEnds, walkTraps, type WalkTraps } from './guideWalk';
import type { Lesson, LessonMove, PositionKey, Uci } from './lesson';
import { type LessonIndex, linesThrough, sideLessons } from './openings';
import { freshReply, type ReplyChoice } from './opponent';
import type { LessonOpportunities } from './opportunities';
import { guideRows, type OpportunityGuide } from './opportunityGuide';
import type { ModeState } from './practice';
import { type Candidate, entryWithMoves, guideMovesOf } from './select';
import type { LessonView } from './view';

/**
 * The marks of all of `side`'s lessons (`sideLessons`) together, which its rows
 * show and Practice steers by: a mark is a fact about a position, whichever
 * lesson earned it.
 */
export const sideMarks = (saved: SavedProgress, index: LessonIndex, side: Color) =>
  marksOf(saved, sideLessons(index, side));

/**
 * The marks earned with the board at `key`, each with its position and the
 * lesson it is saved under. Explore earns a seen one there in lesson `id`
 * wherever its guide has the position. A clean Practice run earns a passed one
 * for each line it played to its end (`ended`), lesson `id`'s or not: a move a
 * guide doesn't have passes nothing in it, though a line of it ends there.
 */
export function earnedMarks(
  id: string,
  { place, key }: Pick<LessonView, 'place' | 'key'>,
  mode: ModeState,
  ended: readonly PlayedEnd[],
): readonly (PlayedEnd & { readonly mark: Mark })[] {
  if (mode.mode === 'explore') return place === 'beyond' ? [] : [{ lesson: id, key, mark: 'seen' }];
  return mode.clean ? ended.map((end) => ({ ...end, mark: 'passed' })) : [];
}

/**
 * Each candidate row's mark, by its move; a row with neither is absent. Passed outranks
 * seen: a row is passed once every line end below it is, in each guide at the position whose
 * clean runs play the move.
 */
export function rowMarks(
  side: Color,
  progress: MarkedPositions,
  { key, guides, learnerToMove, candidates }: Pick<LessonView, ListedView>,
): ReadonlyMap<Uci, Mark> {
  const { seen, passed } = markSets(progress, side);
  return marksBy({ candidates }, ({ move: { uci }, next }) => {
    const listing = guideMovesOf(guides, key, uci);
    // A row that is no guide's, as one only a person played against plays, has the marks of where
    // it leads.
    const playing = listing.length
      ? listing.flatMap(({ guide, move }) => (inCleanRun(move, learnerToMove) ? [guide] : []))
      : guides.filter(isLesson);
    const ends = playing.map((guide) => endsPast(guide, passed, { key, uci, next }));
    return ends.includes('passed') && (!listing.length || !ends.includes('open'))
      ? 'passed'
      : seenMark(seen, next);
  });
}

/** What the marks of a position's rows are read from. */
type ListedView = 'key' | 'guides' | 'candidates' | 'learnerToMove';

/** Where the clean runs of `guide` past its move `uci` at `key`, to `next`, stand (`cleanEnds`): of its lesson, or the shared file's. */
function endsPast(
  guide: GuideSource,
  passed: ReadonlySet<string>,
  { key, uci, next }: { readonly key: PositionKey; readonly uci: Uci; readonly next: PositionKey },
): Ends {
  if (isLesson(guide)) return cleanEnds(guide, passed, next);
  return endsOf(guide.lineEnds[key]?.[uci] ?? [], passed);
}

/** Where line ends stand, by their `hashes`. */
const endsOf = (hashes: readonly string[], passed: ReadonlySet<string>): Ends =>
  !hashes.length ? 'none' : hashes.every((hash) => passed.has(hash)) ? 'passed' : 'open';

/**
 * Each opportunity's mark (src/lesson/opportunities.ts), in the list's
 * order: its move's row's mark at its position (`rowMarks`), so the list
 * and the rows agree. A set-up's move is the learner's entering move; a
 * mistake's, the other side's. Example: 6.Bg5 is passed once clean runs have
 * passed every line end below it.
 */
export function opportunityMarks(
  lesson: Lesson,
  progress: MarkedPositions,
  { setups, mistakes }: LessonOpportunities,
): { readonly setups: (Mark | undefined)[]; readonly mistakes: (Mark | undefined)[] } {
  const sets = markSets(progress, lesson.side);
  return {
    setups: setups.map(({ entering, key }) => moveMark(lesson, sets, entering, key, true)),
    mistakes: mistakes.map(({ move, next }) => moveMark(lesson, sets, move, next, false)),
  };
}

/**
 * A move's mark, to `next`: a clean run's move is passed once every line end
 * below it is, any move seen once shown.
 */
const moveMark = (
  lesson: Lesson,
  sets: MarkSets,
  move: LessonMove,
  next: PositionKey,
  learner: boolean,
): Mark | undefined =>
  inCleanRun(move, learner) ? reachedMark(lesson, sets, next) : seenMark(sets.seen, next);

/**
 * The mark of a clean run's move to `next`: passed once clean runs pass every
 * line end below it, else seen once shown.
 */
const reachedMark = (lesson: Lesson, { seen, passed }: MarkSets, next: PositionKey) =>
  cleanEnds(lesson, passed, next) === 'passed' ? 'passed' : seenMark(seen, next);

/**
 * Each row's mark in an opened opportunity's guide, by its id, as the
 * candidate rows': an opponent's reply is passed once clean runs in the
 * guide's `walk` (`guideWalk`) pass every line end below it, else seen once
 * shown. Example: 6.h3 is passed once Practice has played 6…Bxf2+ through
 * to the end of each line after it that counts.
 */
export function guideMarks(
  walk: Lesson,
  progress: MarkedPositions,
  guide: OpportunityGuide,
): ReadonlyMap<string, Mark> {
  const sets = markSets(progress, walk.side);
  const marks = new Map<string, Mark>();
  for (const row of guideRows(guide)) {
    // "Get there" (none) carries no mark.
    if (!row) continue;
    const mark = reachedMark(walk, sets, row.after);
    if (mark) marks.set(row.id, mark);
  }
  return marks;
}

/**
 * The marks of the rows listed before a lesson is picked (src/lesson/openings.ts),
 * by move, at `view`'s position: each row's from the lines of the index through
 * it, whichever moves led there and whichever lesson is loaded. A row is passed once every one of those lines is
 * (every line end it lists is passed), and seen once the position where one of
 * them picks its lesson is, since the moves before earn no marks. Passed
 * outranks seen, as in `rowMarks`, and the two agree (src/lesson/marks.test.ts
 * holds them to it).
 */
export function openingMarks(
  index: LessonIndex,
  side: Color,
  progress: MarkedPositions,
  view: Pick<LessonView, 'key' | 'candidates'>,
): ReadonlyMap<Uci, Mark> {
  const { seen, passed } = markSets(progress, side);
  return marksBy(view, ({ move: { uci } }) => {
    const lines = linesThrough(index, side, view.key, uci);
    const done = lines.every(({ line }) => endsOf(line.lineEnds, passed) === 'passed');
    if (lines.length > 0 && done) return 'passed';
    return lines.some(({ line: { picked } }) => seen.has(picked)) ? 'seen' : undefined;
  });
}

/** Each row's mark, as `mark` works it out; a row it gives none is absent. */
function marksBy(
  { candidates }: Pick<LessonView, 'candidates'>,
  mark: (candidate: Candidate) => Mark | undefined,
): ReadonlyMap<Uci, Mark> {
  const marks = new Map<Uci, Mark>();
  for (const candidate of candidates) {
    const found = mark(candidate);
    if (found) marks.set(candidate.move.uci, found);
  }
  return marks;
}

/** Seen once a lesson has shown the position `next` (its `positionHash` is in `seen`). */
const seenMark = (seen: ReadonlySet<string>, next: PositionKey) =>
  seen.has(positionHash(next)) ? 'seen' : undefined;

/**
 * How the opponent picks its reply during a clean Practice run (undefined otherwise, so it plays
 * its most played): the first of the replies that count in a guide at the position (most played
 * first, `countedReplies`) below which the run can still reach a line end not passed, else the
 * first that counts that doesn't come back to a position the game has been in (`freshReply`). A
 * line end counts as reachable only without coming back to such a position, so the run never
 * repeats moves toward one. Example: in the Evans Gambit's guide from 12.Nb5 d5 13.exd5, after
 * 13...Bxa1 14.Ba3 Qe4 15.Rxa1 Qe5 16.Bb2 Qe7 17.Ba3 it plays 17...Qd7, not 17...Qe5, which comes
 * back to the position after 15...Qe5. The opponent's own replies never spoil a run, so steering
 * may pick any that counts, marked mistakes included. Where none counts (only marked mistakes
 * without counts are left, so the line ends) it picks none, and the opponent plays on past the
 * guide. Inside an opened guide, once a run has met one board of a trap (`walkTraps`: passed a line
 * through it), it steers first to the trap's boards not yet met, so the learner meets one trap on
 * board after board; once each is met, it steers as before. Where several traps have boards left,
 * the one whose board was met last goes first. Example: in the Stafford's 5.d3 Bc5 guide, once a
 * run passes 6.Be2 Ng4 ... 10.Qxg4? Bxg4, the next goes 6.Be3 for 14.Qxg4? Bxg4, before 6.Be2's
 * other lines. The traps of `walk`, the opened guide's where a run plays it, are worked out only
 * when the opponent picks, since that takes a while.
 */
export function steering(
  side: Color,
  progress: MarkedPositions,
  mode: ModeState,
  walk?: Lesson,
): ReplyChoice | undefined {
  if (mode.mode !== 'practice' || !mode.clean) return undefined;
  const { passed } = markSets(progress, side);
  return (replies, keys, guides) => {
    const key = keys.at(-1)!;
    // A rare reply's lines don't count toward passing, so nothing steers there.
    const counting = guides.map((guide) => {
      const entry = entryWithMoves(guide, key);
      return { guide, counted: new Set(entry && countedReplies(entry).map(({ uci }) => uci)) };
    });
    const steerable = replies.filter(({ move }) =>
      counting.some(({ counted }) => counted.has(move.uci)),
    );
    const open = ({ move: { uci }, next }: Candidate) =>
      counting.some(
        ({ guide, counted }) =>
          counted.has(uci) &&
          endsPast(guide, passed, { key, uci, next }) === 'open' &&
          // Coming back to a position can only take ends away, so only an open answer walks again.
          !(
            isLesson(guide) &&
            walkClean(guide, next, (end) => passed.has(positionHash(end)), { behind: keys })
          ),
      );
    return (
      (walk && towardTrap(walk, steerable, unmetEnds(walkTraps(walk), passed), keys)) ??
      steerable.find(open) ??
      freshReply(steerable, keys)
    );
  };
}

/**
 * The first of `replies` below which a clean run reaches a board not yet met
 * of a trap begun (`unmetEnds`), trying the trap met last first, so a trap
 * begun earlier doesn't cut in on the one just met; never through a position
 * `behind` the game.
 */
function towardTrap(
  lesson: Lesson,
  replies: readonly Candidate[],
  unmet: readonly BoardEnds[],
  behind: readonly PositionKey[],
): Candidate | undefined {
  for (const ends of unmet) {
    // A clean run from `next` reaches one of `ends`: the walk stops at the first.
    const toward = replies.find(
      ({ next }) => !walkClean(lesson, next, (end) => !ends.has(end), { behind }),
    );
    if (toward) return toward;
  }
  return undefined;
}

/**
 * For each trap with a board met but not all, one set: the line ends of its
 * boards not yet met. A board is met once a line through it is passed. The
 * trap whose board was met last comes first, by the order of `passed`: the
 * order they were passed in within a lesson, but one lesson after another
 * (`sideMarks`), since nothing saved says which of two lessons' came first.
 * Kept per `passed` set, since the opponent asks on every move and a set holds
 * hundreds of ends.
 */
function unmetEnds(traps: WalkTraps, passed: ReadonlySet<string>): readonly BoardEnds[] {
  let byPassed = unmetEndsFound.get(traps);
  if (!byPassed) unmetEndsFound.set(traps, (byPassed = new WeakMap()));
  let unmet = byPassed.get(passed);
  if (!unmet) byPassed.set(passed, (unmet = findUnmetEnds(traps, passed)));
  return unmet;
}

const unmetEndsFound = new WeakMap<WalkTraps, WeakMap<ReadonlySet<string>, readonly BoardEnds[]>>();

/** `unmetEnds`, worked out. */
function findUnmetEnds(traps: WalkTraps, passed: ReadonlySet<string>): readonly BoardEnds[] {
  const order = new Map([...passed].map((hash, i) => [hash, i]));
  // When `board` was met, as the place in `passed` of the first of its ends passed; -1 if none is.
  const metAt = (board: BoardEnds) => {
    const at = [...board].flatMap((end) => order.get(positionHash(end)) ?? []);
    return at.length ? Math.min(...at) : -1;
  };
  return traps
    .map((boards) => {
      const met = boards.map(metAt);
      const unmet = boards.filter((_, i) => met[i] < 0);
      return { lastMet: Math.max(...met), ends: new Set(unmet.flatMap((ends) => [...ends])) };
    })
    .filter(({ lastMet, ends }) => lastMet >= 0 && ends.size)
    .sort((a, b) => b.lastMet - a.lastMet)
    .map(({ ends }) => ends);
}

/** A progress's marks as sets of `positionHash`es. */
type MarkSets = Readonly<Record<Mark, ReadonlySet<string>>>;

/**
 * `progress`'s marks as sets, since steering asks on every render: seen is
 * built once per list, and passed comes from `passedSet`, which reuses the
 * side's set while its passed list is unchanged.
 */
const markSets = (progress: MarkedPositions, side: Color): MarkSets => ({
  seen: hashSet(progress.seen),
  passed: passedSet(side, progress.passed),
});

/** A list of hashes as a set, built once per list: neither saved lists nor `sideMarks` change. */
function hashSet(list: readonly string[]): ReadonlySet<string> {
  let set = hashSets.get(list);
  if (!set) hashSets.set(list, (set = new Set(list)));
  return set;
}
const hashSets = new WeakMap<readonly string[], ReadonlySet<string>>();

/**
 * `side`'s passed marks as a set, the same set as last time while they are
 * the same: a seen mark makes a new progress, and `cleanEnds` keeps its
 * answers per set. One per side, whose lessons all read the same marks
 * (`sideMarks`).
 */
const lastPassed = new Map<
  Color,
  { readonly list: readonly string[]; readonly set: ReadonlySet<string> }
>();
function passedSet(side: Color, list: readonly string[]) {
  const last = lastPassed.get(side);
  // The same array is the common case (the same progress, asked again).
  if (last && (last.list === list || sameHashes(last.list, list))) return last.set;
  const set = new Set(list);
  lastPassed.set(side, { list, set });
  return set;
}

const sameHashes = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((hash, i) => b[i] === hash);

/**
 * Where the clean runs from `start` stand, given the line ends `passed` (as
 * `positionHash`es): no line end reachable (`none`), all of them passed
 * (`passed`), or some still `open`. Walks each position once, so a line that
 * comes back to a position adds nothing, and stops at the first open end.
 * Each row walks on its own: answers shared between rows go wrong on cycles.
 */
function cleanEnds(lesson: Lesson, passed: ReadonlySet<string>, start: PositionKey): Ends {
  let byPassed = endsFound.get(lesson);
  if (!byPassed) endsFound.set(lesson, (byPassed = new WeakMap()));
  let byStart = byPassed.get(passed);
  if (!byStart) byPassed.set(passed, (byStart = new Map()));
  let ends = byStart.get(start);
  if (!ends) byStart.set(start, (ends = walkCleanEnds(lesson, passed, start)));
  return ends;
}

type Ends = 'none' | 'open' | 'passed';

/** `cleanEnds` answers, by lesson and by the passed marks they were worked out with. */
const endsFound = new WeakMap<Lesson, WeakMap<ReadonlySet<string>, Map<PositionKey, Ends>>>();

/** `cleanEnds`, worked out: the walk stops at the first open end. */
function walkCleanEnds(lesson: Lesson, passed: ReadonlySet<string>, start: PositionKey): Ends {
  let any = false;
  const allPassed = walkClean(lesson, start, (key) => {
    any = true;
    return passed.has(positionHash(key));
  });
  if (!allPassed) return 'open';
  return any ? 'passed' : 'none';
}

/**
 * The marks of the candidate list at `view`'s position:
 * from the side's `progress` (`sideMarks`), by the line ends the index lists
 * where the openings are picked (`picking`, `openingMarks`), so no lesson loads
 * for it, and elsewhere by those of the guides there (`rowMarks`). The lesson's list
 * and the review's mark their rows with it.
 */
export const listMarks = ({
  side,
  index,
  progress,
  view,
  picking,
}: {
  readonly side: Color;
  readonly index: LessonIndex;
  readonly progress: MarkedPositions;
  readonly view: Pick<LessonView, ListedView>;
  readonly picking: boolean;
}): ReadonlyMap<Uci, Mark> =>
  picking ? openingMarks(index, side, progress, view) : rowMarks(side, progress, view);
