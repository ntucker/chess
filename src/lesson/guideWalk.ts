/**
 * Practice inside an opened opportunity's guide (docs/plans/opportunity-guide.md,
 * piece 9): the run walks the guide as its lesson, so a clean run, the
 * passed marks and the opponent's steering (`cleanRun.ts`, `marks.ts`)
 * follow the guide's lines with no rule of their own. The lesson's own
 * lines, line ends and index stay as they are.
 */
import type { Chess } from 'chessops/chess';

import { parsePosition, playLine, playMove, positionKey } from '@/game/replay';

import { cached } from './cache';
import { countedReplies } from './cleanRun';
import type { Lesson, LessonMove, LessonPosition, PositionKey, SetupNode, Uci } from './lesson';
import type { GuideReply, OpportunityGuide } from './opportunityGuide';
import { guideMove } from './select';

/** The part of a guide its walk reads: where its set-up is and the moves that get there. */
type GuideRoute = Pick<OpportunityGuide, 'key' | 'line'>;

/**
 * `lesson` cut to the walk of its own set-up's `guide`: the moves that get
 * to it, then the lines stored there (`SetupMeasure.lines`), each opponent's
 * reply with its counts and each answer of the learner's the lesson doesn't
 * book a guide move (`LessonMove.guided`), even where the lesson books
 * another (after 5.d3 Bc5 6.Be2 the book plays 6…h5, the guide 6…Ng4). Each
 * line's last position keeps an entry with no moves, so the line ends there.
 * A position keeps the lesson's notes and other fields, and a move the lesson
 * has keeps its own (notes, mistake, counts); a stored mistake the lesson
 * lacks keeps its cost. Worked out once per lesson and set-up: a lesson's
 * route to a set-up (`guide.line`) is the same in every band.
 */
export const guideWalk = (lesson: Lesson, guide: GuideRoute): Lesson =>
  cached(walks, lesson, guide.key, () =>
    buildWalk(lesson, guide.line, ({ play, reach }, pos) => {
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
      const lines = lesson.positions[guide.key].setup?.lines;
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
 * mix, and the learner's answers guide moves where the lesson books none. A
 * move the lesson has keeps its notes and mistake. Worked out again only
 * when the lesson or the tree changes.
 */
export function sourceWalk(lesson: Lesson, guide: OpportunityGuide): Lesson {
  // By what the guide holds: a saved set-up read again from the device is a
  // new object, and a new walk would restart the run.
  const tree = treeOf(guide);
  const last = sourceWalks.get(lesson);
  if (last?.tree === tree) return last.walk;
  const walk = buildWalk(lesson, guide.line, ({ play, reach }, pos) => {
    const walkReplies = (replies: readonly GuideReply[], at: Chess) => {
      reach(at);
      for (const { move, share, cost, answer, replies: then } of replies) {
        const after = at.clone();
        play(after, move.uci, { share, cost, fromSource: true });
        if (!answer) reach(after);
        else {
          play(after, answer.uci, { fromSource: true });
          walkReplies(then, after);
        }
      }
    };
    walkReplies(guide.replies, pos);
  });
  sourceWalks.set(lesson, { tree, walk });
  return walk;
}
/** Each lesson's last walk of an opened guide: one is open at a time. */
const sourceWalks = new WeakMap<Lesson, { readonly tree: string; readonly walk: Lesson }>();

/** `guide`'s route and tree as text, worked out once per guide. */
function treeOf(guide: OpportunityGuide): string {
  let tree = trees.get(guide);
  if (tree === undefined) trees.set(guide, (tree = JSON.stringify([guide.line, guide.replies])));
  return tree;
}
const trees = new WeakMap<OpportunityGuide, string>();

/** What a walk's lines say of a move they play: its counts, and its cost where it is a mistake. */
interface LineMove {
  readonly games?: readonly number[];
  readonly share?: number;
  readonly cost?: number;
  /** The lines are one source's (`sourceWalk`): the lesson's own counts never join them. */
  readonly fromSource?: boolean;
}

/** How a walk's lines are added while it is built. */
interface Walker {
  /** Adds the move `uci` at `pos`, the lesson's own where it has one, and plays it. */
  readonly play: (pos: Chess, uci: Uci, line?: LineMove) => void;
  /** Keeps an entry at `pos`, with `games` where it has none: a line with no moves after it ends there. */
  readonly reach: (pos: Chess, games?: readonly number[]) => void;
}

/**
 * `lesson` cut to the moves `route` plays from its start, then the lines
 * `walkLines` adds from where `route` ends. A position past the lesson's
 * lines is in the variation of the last position on `route` the lesson has.
 */
function buildWalk(
  lesson: Lesson,
  route: readonly Uci[],
  walkLines: (walker: Walker, pos: Chess) => void,
): Lesson {
  const positions: Record<PositionKey, LessonPosition> = {};
  const pos = parsePosition(lesson.start)!;
  const variation = routeVariation(lesson, route);
  const entryAt = (at: PositionKey) => {
    const known = lesson.positions[at];
    return (positions[at] ??= known ? { ...known, moves: [] } : { variation, moves: [] });
  };
  const play: Walker['play'] = (pos, uci, line = {}) => {
    const at = positionKey(pos);
    const entry = entryAt(at);
    if (!entry.moves.some((move) => move.uci === uci)) {
      const own = guideMove(lesson, at, uci);
      const learner = pos.turn === lesson.side;
      const { games: _, ...kept }: Partial<LessonMove> = own ?? {};
      // One source's lines count by its share alone; elsewhere the lesson's own counts win.
      const counts = line.fromSource ? { share: line.share } : { games: own?.games ?? line.games };
      const move: LessonMove = {
        ...kept,
        uci,
        ...counts,
        ...(!kept.mistake && line.cost !== undefined && { mistake: { cost: line.cost } }),
        // The guide's move where the book plays another or none: book only in this walk.
        ...(learner && !own?.book && { guided: true }),
      };
      positions[at] = { ...entry, moves: [...entry.moves, move] };
    }
    playMove(pos, uci);
  };
  const reach: Walker['reach'] = (pos, games) => {
    const at = positionKey(pos);
    const entry = entryAt(at);
    // A line's end has no replies to count; another line may go on from the same position.
    if (!entry.games && games) positions[at] = { ...entry, games };
  };
  for (const uci of route) play(pos, uci);
  walkLines({ play, reach }, pos);
  return { ...lesson, positions };
}

/** The variation of the last position on `route`, from `lesson`'s start, the lesson has: it has its start. */
const routeVariation = (lesson: Lesson, route: readonly Uci[]) =>
  Array.from(
    playLine(route, parsePosition(lesson.start)!),
    ({ key }) => lesson.positions[key],
  ).findLast((known) => known)!.variation;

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
