/**
 * The moves a clean Practice run can play: only the learner's book moves,
 * and of the opponent's, those played often enough to count toward passing
 * (`COUNTED_SHARE`). Both the candidate rows' passed marks (`marks.ts`) and
 * the lesson index's line ends (`openings.ts`) walk the guide by this one
 * rule, so the two always agree.
 */
import type { Chess } from 'chessops/chess';
import { parseUci } from 'chessops/util';

import { keyTurn, positionKey, readPositionKey } from '@/game/replay';
import { positionHash } from '@/progress/progress';

import {
  type GuidePages,
  type Lesson,
  type LessonMove,
  type LessonPosition,
  playsAsBook,
  type PositionKey,
} from './lesson';
import { guideKnows } from './impliedEnds';
import { entryWithMoves } from './select';
import { moveGames, moveShare, positionGames } from './share';

/**
 * Any opponent's move can be part of a clean run; of the learner's, only book
 * moves, and inside an opportunity's guide its guide moves (`LessonMove.guided`).
 */
export const inCleanRun = (move: LessonMove, learner: boolean) => !learner || playsAsBook(move);

/**
 * An opponent's reply counts toward passing when lichess players chose it at
 * least this share of the time, over all rating bands (in a saved or found
 * set-up's walk, its one source's players). The most played reply
 * always counts, and so does one without counts, which can't be told rare,
 * unless it is a marked mistake (`LessonMove.mistake`): a trap the guide
 * shows needn't be passed until its counts say how often it is played. Not
 * `RARE_SHARE` (select.ts), which only decides which rows the list folds
 * away, by the opponent's band: a reply played 5-10% gets its own row but
 * needn't be passed, and a marked mistake gets no exemption here.
 */
const COUNTED_SHARE = 0.1;

/** Of the guide's moves at `entry`, those a clean run plays and counts. */
const countedMoves = (entry: LessonPosition, learner: boolean) =>
  learner ? entry.moves.filter((move) => inCleanRun(move, learner)) : countedReplies(entry);

/**
 * Of the opponent's replies at `entry`, those that count toward passing
 * (`COUNTED_SHARE`): by their games over every band, out of the games that
 * reached it where measured (`LessonPosition.games`), or in a saved or found
 * set-up's walk by its one source's share (`LessonMove.share`).
 */
export function countedReplies(
  entry: Pick<LessonPosition, 'moves' | 'games'>,
): readonly LessonMove[] {
  const { moves } = entry;
  const played = moves.map((move) => moveGames(move, 'all'));
  const listed = played.reduce<number>((sum, n) => sum + (n ?? 0), 0);
  const total = positionGames(entry, 'all');
  const shares = moves.map((move, i) => move.share ?? moveShare(played[i], listed, total));
  const most = Math.max(...shares.map((share) => share ?? 0));
  return moves.filter((move, i) => {
    if (played[i] === undefined && move.share === undefined) return !move.mistake;
    const share = shares[i];
    return share === undefined || share === most || share >= COUNTED_SHARE;
  });
}

/**
 * Whether the guide's line goes on from `key`: the guide has moves there,
 * and not only marked mistakes a clean run skips (the learner's, or the
 * opponent's without counts). Where only those are left, the line ends and
 * a trap starts.
 */
export function lineGoesOn(lesson: GuidePages, key: PositionKey): boolean {
  const entry = entryWithMoves(lesson, key);
  if (!entry) return false;
  if (!entry.moves.every(({ mistake }) => mistake)) return true;
  return countedMoves(entry, readPositionKey(key)!.turn === lesson.side).length > 0;
}

/**
 * Whether a learner position with `moves` needs a book move: the guide has
 * moves there and books none. A marked mistake never stands in for one, so a
 * position whose moves are all marked still needs a move to play instead.
 */
export const needsBookMove = (moves: readonly LessonMove[]) =>
  moves.length > 0 && !moves.some(({ book }) => book);

/**
 * Where a position stands on a guide line. `inside`: the line goes on from it
 * (`lineGoesOn`). `end`: a line stops there. `beyond`: the guide doesn't
 * know it. Past `inside`, the opponent engine plays and Stockfish's top
 * moves are listed.
 */
export type LinePlace = 'inside' | 'end' | 'beyond';

/**
 * Where the position `key` stands on a guide line, however the board got
 * there: at a line's end where the file keeps an entry for it (notes, or only
 * marked mistakes) and the line stops, or where a guide move leads and the
 * file keeps no entry (`impliedEnds`), which is how the shipped files end
 * every line. Example: the Slav's 1.d4 d5 2.c4 c6 3.cxd5 cxd5 4.Nf3 Nf6
 * 5.Nc3 g6 ends a line, though the guide plays 5...Nc6 or 5...Bf5 there: its
 * line gets there in another order.
 */
