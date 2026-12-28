/**
 * Practice inside an opened opportunity's guide (docs/plans/opportunity-guide.md,
 * piece 9): the run walks the guide as its lesson, so a clean run, the
 * passed marks and the opponent's steering (`cleanRun.ts`, `marks.ts`)
 * follow the guide's lines with no rule of their own. The lesson's own
 * lines, line ends and index stay as they are.
 */
import type { Chess } from 'chessops/chess';

import { lastStep, parsePosition, playMove, positionKey, readPositionKey } from '@/game/replay';
import { sameTraps } from '@/opportunity/families';
import type { Mark } from '@/progress/progress';

import { cached } from './cache';
import { cleanLineEnds, cleanMistakes, countedReplies } from './cleanRun';
import type { Lesson, LessonMove, LessonPosition, PositionKey, SetupNode, Uci } from './lesson';
import { mistakeLine, withPlayedLines } from './mistakes';
import type { GuideReply, OpportunityGuide } from './opportunityGuide';
import { openingsId } from './openings';
import { guideMove } from './select';
import { uncounted } from './share';
import { setupTree } from './setupTree';

/**
 * `lesson` cut to the walk of its own set-up's `guide`: the moves that get to it, then
 * the rows the guide shows, each opponent's reply with its counts from the
 * stored lines (`setupTree`) and each answer of the learner's the lesson
 * doesn't book a guide move (`LessonMove.guided`). Where the learner moves,
 * the lesson's book moves stay beside the guide's, so "book" means the same
 * as in the lesson: after 5.d3 Bc5 6.Be2 the guide plays 6…Ng4 and the book
 * 6…h5. A book move the guide's rows don't go on from ends its line. Each
 * line's last position keeps an entry with no moves, so the line ends there.
 * A position keeps the lesson's variation, notes and games (`walkEntry`), and
 * a move the lesson has keeps its own fields (notes, mistake, counts), a mark's
 * stored line cut to the moves the walk plays (`withPlayedLines`); a stored
 * mistake the lesson lacks keeps its cost. A note naming a mark the walk drops
 * draws its trap from the lesson's tree (`Lesson.walk`). Worked out once per lesson and
 * set-up: a lesson's route to a set-up (`guide.line`), the rows its guide
 * shows and their counts are the same in every band.
 */
export const guideWalk = (lesson: Lesson, guide: OpportunityGuide): Lesson =>
  cached(walks, lesson, guide.key, () =>
    buildWalk(lesson, guide, {
      id: `${lesson.id} ${guide.key}`,
      countsOf: lessonCounts,
      booked: lesson,
      node: setupTree(lesson, guide.key),
    }),
  );
const walks = new WeakMap<Lesson, Map<PositionKey, Lesson>>();

/**
 * `lesson` cut to the walk of a saved or found set-up's `guide`
 * (`savedGuide`) as `guideWalk` cuts it to its own set-up's, from the guide's
 * own tree: each reply counted by the share its one source measured
 * (`LessonMove.share`), never by the lesson's games, since sources never
 * mix, and the learner's answers guide moves where the lesson books none. A
 * move the lesson has keeps its notes and mistake. The guide stays open from
 * one lesson into another, so the book moves beside its answers are those of
 * `home`, the lesson it was saved or found in, whichever is `lesson`: a run
 * then passes the same line ends in each. None without one, or where it is
 * `openingsLesson`, whose moves are choices of an opening, not answers.
 * Worked out again only when a lesson or the tree changes.
 */
export function sourceWalk(lesson: Lesson, guide: OpportunityGuide, home?: Lesson): Lesson {
  const booked = home?.id === openingsId(lesson.side) ? undefined : home;
  // By what the guide holds: a saved set-up read again from the device is a
  // new object, and a new walk would restart the run. Not by its set-up,
  // which two sources' trees can share.
  const id = `${booked?.id ?? ''} ${treeOf(guide)}`;
  return cached(sourceWalks, lesson, id, () =>
    buildWalk(lesson, guide, { id, countsOf: sourceCounts, booked }),
  );
}
const sourceWalks = new WeakMap<Lesson, Map<string, Lesson>>();

/**
 * Adds `rows`, a guide's replies at `at`, each through the learner's answer
 * to the rows under it, with `node`, the lines a lesson stores there, for
 * their counts. Plays on clones of `at`.
 */
