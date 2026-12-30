/**
 * A lesson as one person plays it, so that everything that reads its counts
 * (the chance of getting to a trap, how often it is fallen for, the order of
 * the list) is about them and not about every player at their level.
 */
import type { Chess } from 'chessops/chess';

import { ROUNDING } from '@/analysis/quality';
import { keyTurn, playUnchecked, positionKey, readPositionKey } from '@/game/replay';
import { cached } from '@/lesson/cache';
import type {
  Lesson,
  LessonMove,
  LessonPosition,
  PositionKey,
  SetupMeasure,
  SetupMove,
  SetupNode,
} from '@/lesson/lesson';
import { setupTree } from '@/lesson/setupTree';
import { bandShare } from '@/lesson/share';
import { positionHash } from '@/progress/progress';
import { atOnce, type Steps } from '@/slices';

import { gamesIn, gamesOf, type PlayedMove, playedMoves } from './moves';
import type { ProfileGame } from './profile';

/**
 * `lesson` with the counts of a person's `games` wherever the learner's
 * opponent moves and they have one (`LessonPosition.byPerson`): in the guide,
 * and in the set-ups' lines, whose trapped share they then change
 * (`trappedBy`). One game counts there. Everywhere else the band's counts
 * stay, so the numbers past their games are those of players like them.
 * It is `lesson` itself where they never got to any of it. Example: they
 * played 6.Bg5 in both their games from the Stafford's 5…Bc5, so they play into
 * that trap every time, where 15% of all players do; it still pays only as
 * often as the lines after 6.Bg5 win.
 *
 * ```ts
 * lessonOpportunities(personLesson(lesson, profile.games), band, line);
 * ```
 */
export const personLesson = (lesson: Lesson, games: readonly ProfileGame[]): Lesson =>
  atOnce(personLessonSteps(lesson, games));

/** `personLesson`, for `inSlices`. */
export function* personLessonSteps(lesson: Lesson, games: readonly ProfileGame[]): Steps<Lesson> {
  let byGames = kept.get(lesson);
  if (!byGames) kept.set(lesson, (byGames = new WeakMap()));
  let theirs = byGames.get(games);
  if (!theirs) byGames.set(games, (theirs = yield* countGames(lesson, games)));
  return theirs;
}
// One lesson for every screen that asks, so what is worked out from it is kept too
// (`cached`), and let go with the shipped one or the games.
const kept = new WeakMap<Lesson, WeakMap<readonly ProfileGame[], Lesson>>();

function* countGames(lesson: Lesson, games: readonly ProfileGame[]): Steps<Lesson> {
  const bands = lesson.popularity?.ratingBands;
  if (!bands || !games.length) return lesson;
  const played = playedMoves(games);
  const counted: Counted = (entry, position) =>
    countedBy(entry, played.get(position), bands.length);
  const changed: Record<PositionKey, LessonPosition> = {};
  let onLines = false;
  for (const [key, entry] of Object.entries(lesson.positions)) {
    if (keyTurn(key) === lesson.side) continue;
    yield;
    const stored = entry.setup?.lines;
    const lines = stored && countedLines(stored, linePositions(lesson, key), counted);
    const own = counted(entry, positionHash(key));
    if (own === entry && lines === stored) continue;
    onLines ||= lines !== stored;
    changed[key] = { ...own, ...(lines && { setup: { ...entry.setup!, lines } }) };
  }
  if (!Object.keys(changed).length) return lesson;
  const theirs = { ...lesson, positions: { ...lesson.positions, ...changed } };
  if (!onLines) return theirs;
  // `setupTree` keeps the trees of `theirs`, so from here only what they don't hold may change, never `lines`.
  for (const [key, entry] of Object.entries(theirs.positions)) {
    if (!entry.setup) continue;
    yield;
    const setup = trappedBy(theirs, lesson, key, entry.setup);
    if (setup !== entry.setup) theirs.positions[key] = { ...entry, setup };
  }
  return theirs;
}

