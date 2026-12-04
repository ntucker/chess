/**
 * Practice inside an opened opportunity's guide (docs/plans/opportunity-guide.md,
 * piece 9): the run walks the guide as its lesson, so a clean run, the
 * passed marks and the opponent's steering (`cleanRun.ts`, `marks.ts`)
 * follow the guide's lines with no rule of their own. The lesson's own
 * lines, line ends and index stay as they are.
 */
import type { Chess } from 'chessops/chess';

import { lastStep, parsePosition, playMove, positionKey } from '@/game/replay';

import { cached } from './cache';
import { countedReplies } from './cleanRun';
import type { Lesson, LessonMove, LessonPosition, PositionKey, SetupNode, Uci } from './lesson';
import type { GuideReply, OpportunityGuide } from './opportunityGuide';
import { guideMove } from './select';
import { setupTree } from './setupTree';

/** The part of a guide its walk reads: where its set-up is and the moves that get there. */
type GuideRoute = Pick<OpportunityGuide, 'key' | 'line'>;

/**
 * `lesson` cut to the walk of its own set-up's `guide`: the moves that get to it, then
 * its lines as the guide reads them (`setupTree`), each opponent's reply with
 * its counts and each answer of the learner's the lesson doesn't book a guide
 * move (`LessonMove.guided`). Where the learner moves, the lesson's book moves
 * stay beside the guide's, so "book" means the same as in the lesson: after
 * 5.d3 Bc5 6.Be2 the guide plays 6…Ng4 and the book 6…h5. A book move the
 * guide's lines don't go on from ends its line. Each line's last
 * position keeps an entry with no moves, so the line ends there. A position
 * keeps the lesson's notes and other fields, and a move the lesson has keeps
 * its own (notes, mistake, counts); a stored mistake the lesson lacks keeps
 * its cost. Worked out once per lesson and set-up: a lesson's route to a
 * set-up (`guide.line`) is the same in every band.
 */
export const guideWalk = (lesson: Lesson, guide: GuideRoute): Lesson =>
  cached(walks, lesson, guide.key, () =>
    buildWalk(lesson, guide.line, lessonCounts, ({ play, reach }, pos) => {
      /** The stored `node` at `pos`, each line walked to its end. */
      const walkLines = (node: SetupNode, at: Chess) => {
        reach(at, node.moves.length ? node.games : undefined);
        for (const move of node.moves) {
          const after = at.clone();
          play(after, move.uci, { games: move.games, cost: move.cost });
          // A line's last node keeps an entry with no moves, which ends the line.
          walkLines(move.then ?? NO_MOVES, after);
        }
      };
      const lines = setupTree(lesson, guide.key);
      if (lines) walkLines(lines, pos);
    }),
  );
const walks = new WeakMap<Lesson, Map<PositionKey, Lesson>>();

/** A stored line's end: no moves after it. */
const NO_MOVES: SetupNode = { moves: [] };

/**
 * `lesson` cut to the walk of a saved or found set-up's `guide`
 * (`savedGuide`) as `guideWalk` cuts it to its own set-up's, from the guide's
 * own tree: each reply counted by the share its one source measured
 * (`LessonMove.share`), never by the lesson's games, since sources never
 * mix, and the learner's answers guide moves where the lesson books none,
 * its book moves beside them as in `guideWalk`. A move the lesson has keeps
 * its notes and mistake. Worked out again only when the lesson or the tree
 * changes.
 */
export const sourceWalk = (lesson: Lesson, guide: OpportunityGuide): Lesson =>
  // By what the guide holds: a saved set-up read again from the device is a
  // new object, and a new walk would restart the run. Not by its set-up,
  // which two sources' trees can share.
  cached(sourceWalks, lesson, treeOf(guide), () =>
    buildWalk(lesson, guide.line, sourceCounts, ({ play, reach }, pos) => {
      const walkReplies = (replies: readonly GuideReply[], at: Chess) => {
        reach(at);
        for (const { move, share, cost, answer, replies: then } of replies) {
          const after = at.clone();
          play(after, move.uci, { share, cost });
          if (!answer) reach(after);
          else {
            play(after, answer.uci, {});
            walkReplies(then, after);
          }
        }
      };
      walkReplies(guide.replies, pos);
    }),
  );
const sourceWalks = new WeakMap<Lesson, Map<string, Lesson>>();

/**
 * `guide`'s route and the parts of its tree its walk reads, as text, worked
 * out once per guide: a field the walk doesn't read changing keeps the run.
 * A lesson keeps one walk per tree opened, and a measured tree no longer
 * changes, so they are few.
 */
function treeOf(guide: OpportunityGuide): string {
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
  readonly share?: number;
  readonly cost?: number;
}

/** The counts a move on a walk's lines keeps, from the lesson's `own` move where it has one and the lines'. */
type CountsOf = (
  own: LessonMove | undefined,
  line: LineMove,
) => Pick<LessonMove, 'games' | 'share'>;

/** The lesson's own games, else its stored lines' (`SetupMeasure.lines`): both count the lesson's games. */
const lessonCounts: CountsOf = (own, line) => ({ games: own?.games ?? line.games });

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
 * `lesson` cut to the moves `route` plays from its start, with the lesson's
 * own counts, then the lines `walkLines` adds from where `route` ends,
 * counted by `countsOf`. A position on `route` the lesson lacks is in the
 * variation of the last entry before it; one past `route`, in that of the last
 * entry on `route`.
 */
function buildWalk(
  lesson: Lesson,
  route: readonly Uci[],
  countsOf: CountsOf,
  walkLines: (walker: Walker, pos: Chess) => void,
): Lesson {
  const positions: Record<PositionKey, LessonPosition> = {};
  const pos = parsePosition(lesson.start)!;
  // The variation of the last entry played, which `entryAt` gives a position the lesson lacks.
  // From entries only: the line ends a file keeps none for (`impliedEnds`) need a whole replay of
  // the lesson. `checkLesson` requires an entry at the start.
  let variation = lesson.positions[positionKey(pos)].variation;
  const entryAt = (at: PositionKey) => {
    const known = lesson.positions[at];
    return (positions[at] ??= known ? { ...known, moves: [] } : { variation, moves: [] });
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
    const { games: _, ...kept }: Partial<LessonMove> = own ?? {};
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
   * lesson's book moves there are added too, each ending its line unless the
   * walk goes on from where it leads.
   */
  const play = (from: Chess, uci: Uci, line: LineMove, counts = countsOf) => {
    const at = positionKey(from);
    const learner = from.turn === lesson.side;
    add(at, moveAt(at, uci, learner, line, counts));
    const books = learner ? (lesson.positions[at]?.moves.filter(({ book }) => book) ?? []) : [];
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
  for (const uci of route) {
    play(pos, uci, {}, lessonCounts);
    variation = lesson.positions[positionKey(pos)]?.variation ?? variation;
  }
  walkLines({ play, reach }, pos);
  return { ...lesson, positions };
}

/**
 * The replies at `guide`'s set-up a Practice run passes, each with a mark:
 * those that count (`countedReplies`) in its `walk`, in the
 * guide's order. Example: after 5.d3 Bc5, 6.Be2, 6.h3, 6.Bg5 and 6.Be3, not
 * 6.Nc3 (7% of all games).
 */
export function countedBranches(walk: Lesson, guide: OpportunityGuide): readonly GuideReply[] {
  const counted = new Set(countedReplies(walk.positions[guide.key]).map(({ uci }) => uci));
  return guide.replies.filter(({ move }) => counted.has(move.uci));
}