function walkRows(walker: Walker, rows: readonly GuideReply[], at: Chess, node?: SetupNode) {
  walker.reach(at, rows.length ? node?.games : undefined);
  for (const { move, share, cost, answer, replies } of rows) {
    const stored = node?.moves.find(({ uci }) => uci === move.uci);
    const after = at.clone();
    walker.play(after, move.uci, { games: stored?.games, estimate: stored?.estimate, share, cost });
    if (answer) walker.play(after, answer.uci, {});
    // A line's last position keeps an entry with no moves, which ends the line.
    const storedAnswer = answer && stored?.then?.moves.find(({ uci }) => uci === answer.uci);
    walkRows(walker, answer ? replies : [], after, storedAnswer?.then);
  }
}

/**
 * `guide`'s route and the parts of its tree its walk reads, as text, worked
 * out once per guide: a field the walk doesn't read changing keeps the run.
 * A lesson keeps one walk per tree opened, and a measured tree no longer
 * changes, so they are few.
 */
export function treeOf(guide: OpportunityGuide): string {
  let tree = trees.get(guide);
  if (tree === undefined)
    trees.set(guide, (tree = JSON.stringify([guide.line, guide.replies], WALKED_FIELDS)));
  return tree;
}
const trees = new WeakMap<OpportunityGuide, string>();
/** What `sourceWalk` reads of a guide's replies. */
const WALKED_FIELDS = ['move', 'uci', 'share', 'cost', 'answer', 'replies'];

/** What a walk's lines say of a move they play: its counts, and its cost where it is a mistake. */
interface LineMove {
  readonly games?: readonly number[];
  readonly estimate?: readonly number[];
  readonly share?: number;
  readonly cost?: number;
}

/** The counts a move on a walk's lines keeps, from the lesson's `own` move where it has one and the lines'. */
type CountsOf = (
  own: LessonMove | undefined,
  line: LineMove,
) => Pick<LessonMove, 'games' | 'estimate' | 'share'>;

/**
 * The lesson's own games, else its stored lines' (`SetupMeasure.lines`): both
 * count the lesson's games. Each with its Maia estimate, from the same source.
 */
const lessonCounts: CountsOf = (own, line) =>
  own?.games
    ? { games: own.games, estimate: own.estimate }
    : { games: line.games, estimate: line.estimate };

/** One source's share alone: the lesson's own counts never join a saved or found set-up's lines. */
const sourceCounts: CountsOf = (_, line) => ({ share: line.share });

/** How a walk's lines are added while it is built. */
interface Walker {
  /** Adds the move `uci` at `pos` from the lines, the lesson's own where it has one, and plays it. */
  readonly play: (pos: Chess, uci: Uci, line: LineMove) => void;
  /** Keeps an entry at `pos`, with `games` where it has none: a line with no moves after it ends there. */
  readonly reach: (pos: Chess, games?: readonly number[]) => void;
}

/**
 * A lesson's position as a walk starts it, with no moves yet: only the fields a
 * run reads. The walk may lack moves the other fields are about: `setup` needs its
 * marked mistake among them.
 */
const walkEntry = ({ variation, notes, games }: LessonPosition): LessonPosition => ({
  variation,
  notes,
  games,
  moves: [],
});

/** What a walk is built from beside its lesson and guide. */
interface WalkFrom {
  /** `Lesson.walk`'s. */
  readonly id: string;
  readonly countsOf: CountsOf;
  /** The lesson whose book moves stay beside the guide's answers, if any. */
  readonly booked?: Lesson;
  /** The lines the lesson stores at the set-up. */
  readonly node?: SetupNode;
}

/**
 * `lesson` cut to the moves `guide.line` plays from its start, with the
 * lesson's own counts, then the guide's rows from where it ends (`walkRows`,
 * with `node`, the lines the lesson stores there), counted by `countsOf`, the
 * book moves of `booked` beside the learner's. A position on the route the
 * lesson lacks is in the variation of the last entry before it; one past the
 * route, in that of the last entry on it.
 */
