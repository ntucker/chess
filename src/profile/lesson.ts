/**
 * A lesson as one person plays it, so that everything that reads its counts
 * (the chance of getting to a trap, how often it is fallen for, the order of
 * the list) is about them and not about every player at their level.
 */
import type { Chess } from 'chessops/chess';

import { keyTurn, playUnchecked, positionKey, readPositionKey } from '@/game/replay';
import type {
  Lesson,
  LessonMove,
  LessonPosition,
  PositionKey,
  SetupMeasure,
  SetupMove,
  SetupNode,
} from '@/lesson/lesson';
import { gamesIn } from '@/lesson/select';
import { setupTree } from '@/lesson/setupTree';
import { bandShare } from '@/lesson/share';

import { playedAt } from './moves';
import type { ProfileGame } from './profile';

/**
 * `lesson` with the counts of a person's `games` wherever the learner's
 * opponent moves and they have one (`LessonPosition.person`): in the guide,
 * and in the set-ups' lines, whose trapped share they then change
 * (`trappedBy`). One game counts there. Everywhere else the band's counts
 * stay, so the numbers past their games are those of players like them.
 * It is `lesson` itself where they never got to any of it. Example: they
 * played 6.Bg5 in both their games from the Stafford's 5…Bc5, so that trap is
 * fallen for every time, where 15% of all players do.
 *
 * ```ts
 * lessonOpportunities(personLesson(lesson, profile.games), band, line);
 * ```
 */
export function personLesson(lesson: Lesson, games: readonly ProfileGame[]): Lesson {
  const bands = lesson.popularity?.ratingBands;
  if (!bands || !games.length) return lesson;
  const counted = <E extends LessonPosition | SetupNode>(entry: E, key: PositionKey) =>
    countedBy(entry, games, key, bands.length);
  const changed: Record<PositionKey, LessonPosition> = {};
  for (const [key, entry] of Object.entries(lesson.positions)) {
    if (keyTurn(key) === lesson.side) continue;
    const lines =
      entry.setup?.lines && countedLines(entry.setup.lines, readPositionKey(key)!, counted);
    const own = counted(entry, key);
    if (own === entry && lines === entry.setup?.lines) continue;
    changed[key] = { ...own, ...(lines && { setup: { ...entry.setup!, lines } }) };
  }
  if (!Object.keys(changed).length) return lesson;
  const theirs = { ...lesson, positions: { ...lesson.positions, ...changed } };
  for (const [key, entry] of Object.entries(theirs.positions)) {
    if (!entry.setup) continue;
    const setup = trappedBy(theirs, lesson, key, entry.setup);
    if (setup !== entry.setup) theirs.positions[key] = { ...entry, setup };
  }
  return theirs;
}

/** `entry`, the position `key`, counting `games` alone in each of `bands`; `entry` itself where none is from there. */
function countedBy<E extends LessonPosition | SetupNode>(
  entry: E,
  games: readonly ProfileGame[],
  key: PositionKey,
  bands: number,
): E {
  const played = playedAt(games, key);
  if (!played.length) return entry;
  const inEach = (count: number) => Array<number>(bands).fill(count);
  const moves = entry.moves.map((move: LessonMove | SetupMove) => ({
    ...move,
    games: inEach(played.find(({ uci }) => uci === move.uci)?.games ?? 0),
  }));
  return { ...entry, moves, games: inEach(gamesIn(played)), person: true };
}

/** `node`, the opponent's turn on a set-up's lines at `pos`, with each such turn below it as `counted` makes it. */
function countedLines(
  node: SetupNode,
  pos: Chess,
  counted: (node: SetupNode, key: PositionKey) => SetupNode,
): SetupNode {
  let changed = false;
  const moves = node.moves.map((reply) => {
    const [answer] = reply.then?.moves ?? [];
    if (!answer?.then) return reply;
    const then = countedLines(
      answer.then,
      playUnchecked(pos.clone(), reply.uci, answer.uci),
      counted,
    );
    if (then === answer.then) return reply;
    changed = true;
    return { ...reply, then: { ...reply.then, moves: [{ ...answer, then }] } };
  });
  return counted(changed ? { ...node, moves } : node, positionKey(pos));
}

/**
 * `setup`, stored at `key`, with its trapped share (`SetupEnds.won`) moved to
 * what `theirs`, the lesson as they play it, makes of its lines; `setup`
 * itself where they have no game on them. The stored share was measured by a
 * walk that also weighed replies too rare to store, so it moves by as much as
 * the lines' own share does from `shipped`'s (`movedShare`). How well the trap
 * pays once it is fallen for stays as measured.
 */
function trappedBy(
  theirs: Lesson,
  shipped: Lesson,
  key: PositionKey,
  setup: SetupMeasure,
): SetupMeasure {
  const lines = setupTree(theirs, key);
  if (!lines || !hasPerson(lines)) return setup;
  const bands = setup.won.map((_, band) => band);
  const now = wonShares(lines, readPositionKey(key)!, bands);
  const before = wonShares(setupTree(shipped, key)!, readPositionKey(key)!, bands);
  const paid = setup.score.filter((score) => score > 0);
  return {
    ...setup,
    won: setup.won.map((won, band) => movedShare(won, before[band], now[band])),
    // A band that never falls for it has no score there: the others say what it pays.
    score: setup.score.map(
      (score) => score || paid.reduce((sum, other) => sum + other, 0) / (paid.length || 1),
    ),
  };
}

/** Whether a person's games are counted anywhere on `node`'s lines. */
const hasPerson = (node: SetupNode): boolean =>
  !!node.person ||
  node.moves.some(({ then }) =>
    then?.moves.some((answer) => answer.then && hasPerson(answer.then)),
  );

/**
 * `share`, moved as far toward 0 or 1 as `now` is from `before`: 0 where
 * `now` is, 1 where `now` is, and `share` where nothing changed. Example: 0.3
 * where `before` is 0.2 and `now` 0.6 is halfway up to 1, so 0.65.
 */
const movedShare = (share: number, before: number, now: number) =>
  now >= before
    ? share + (1 - share) * (before < 1 ? (now - before) / (1 - before) : 0)
    : (share * now) / before;

/**
 * In each of `bands`, the share of the lines below `node`, the opponent's
 * turn at `pos`, that end in a concrete advantage or the game's end.
 */
function wonShares(node: SetupNode, pos: Chess, bands: readonly number[]): number[] {
  const shares = bands.map((band) => bandShare(node, band));
  const won = bands.map(() => 0);
  for (const reply of node.moves) {
    const played = shares.map((share) => share(reply) ?? 0);
    if (!played.some((share) => share > 0)) continue;
    const after = wonAfter(reply, pos.clone(), bands);
    played.forEach((share, band) => (won[band] += share * after[band]));
  }
  return won;
}

/** `wonShares` once `reply` is played at `pos`, and the learner's answer. Plays on `pos`. */
function wonAfter({ uci, then }: SetupMove, pos: Chess, bands: readonly number[]): number[] {
  const all = (share: number) => bands.map(() => share);
  if (then?.end) return all(1);
  const [answer] = then?.moves ?? [];
  playUnchecked(pos, uci, ...(answer ? [answer.uci] : []));
  if (answer?.then) return wonShares(answer.then, pos, bands);
  return all(pos.isEnd() ? 1 : 0);
}