/** An entry, at the position of a `positionHash`, counting the person's games alone; the entry itself where none is from there. */
type Counted = <E extends LessonPosition | SetupNode>(entry: E, position: string) => E;

/** `entry` counting the games of `played` alone, in each of `bands`. */
function countedBy<E extends LessonPosition | SetupNode>(
  entry: E,
  played: readonly PlayedMove[] | undefined,
  bands: number,
): E {
  if (!played) return entry;
  const inEach = (count: number) => Array<number>(bands).fill(count);
  const moves = entry.moves.map((move: LessonMove | SetupMove) => ({
    ...move,
    games: inEach(gamesOf(played, move.uci)),
  }));
  return { ...entry, moves, games: inEach(gamesIn(played)), byPerson: true };
}

/** `node`, the opponent's turn on a set-up's lines, with each such turn from it on as `counted` makes it at its place in `positions`. */
function countedLines(
  node: SetupNode,
  positions: ReadonlyMap<SetupNode, string>,
  counted: Counted,
): SetupNode {
  let changed = false;
  const moves = node.moves.map((reply) => {
    const [answer] = reply.then?.moves ?? [];
    if (!answer?.then) return reply;
    const then = countedLines(answer.then, positions, counted);
    if (then === answer.then) return reply;
    changed = true;
    return { ...reply, then: { ...reply.then, moves: [{ ...answer, then }] } };
  });
  return counted(changed ? { ...node, moves } : node, positions.get(node)!);
}

/**
 * The `positionHash` of each of the opponent's turns on a set-up's stored
 * lines, from the set-up of `lesson` at `key`. Kept with the lesson: playing them out is
 * most of what `personLesson` costs, and a person's games load a page at a time.
 */
const linePositions = (lesson: Lesson, key: PositionKey): ReadonlyMap<SetupNode, string> =>
  cached(positionsOf, lesson, key, () => {
    const positions = new Map<SetupNode, string>();
    const walk = (node: SetupNode, pos: Chess) => {
      positions.set(node, positionHash(positionKey(pos)));
      for (const { uci, then } of node.moves) {
        const [answer] = then?.moves ?? [];
        if (answer?.then) walk(answer.then, playUnchecked(pos.clone(), uci, answer.uci));
      }
    };
    walk(lesson.positions[key].setup!.lines!, readPositionKey(key)!);
    return positions;
  });
const positionsOf = new WeakMap<Lesson, Map<string, ReadonlyMap<SetupNode, string>>>();

/**
 * `setup`, stored at `key`, with its trapped share (`SetupEnds.won`) changed to
 * what `theirs`, the lesson as they play it, makes of its lines; `setup`
 * itself where they have no game on them. How well the trap pays once it is
 * fallen for stays as measured.
 */
function trappedBy(
  theirs: Lesson,
  shipped: Lesson,
  key: PositionKey,
  setup: SetupMeasure,
): SetupMeasure {
  const lines = setupTree(theirs, key);
  if (!lines || !hasPerson(lines)) return setup;
  const bandLines = setupTree(shipped, key)!;
  const paid = setup.score.filter((score) => score > 0);
  return {
    ...setup,
    byPerson: true,
    won: setup.won.map((won, band) => theirTrapped(lines, bandLines, band, won)),
    // A band that never falls for it has no score there: the others say what it pays.
    score: setup.score.map(
      (score) => score || paid.reduce((sum, other) => sum + other, 0) / (paid.length || 1),
    ),
  };
}

/**
 * The stored trapped share `won` of `band`, for a person who plays its `lines`
 * as they do where they have games and as the band does (`bandLines`)
 * elsewhere. Each turn of theirs moves it by what their games change there,
 * as often as the band gets to it: lines they play to the end count as they
 * went, and the rest at the band's share for them (`calibration`).
 */