function buildWalk(
  lesson: Lesson,
  guide: OpportunityGuide,
  { id, countsOf, booked, node }: WalkFrom,
): Lesson {
  const positions: Record<PositionKey, LessonPosition> = {};
  const pos = parsePosition(lesson.start)!;
  // The variation of the last entry played, which `entryAt` gives a position the lesson lacks.
  // From entries only: the line ends a file keeps none for (`impliedEnds`) need a whole replay of
  // the lesson. `checkLesson` requires an entry at the start.
  let variation = lesson.positions[positionKey(pos)].variation;
  const entryAt = (at: PositionKey) => {
    const known = lesson.positions[at];
    return (positions[at] ??= known ? walkEntry(known) : { variation, moves: [] });
  };
  /** Adds `move` at `at` unless it is there already; says whether it did. */
  const add = (at: PositionKey, move: LessonMove) => {
    const entry = entryAt(at);
    if (entry.moves.some(({ uci }) => uci === move.uci)) return false;
    positions[at] = { ...entry, moves: [...entry.moves, move] };
    return true;
  };
  /** The move `uci` at `at` as the walk keeps it: the lesson's own where it has one, counted by `counts`. */
  const moveAt = (
    at: PositionKey,
    uci: Uci,
    learner: boolean,
    line: LineMove,
    counts: CountsOf,
  ): LessonMove => {
    const own = guideMove(lesson, at, uci);
    const kept: Partial<LessonMove> = own ? uncounted(own) : {};
    return {
      ...kept,
      uci,
      ...counts(own, line),
      ...(!kept.mistake && line.cost !== undefined && { mistake: { cost: line.cost } }),
      // The guide's move where the book plays another or none: book only in this walk.
      ...(learner && !own?.book && { guided: true }),
    };
  };
  /**
   * Adds the move `uci` at `from` and plays it. At the learner's turn the
   * book moves of `booked` there are added too, each ending its line unless the
   * walk goes on from where it leads.
   */
  const play = (from: Chess, uci: Uci, line: LineMove, counts = countsOf) => {
    const at = positionKey(from);
    const learner = from.turn === lesson.side;
    add(at, moveAt(at, uci, learner, line, counts));
    const books = learner ? (booked?.positions[at]?.moves.filter(({ book }) => book) ?? []) : [];
    // The played move is in already, so only another book move gets an end entry.
    for (const { uci: book } of books)
      if (add(at, moveAt(at, book, learner, {}, counts)))
        entryAt(lastStep([book], from.clone()).key);
    playMove(from, uci);
  };
  const reach: Walker['reach'] = (reached, games) => {
    const at = positionKey(reached);
    const entry = entryAt(at);
    // A line's end has no replies to count; another line may go on from the same position.
    if (!entry.games && games) positions[at] = { ...entry, games };
  };
  for (const uci of guide.line) {
    play(pos, uci, {}, lessonCounts);
    variation = lesson.positions[positionKey(pos)]?.variation ?? variation;
  }
  walkRows({ play, reach }, guide.replies, pos, node);
  return withPlayedLines({ ...lesson, positions, walk: { of: lesson, id } });
}

/** What Practice may know of a guide's reply: not its cost, its answer or the lines after it, which give the trap away. */
export interface Branch extends Pick<GuideReply, 'id' | 'move' | 'share' | 'ofGames'> {
  /** Its progress mark, if any. */
  readonly mark?: Mark;
}

/**
 * The replies at `guide`'s set-up a Practice run passes, each with its mark
 * in the guide's `marks` (`guideMarks`): those that count (`countedReplies`)
 * in its `walk`, in the guide's order. Example: after 5.d3 Bc5, 6.Be2, 6.h3,
 * 6.Bg5 and 6.Be3, not 6.Nc3 (7% of all games).
 */
export function countedBranches(
  walk: Lesson,
  guide: OpportunityGuide,
  marks: ReadonlyMap<string, Mark>,
): readonly Branch[] {
  const counted = new Set(countedReplies(walk.positions[guide.key]).map(({ uci }) => uci));
  return guide.replies
    .filter(({ move }) => counted.has(move.uci))
    .map(({ id, move, share, ofGames }) => ({ id, move, share, ofGames, mark: marks.get(id) }));
}

/**
 * The traps `walk`'s clean runs meet on two boards or more (`sameTraps`), each
 * as its boards, each board as the line ends a clean run reaches through it:
 * Practice plays a trap's boards one after another (`steering` in
 * `marks.ts`). Only the mistakes a clean run can play count
 * (`cleanMistakes`), each answered as the cue answers it (`mistakeLine`), so
 * a trap's boards are this run's alone, never the lesson's. Worked out once
 * per walk.
 */
export function walkTraps(walk: Lesson): WalkTraps {
  return cached(trapsOfWalks, walk, '', () => {
    const start = positionKey(parsePosition(walk.start)!);
    const boards = cleanMistakes(walk, start).flatMap(({ at, move }) => {
      const [, answer] = mistakeLine(walk, at, move);
      return answer ? [{ key: lastStep([move.uci], readPositionKey(at)).key, answer }] : [];
    });
    return sameTraps(boards).map((trap) =>
      trap.map(({ key }) => new Set(cleanLineEnds(walk, key))),
    );
  });
}
const trapsOfWalks = new WeakMap<Lesson, Map<string, WalkTraps>>();

/** Each trap's boards (`walkTraps`). */
export type WalkTraps = readonly (readonly BoardEnds[])[];

/** A trap's board, as the line ends a clean run reaches through it. */
export type BoardEnds = ReadonlySet<PositionKey>;