export function linePlace(lesson: Lesson, key: PositionKey): LinePlace {
  if (lineGoesOn(lesson, key)) return 'inside';
  return guideKnows(lesson, key) ? 'end' : 'beyond';
}

/**
 * Every guide line end a clean run from `start` can reach, each once, in
 * walk order: the positions reached by a guide move where the line stops
 * (`lineGoesOn`). A line that comes back to a position adds nothing.
 */
export function cleanLineEnds(lesson: Lesson, start: PositionKey): PositionKey[] {
  const ends: PositionKey[] = [];
  walkClean(lesson, start, (key) => {
    ends.push(key);
    return true;
  });
  return ends;
}

/**
 * The `positionHash` of each line end a clean run from `start` can reach
 * (`cleanLineEnds`), as the index and the shared files store them: in order of
 * hash, so a file changes only where a line end does.
 */
export const cleanEndHashes = (lesson: Lesson, start: PositionKey) =>
  cleanLineEnds(lesson, start).map(positionHash).sort();

/**
 * The opponent's marked mistakes a clean run from `start` can play (those
 * that count, `countedReplies`), each with the position it is played in,
 * each once.
 */
export function cleanMistakes(
  lesson: Lesson,
  start: PositionKey,
): { readonly at: PositionKey; readonly move: LessonMove }[] {
  const found: { at: PositionKey; move: LessonMove }[] = [];
  walkClean(lesson, start, () => true, {
    inside: (at) => {
      if (keyTurn(at) === lesson.side) return;
      for (const move of countedReplies(lesson.positions[at]))
        if (move.mistake) found.push({ at, move });
    },
  });
  return found;
}

/**
 * Walks the clean runs from `start`, each position once, handing each line
 * end to `end` and each position the line goes on from to `inside`; stops as
 * soon as `end` answers false. Says whether it went all the way. The positions
 * `behind` (a game's so far) count as visited: a run that comes back to one
 * repeats itself, so nothing past it counts as reached from `start`.
 */
export function walkClean(
  lesson: Lesson,
  start: PositionKey,
  end: (key: PositionKey) => boolean,
  {
    inside,
    behind = [],
  }: {
    readonly inside?: (key: PositionKey) => void;
    readonly behind?: Iterable<PositionKey>;
  } = {},
): boolean {
  const visited = new Set<PositionKey>(behind);
  const toVisit: WalkStep[] = [[start, undefined]];
  for (let step = toVisit.pop(); step !== undefined; step = toVisit.pop()) {
    const [key, pos] = step;
    if (visited.has(key)) continue;
    visited.add(key);
    // Reached by a guide move, a position where the line stops ends it.
    if (lineGoesOn(lesson, key)) {
      inside?.(key);
      toVisit.push(...cleanNext(lesson, key, pos));
    } else if (!end(key)) return false;
  }
  return true;
}

/** A position's key, with the position itself while a walk has it at hand. */
type WalkStep = readonly [PositionKey, Chess | undefined];

/** Each lesson's `cleanNext` answers: a lesson never changes, and replaying moves is slow. */
const nextKeys = new WeakMap<Lesson, Map<PositionKey, readonly PositionKey[]>>();

/**
 * The positions the guide's moves at `key` lead to, leaving out the learner's
 * non-book moves and the opponent's rare ones (`countedReplies`). The position
 * `pos`, when the walk has it, saves reading the key, which costs more than
 * playing the moves. A step carries its position only when its move was just
 * played; one from the cache carries none.
 */
function cleanNext(lesson: Lesson, key: PositionKey, pos: Chess | undefined): readonly WalkStep[] {
  let byKey = nextKeys.get(lesson);
  if (!byKey) nextKeys.set(lesson, (byKey = new Map()));
  const known = byKey.get(key);
  if (known) return known.map((next) => [next, undefined]);
  // A shipped lesson's keys and moves are checked (check.ts), so this skips
  // playMove's checks and move names.
  const from = pos ?? readPositionKey(key)!;
  const learner = from.turn === lesson.side;
  const steps = countedMoves(lesson.positions[key], learner).map(({ uci }): WalkStep => {
    const after = from.clone();
    after.play(parseUci(uci)!);
    return [positionKey(after), after];
  });
  byKey.set(
    key,
    steps.map(([next]) => next),
  );
  return steps;
}