function theirTrapped(lines: SetupNode, bandLines: SetupNode, band: number, won: number): number {
  const calibrated = calibration(wonShare(bandLines, band), won);
  // How much their games from a turn on change the share. Both trees are the same moves, counted apart, so move `n` of one is move `n` of the other.
  const changeAt = (node: SetupNode, bandNode: SetupNode): number => {
    if (node.byPerson) {
      const sure = theirEnds(node, band);
      const past = 1 - sure.known;
      const wonPast =
        past > ROUNDING ? past * calibrated((wonShare(node, band) - sure.won) / past) : 0;
      return sure.won + wonPast - calibrated(wonShare(bandNode, band));
    }
    const share = bandShare(node, band);
    return node.moves.reduce((change, reply, n) => {
      const next = nextTurn(reply);
      if (!next || reply.then?.end) return change;
      const bandNext = nextTurn(bandNode.moves[n])!;
      return change + (share(reply) ?? 0) * changeAt(next, bandNext);
    }, 0);
  };
  // Never less than the lines their games win for sure, nor more than those they don't lose for sure.
  const sure = theirEnds(lines, band);
  const most = Math.min(1, sure.won + Math.max(0, 1 - sure.known));
  const share = Math.min(most, Math.max(sure.won, won + changeAt(lines, bandLines)));
  // A list shows none only for exactly 0.
  return share > ROUNDING ? share : 0;
}

/**
 * Turns a share of a set-up's stored lines into what the importer would have
 * measured, whose walk also weighed replies too rare to store. `stored` becomes
 * `measured` (a `stored` of 0 too), 0 and 1 stay as they are, and the rest falls
 * evenly between. Example: with 0.4
 * of the lines measured as 0.3, 0.2 of them is 0.15, and 0.7 is 0.65. Counts
 * are stored rounded, so a `sum` of shares can be just over 1.
 */
const calibration = (stored: number, measured: number) => (sum: number) => {
  const share = Math.min(1, sum);
  return share <= stored && stored > 0
    ? (measured * share) / stored
    : measured + ((1 - measured) * (share - stored)) / (1 - stored);
};

/** Whether a person's games are counted anywhere on `node`'s lines. */
const hasPerson = (node: SetupNode): boolean =>
  !!node.byPerson ||
  node.moves.some((reply) => {
    const next = nextTurn(reply);
    return !!next && hasPerson(next);
  });

/** The opponent's next turn on a set-up's lines, after their `reply` and the learner's answer, where the lines go on. */
const nextTurn = (reply: SetupMove) => reply.then?.moves[0]?.then;

/** What a person's games say of the lines below a position, in shares of all of those lines. */
interface TheirEnds {
  /** Those their games play to the end, a concrete advantage or not, or leave by a reply the lines don't store. */
  readonly known: number;
  /** Those of `known` that end in one. */
  readonly won: number;
}

/**
 * What the games counted on `node`'s lines, from the opponent's turn on, say
 * of how they end, in `band`: a line is known where they have games at its last
 * reply. Another order of moves can bring them in below a turn they never had.
 */
function theirEnds(node: SetupNode, band: number): TheirEnds {
  const share = bandShare(node, band);
  let known = node.byPerson ? 1 : 0;
  let won = 0;
  for (const reply of node.moves) {
    const played = share(reply) ?? 0;
    const next = nextTurn(reply);
    if (node.byPerson && reply.then?.end) won += played;
    if (!next || reply.then?.end) continue;
    const below = theirEnds(next, band);
    won += played * below.won;
    // A reply that goes on is known only as far as what is below it.
    known += played * (below.known - (node.byPerson ? 1 : 0));
  }
  return { known, won };
}

/** The share of the lines below `node`, the opponent's turn, that end in a concrete advantage in `band` (`SetupNode.end`). */
function wonShare(node: SetupNode, band: number): number {
  const share = bandShare(node, band);
  let won = 0;
  for (const reply of node.moves) {
    const played = share(reply) ?? 0;
    const next = nextTurn(reply);
    if (reply.then?.end) won += played;
    else if (played && next) won += played * wonShare(next, band);
  }
  return won;
}
