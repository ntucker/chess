/**
 * Practice inside an opened opportunity's guide (docs/plans/opportunity-guide.md,
 * piece 9): the run walks the guide as its lesson, so a clean run, the
 * passed marks and the opponent's steering (`cleanRun.ts`, `marks.ts`)
 * follow the guide's lines with no rule of their own. The lesson's own
 * lines, line ends and index stay as they are.
 */
import type { Chess } from 'chessops/chess';

import { parsePosition, playMove, positionKey } from '@/game/replay';

import { cached } from './cache';
import { countedReplies } from './cleanRun';
import type { Lesson, LessonMove, LessonPosition, PositionKey, SetupNode, Uci } from './lesson';
import type { GuideReply, OpportunityGuide } from './opportunityGuide';
import { guideMove } from './select';
import { setupTree } from './setupTree';
import { positionGames } from './share';

/** The part of a guide its walk reads: where its set-up is and the moves that get there. */
type GuideRoute = Pick<OpportunityGuide, 'key' | 'line'>;

/**
 * `lesson` cut to the walk of `guide`: the moves that get to its set-up, then
 * its lines as the guide reads them (`setupTree`), each opponent's reply with
 * its counts and each answer of the learner's the lesson doesn't book a guide
 * move (`LessonMove.guided`), even where the lesson books another (after
 * 5.d3 Bc5 6.Be2 the book plays 6…h5, the guide 6…Ng4). Each line's last
 * position keeps an entry with no moves, so the line ends there. A position
 * keeps the lesson's notes and other fields, and a move the lesson has keeps
 * its own (notes, mistake, counts); a stored mistake the lesson lacks keeps
 * its cost. Worked out once per lesson and set-up: a lesson's route to a
 * set-up (`guide.line`) is the same in every band.
 */
export const guideWalk = (lesson: Lesson, guide: GuideRoute): Lesson =>
  cached(walks, lesson, guide.key, () => buildWalk(lesson, guide));
const walks = new WeakMap<Lesson, Map<PositionKey, Lesson>>();

function buildWalk(lesson: Lesson, { key, line }: GuideRoute): Lesson {
  const positions: Record<PositionKey, LessonPosition> = {};
  // A position past the lesson's lines is in the set-up's variation.
  const { variation } = lesson.positions[key];
  const entryAt = (at: PositionKey) => {
    const known = lesson.positions[at];
    return (positions[at] ??= known ? { ...known, moves: [] } : { variation, moves: [] });
  };
  /** Adds the move `uci` at `pos`, the lesson's own where it has one, and plays it. */
  const play = (pos: Chess, uci: Uci, stored: Pick<LessonMove, 'games' | 'mistake'> = {}) => {
    const at = positionKey(pos);
    const entry = entryAt(at);
    if (!entry.moves.some((move) => move.uci === uci)) {
      const own = guideMove(lesson, at, uci);
      const learner = pos.turn === lesson.side;
      const move: LessonMove = {
        ...stored,
        ...own,
        uci,
        // The guide's move where the book plays another or none: book only in this walk.
        ...(learner && !own?.book && { guided: true }),
      };
      positions[at] = { ...entry, moves: [...entry.moves, move] };
    }
    playMove(pos, uci);
  };
  /** The stored `node` at `pos`, each line walked to its end. */
  const walkLines = (node: SetupNode, pos: Chess) => {
    const at = positionKey(pos);
    const entry = entryAt(at);
    // A line's end has no replies to count; another line may go on from the same position.
    if (!entry.games && node.games && node.moves.length)
      positions[at] = { ...entry, games: node.games };
    for (const move of node.moves) {
      const after = pos.clone();
      play(after, move.uci, {
        games: move.games,
        ...(move.cost !== undefined && { mistake: { cost: move.cost } }),
      });
      // A line's last node keeps an entry with no moves, which ends the line.
      walkLines(move.then ?? NO_MOVES, after);
    }
  };
  const pos = parsePosition(lesson.start)!;
  for (const uci of line) play(pos, uci);
  const lines = setupTree(lesson, key);
  if (lines) walkLines(lines, pos);
  return { ...lesson, positions };
}

/** A stored line's end: no moves after it. */
const NO_MOVES: SetupNode = { moves: [] };

/**
 * The replies at `guide`'s set-up a Practice run passes, each with a mark:
 * those that count (`countedReplies`, over every band) in its `walk`, in the
 * guide's order. Example: after 5.d3 Bc5, 6.Be2, 6.h3, 6.Bg5 and 6.Be3, not
 * 6.Nc3 (7% of all games).
 */
export function countedBranches(walk: Lesson, guide: OpportunityGuide): readonly GuideReply[] {
  const entry = walk.positions[guide.key];
  const counted = new Set(
    countedReplies(entry.moves, positionGames(entry, 'all')).map(({ uci }) => uci),
  );
  return guide.replies.filter(({ move }) => counted.has(move.uci));
}
