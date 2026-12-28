/**
 * A lesson as one person plays it, so that everything that reads its counts
 * (the chance of getting to a trap, how often it is fallen for, the order of
 * the list) is about them and not about every player at their level.
 */
import type { Chess } from 'chessops/chess';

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
  Uci,
} from '@/lesson/lesson';
import { lineKeys } from '@/lesson/select';
import { setupTree } from '@/lesson/setupTree';
import { bandShare, moveGames, positionGames } from '@/lesson/share';
import { positionHash } from '@/progress/progress';

import { gamesIn, gamesOf, type PlayedMove, playedMoves } from './moves';
import type { ProfileGame } from './profile';

/**
 * `lesson` with the counts of a person's `games` wherever the learner's
 * opponent moves and they have one (`LessonPosition.byPerson`): in the guide,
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
  let byGames = kept.get(lesson);
  if (!byGames) kept.set(lesson, (byGames = new WeakMap()));
  let theirs = byGames.get(games);
  if (!theirs) byGames.set(games, (theirs = countGames(lesson, games)));
  return theirs;
}
// One lesson for every screen that asks, so what is worked out from it is kept too
// (`cached`), and let go with the shipped one or the games.
const kept = new WeakMap<Lesson, WeakMap<readonly ProfileGame[], Lesson>>();

function countGames(lesson: Lesson, games: readonly ProfileGame[]): Lesson {
  const bands = lesson.popularity?.ratingBands;
  if (!bands || !games.length) return lesson;
  const played = playedMoves(games);
  const counted: Counted = (entry, position) =>
    countedBy(entry, played.get(position), bands.length);
  const changed: Record<PositionKey, LessonPosition> = {};
  let onLines = false;
  for (const [key, entry] of Object.entries(lesson.positions)) {
    if (keyTurn(key) === lesson.side) continue;
    const stored = entry.setup?.lines;
    const lines = stored && countedLines(stored, linePositions(stored, key), counted);
    const own = counted(entry, positionHash(key));
    if (own === entry && lines === stored) continue;
    onLines ||= lines !== stored;
    changed[key] = { ...own, ...(lines && { setup: { ...entry.setup!, lines } }) };
  }
  if (!Object.keys(changed).length) return lesson;
  const theirs = { ...lesson, positions: { ...lesson.positions, ...changed } };
  if (!onLines) return theirs;
  for (const [key, entry] of Object.entries(theirs.positions)) {
    if (!entry.setup) continue;
    const setup = trappedBy(theirs, lesson, key, entry.setup);
    if (setup !== entry.setup) theirs.positions[key] = { ...entry, setup };
  }
  return theirs;
}

/** Where a line leaves a person's games: they moved there, and never as the line does. */
export interface LineLeft {
  /** The move they never played, by its place in the line. */
  readonly ply: number;
  /** How many of their games were in the position. */
  readonly games: number;
}

/** Where `line`, from the start of `lesson` as a person plays it (`personLesson`), first leaves their games, if it does. */
export function lineLeft(lesson: Lesson, line: readonly Uci[]): LineLeft | undefined {
  const keys = lineKeys(line);
  for (const [ply, uci] of line.entries()) {
    const entry = lesson.positions[keys[ply]];
    if (!entry?.byPerson) continue;
    const move = entry.moves.find((played) => played.uci === uci);
    // Their games count alike in every band.
    if (!move || !moveGames(move, 0)) return { ply, games: positionGames(entry, 0)! };
  }
  return undefined;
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
 * `lines`, from the set-up at `key`. Kept with the lines: playing them out is
 * most of what `personLesson` costs, and a person's games load a page at a time.
 */
const linePositions = (lines: SetupNode, key: PositionKey): ReadonlyMap<SetupNode, string> =>
  cached(positionsOf, lines, '', () => {
    const positions = new Map<SetupNode, string>();
    const walk = (node: SetupNode, pos: Chess) => {
      positions.set(node, positionHash(positionKey(pos)));
      for (const { uci, then } of node.moves) {
        const [answer] = then?.moves ?? [];
        if (answer?.then) walk(answer.then, playUnchecked(pos.clone(), uci, answer.uci));
      }
    };
    walk(lines, readPositionKey(key)!);
    return positions;
  });
const positionsOf = new WeakMap<SetupNode, Map<string, ReadonlyMap<SetupNode, string>>>();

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
  const now = wonShares(lines, bands);
  const before = wonShares(setupTree(shipped, key)!, bands);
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
  !!node.byPerson ||
  node.moves.some(({ then }) =>
    then?.moves.some((answer) => answer.then && hasPerson(answer.then)),
  );

/**
 * `share`, moved as far toward 0 or 1 as `now` is from `before`: 0 or 1
 * where `now` is, and `share` where nothing changed. Example: 0.3
 * where `before` is 0.2 and `now` 0.6 is halfway up to 1, so 0.65.
 */
const movedShare = (share: number, before: number, now: number) =>
  now >= before
    ? share + (1 - share) * (before < 1 ? (now - before) / (1 - before) : 0)
    : (share * now) / before;

/**
 * In each of `bands`, the share of the lines below `node`, the opponent's
 * turn, that end in a concrete advantage (`SetupNode.end`).
 */
function wonShares(node: SetupNode, bands: readonly number[]): number[] {
  const shares = bands.map((band) => bandShare(node, band));
  const won = bands.map(() => 0);
  for (const reply of node.moves) {
    const played = shares.map((share) => share(reply) ?? 0);
    if (!played.some((share) => share > 0)) continue;
    const after = wonAfter(reply, bands);
    played.forEach((share, band) => (won[band] += share * after[band]));
  }
  return won;
}

/** `wonShares` once a reply is played, and the learner's answer. */
function wonAfter({ then }: SetupMove, bands: readonly number[]): readonly number[] {
  if (then?.end) return bands.map(() => 1);
  const [answer] = then?.moves ?? [];
  return answer?.then ? wonShares(answer.then, bands) : bands.map(() => 0);
}
