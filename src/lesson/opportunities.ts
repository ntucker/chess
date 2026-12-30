/**
 * A lesson's list of opportunities (docs/plans/opportunities.md, pieces G
 * and M): the set-ups the importer measured (`LessonPosition.setup`), ranked
 * by reach × payoff in the opponent's band, then the marked mistakes of the
 * side the learner plays against that no set-up holds, ranked by what
 * knowing each is worth per game (`Mistake.gain`), until every lesson's
 * set-ups are measured. The two scores measure different things, so they
 * rank apart. Derived from the lesson file on demand; nothing stores the list.
 */
import type { Chess } from 'chessops/chess';
import { parseUci } from 'chessops/util';

import {
  keyTurn,
  playMove,
  playUnchecked,
  positionKey,
  readPositionKey,
  sanAt,
} from '@/game/replay';
import { firstOfEach } from '@/group';
import { findScore, rankBy, setupsBestFirst } from '@/opportunity/finder';
import { LIMITS } from '@/opportunity/limits';
import { setupPayoff, setupTrapped, setupWorth } from '@/opportunity/setups';
import { append, gamesFrom, likeliestWay, type Node, reachIn, walkTo } from '@/opportunity/walk';
import { atOnce, type Steps } from '@/slices';

import {
  bandEnds,
  bestPlayFor,
  type Lesson,
  type LessonMove,
  type LessonPosition,
  type PositionKey,
  type Uci,
} from './lesson';
import { cached, remember } from './cache';
import { guideMoves, type MarkedMove, markedMoves, markId, mistakeLine } from './mistakes';
import { guideMove, type LineLeft, lineLeft, type LineStep } from './select';
import {
  type BandShare,
  bandShares,
  byShare,
  type CountedShare,
  measuredIn,
  playedOnce,
} from './share';
import { type OddsMove, type TrapOdds, trapOdds } from './trapOdds';

/** A lesson whose opportunities the page lists, in the forms their readers take. */
export interface CountedLesson {
  /** As its file has it, whose lines Practice plays: the rows' marks are of them. */
  readonly shipped: Lesson;
  /** As the person played against plays it, if there is one (`personLesson`), else as shipped: what the numbers count. */
  readonly lesson: Lesson;
  /** The opponent's band in its counts (`opponentBand`), which ranks its rows. */
  readonly band: number | undefined;
}

/** The lesson's list from the board's position (`lessonOpportunities`): two parts, ranked apart. */
export interface LessonOpportunities {
  /** The measured set-ups ahead, best first. */
  readonly setups: readonly SetupOpportunity[];
  /** The marked mistakes ahead that no set-up row holds, best first. */
  readonly mistakes: readonly MistakeOpportunity[];
  /** How often the opponent falls into any trap ahead, after each guide move at the board. */
  readonly ahead: TrapsAhead;
}

/** How often the opponent falls into a trap after each guide move at the board: empty without a band. */
export interface TrapsAhead {
  /** Where each marked mistake the guide's moves lead to is played, the board's position too: more than `odds` counts. */
  readonly traps: ReadonlySet<PositionKey>;
  /** What follows each move, where some counted game falls into one of them (`trapOdds`). */
  readonly odds: ReadonlyMap<Uci, TrapOdds>;
}

/** How often games get from the board to an opportunity, the learner steering for it. */
interface Reached {
  /** The chance the opponent's moves lead there (1 at it). Absent without a band. */
  readonly reach?: number;
  /** `reach` rests on a move the person whose games it counts played in one of them, who may not repeat it (`Move.once`). */
  readonly reachOnce?: true;
  /** Where its line leaves that person's games, where none of them gets there. */
  readonly left?: LineLeft;
}

/**
 * A set-up the importer measured, with what its row shows: its score is
 * reach × payoff, shown as Set up × Trapped × Gain (Definition).
 */
export interface SetupOpportunity extends Reached {
  /** The set-up: the position the learner's entering move leads to, the opponent to move. */
  readonly key: PositionKey;
  /** The position the entering move is played in. */
  readonly before: PositionKey;
  /** The learner's entering move, and its name. */
  readonly entering: LessonMove;
  readonly san: string;
  /** The moves from the lesson's start through the board's position to the entering move. */
  readonly line: readonly Uci[];
  /** The marked mistakes the opponent may play there, most played in the band first. */
  readonly cues: readonly MistakeCue[];
  /** The share of its lines that end above the baseline (`setupTrapped`), where scored. */
  readonly trapped?: number;
  /** `payoff` ÷ `trapped`, where scored and worth setting (`setupWorth`). */
  readonly gain?: number;
  /** The expected score where its lines end, over the higher of the board's and the before position's (`setupPayoff`). */
  readonly payoff?: number;
  /** `reach` × `payoff`. Absent without a band or a best-play score it counts from. */
  readonly score?: number;
}

/** What an opportunity's meters read, each where measured. */
export interface MeterValues {
  /** Set up: how often the learner's games get there. */
  readonly reach?: number;
  /** Trapped: how often the opponent then errs. */
  readonly share?: number;
  /** Gain: what each time adds to the learner's winning chances. */
  readonly gain?: number;
}

/** A set-up's meters, the lesson's (`lessonOpportunities`) or a saved or found one's; none where the list has no row for it. */
export const setupMeters = (
  setup: Pick<SetupOpportunity, 'reach' | 'trapped' | 'gain'> | undefined,
): MeterValues => ({
  reach: setup?.reach,
  share: setup?.trapped,
  gain: setup?.gain,
});

/**
 * An opponent's marked mistake, shown in a set-up's row or in a row of its own
 * (`MistakeOpportunity`), with its share of the games at the position it is
 * played in, where counted or estimated.
 */
export interface MistakeCue extends BandShare {
  /** The marked mistake: its name, cost and gains. */
  readonly move: LessonMove;
  readonly san: string;
  /** The cue: the position the mistake leads to. */
  readonly next: PositionKey;
  /** The learner's reply that punishes the mistake (`mistakeLine`), where the line has one. */
  readonly reply?: Uci;
  /** The punishment ends in mate. */
  readonly mates: boolean;
}

/** One of the other side's marked mistakes, with what its row shows. */
export interface MistakeOpportunity extends MistakeCue, Reached {
  /** The position the mistake is played in. */
  readonly key: PositionKey;
  /**
   * Act I, then the mistake: the moves from the lesson's start, through the
   * board's position the list is from.
   */
  readonly line: readonly Uci[];
  /** What knowing the punishment is worth per game at the cue in the band (`Mistake.gain`), where measured. */
  readonly gain?: number;
  /**
   * `reach` × `share` × `gain` (`findScore`): what knowing it is worth per
   * game. Absent where the gain isn't measured yet (a trap migrated from a
   * guide) or the band has no counts for the mistake.
   */
  readonly score?: number;
}

/**
 * The other side's marked mistakes in `lesson`, each with the position it is
 * played in, in the file's order. Read once per lesson, since a big lesson
 * has many positions and the screen asks on every render.
 */
export function markedMistakes(lesson: Lesson): readonly MarkedMove[] {
  let found = marked.get(lesson);
  if (!found) {
    found = markedMoves(lesson).filter(({ key }) => keyTurn(key) !== lesson.side);
    marked.set(lesson, found);
  }
  return found;
}
const marked = new WeakMap<Lesson, readonly MarkedMove[]>();

/**
 * How many times the walk's depth a move order through the moves it went may
 * take and still count: a longer detour is rare, and counting further costs
 * more, since a position counts again at each number of moves it is reached
 * after (twice costs what the fewest-move reach did, measured on the
 * Caro-Kann).
 */
const DETOUR = 2;

/** Where the guide's walk starts: the board's position and its key. */
type WalkStart = Pick<Node, 'key' | 'pos'>;

/** How many positions' lists and walks each lesson keeps: the board's and the few it steps between. */
const KEPT = 16;

/**
 * The opportunities of `lesson` in `band` (an index into its rating bands,
 * none where it has no counts) still ahead of the board after `line`, the
 * moves from the lesson's start, in two parts (`LessonOpportunities`), each
 * with the scored rows best first, then the unscored; ties go as the finder
 * ranks its finds (`rankBy`). Only what the guide's moves reach from the
 * board's position is listed, as the finder keeps only finds on the guide for
 * a lesson, so reach rises as the line nears a set-up and one the opponent has
 * answered drops out; a set-up stays listed while the board is at it. In a
 * band, a set-up that traps nothing or pays no more than `LIMITS.minPayoff`
 * from the board makes no row (as the plan's Definition says), and its marks
 * are listed as mistakes instead, so no marked trap leaves the list. One that a
 * person's games got to keeps its row, to say how seldom they fall for it.
 * Worked out once per lesson, band and position.
 */
export function lessonOpportunities(
  lesson: Lesson,
  band: number | undefined,
  line: readonly Uci[],
): LessonOpportunities {
  let byLine = listed.get(lesson);
  if (!byLine) listed.set(lesson, (byLine = new Map()));
  return remember(byLine, listKey(band, line), KEPT, () =>
    atOnce(rankOpportunities(lesson, band, line)),
  );
}
/** Each lesson's lists, by band and the board's line. */
const listed = new WeakMap<Lesson, Map<string, LessonOpportunities>>();

/**
 * `lessonOpportunities`' list if it is already worked out and still kept, else `undefined`:
 * it never walks, so a render can read it without waiting.
 */
export const keptOpportunities = (
  lesson: Lesson,
  band: number | undefined,
  line: readonly Uci[],
): LessonOpportunities | undefined => listed.get(lesson)?.get(listKey(band, line));

const listKey = (band: number | undefined, line: readonly Uci[]) => `${band} ${line.join(' ')}`;

const NONE: LessonOpportunities = {
  setups: [],
  mistakes: [],
  ahead: { traps: new Set(), odds: new Map() },
};

/**
 * Whether the list after `line` counts games of the person whose counts
 * `lesson` has (`personLesson`): on a guide move ahead, or on a set-up's
 * lines. The board itself can be one they never had, and another order of moves
 * get back to theirs: they open 1.Nf3 e5 2.e4 Nf6, and the board is after
 * 1.e4 e5.
 */
export function personAhead(lesson: Lesson, line: readonly Uci[]): boolean {
  const onLines = (key: PositionKey) => !!lesson.positions[key]?.setup?.byPerson;
  const board = walkTo(lesson.start, line)!;
  if (onLines(board.key)) return true;
  for (const level of sharedLevels(lesson, board)) {
    if (level.some(({ from, to }) => lesson.positions[from].byPerson || onLines(to))) return true;
  }
  return false;
}

/** `lessonOpportunities`, worked out afresh: a step for each level of the guide's walk, each set-up and each mark. */
export function* rankOpportunities(
  lesson: Lesson,
  band: number | undefined,
  line: readonly Uci[],
): Steps<LessonOpportunities> {
  const marks = markedMistakes(lesson);
  if (!marks.length) return NONE;
  // The board's moves are the game's, so they play.
  const from = walkTo(lesson.start, line)!;
  const walk = yield* weighGuide(lesson, band, new Set(marks.map(({ key }) => key)), from);
  // Without a band there are no counts to reach or trap by.
  const counted = band === undefined ? undefined : yield* countGames(walk);
  const reached = (key: PositionKey, into: readonly LineStep[]): Reached => {
    if (!counted) return {};
    const { reach, once } = counted.reached(key);
    return {
      reach,
      ...(once && { reachOnce: true }),
      ...(!reach && { left: lineLeft(lesson, into) }),
    };
  };
  const wayInto = (key: PositionKey): readonly LineStep[] | undefined => {
    const into = walk.into.get(key);
    // A person's games can get there by a longer way alone, which is then the one to show.
    if (!into || !counted || walk.played(key) || !counted.reached(key).reach) return into;
    return counted.wayInto(key);
  };
  const ahead: TrapsAhead = counted
    ? { traps: new Set(walk.into.keys()), odds: counted.odds }
    : NONE.ahead;
  // The marks on each measured set-up, which are its cues.
  const atSetup = new Map<PositionKey, MarkedMove[]>();
  for (const mark of marks) {
    if (!lesson.positions[mark.key].setup) continue;
    const cues = atSetup.get(mark.key);
    if (cues) cues.push(mark);
    else atSetup.set(mark.key, [mark]);
  }
  const board = bestPlayFor(lesson.positions[from.key], lesson.side);
  const setups: SetupOpportunity[] = [];
  for (const [key, cues] of atSetup) {
    yield;
    const into = wayInto(key);
    if (!into) continue;
    // At the set-up itself, the board's last move entered it.
    const before =
      into.at(-1)?.from ?? (line.length ? walkTo(lesson.start, line.slice(0, -1))!.key : undefined);
    if (before === undefined) continue;
    const row = setupOpportunity(
      lesson,
      band,
      { key, before, line: [...line, ...movesOf(into)], cues, reached: reached(key, into) },
      board,
    );
    if (row) setups.push(row);
  }
  // A mark whose set-up makes no row here keeps its own.
  const setupRows = new Set(setups.map(({ key }) => key));
  const mistakes: MistakeOpportunity[] = [];
  for (const mark of marks) {
    yield;
    const { key, move } = mark;
    if (setupRows.has(key)) continue;
    const into = wayInto(key);
    if (!into) continue;
    const cue = cueAt(lesson, band, mark);
    const gain = band === undefined ? undefined : move.mistake?.gain?.[band];
    const at = reached(key, into);
    mistakes.push({
      ...cue,
      key,
      line: [...line, ...movesOf(into), move.uci],
      ...at,
      gain,
      score:
        gain === undefined || cue.share === undefined || at.reach === undefined
          ? undefined
          : findScore(at.reach, cue.share, gain),
    });
  }
  return {
    setups: setups.sort(setupsBestFirst),
    mistakes: mistakes.sort(mistakesBestFirst),
    ahead,
  };
}

/**
 * The opportunities of all of `lessons` still ahead after `line`, in the two parts each has
 * (`lessonOpportunities`), ranked together. Each is listed once, by the first lesson that lists it,
 * whose numbers and lines it shows; a mistake only where no lesson lists a set-up at its position.
 */
export function allOpportunities(lessons: readonly CountedLesson[], line: readonly Uci[]) {
  const lists = lessons.map((of) => ({ of, ...lessonOpportunities(of.lesson, of.band, line) }));
  const setups = firstOfEach(
    lists.flatMap(({ of, setups }) => setups.map((opportunity) => ({ of, opportunity }))),
    ({ opportunity }) => opportunity.key,
  );
  const held = new Set(setups.map(({ opportunity: { key } }) => key));
  const mistakes = firstOfEach(
    lists.flatMap(({ of, mistakes }) => mistakes.map((opportunity) => ({ of, opportunity }))),
    ({ opportunity: { key, move } }) => markId(key, move.uci),
  ).filter(({ opportunity: { key } }) => !held.has(key));
  return {
    setups: setups.sort((a, b) => setupsBestFirst(a.opportunity, b.opportunity)),
    mistakes: mistakes.sort((a, b) => mistakesBestFirst(a.opportunity, b.opportunity)),
  };
}

/** `lesson`'s marked mistake `mark` as a cue, its share in `band` where counted. */
const cueAt = (lesson: Lesson, band: number | undefined, mark: MarkedMove): MistakeCue => {
  const shareOf = bandShares(lesson.positions[mark.key], band);
  return { ...playedCue(lesson, mark), ...shareOf(mark.move) };
};

/**
 * What the board tells of `lesson`'s marked mistake `mark` as a cue: the same
 * in every band and from every position, so worked out once per mark, which is
 * one lesson's (`markedMistakes` keeps them).
 */
const playedCue = (lesson: Lesson, mark: MarkedMove): PlayedCue =>
  cached(playedCues, mark, '', () => {
    const { key, move } = mark;
    const after = readPositionKey(key)!;
    const { san } = playMove(after, move.uci)!; // which plays it on `after`
    const punished = mistakeLine(lesson, key, move);
    return {
      move,
      san,
      next: positionKey(after),
      reply: punished[1],
      mates: endsInMate(key, punished),
    };
  });
type PlayedCue = Omit<MistakeCue, keyof BandShare>;
const playedCues = new WeakMap<MarkedMove, Map<string, PlayedCue>>();

/** Where a set-up the guide's walk reaches sits, for its row (`setupOpportunity`). */
interface SetupAt {
  readonly key: PositionKey;
  /** The position the learner's entering move is played in. */
  readonly before: PositionKey;
  /** The moves from the lesson's start to the set-up, ending with the entering move. */
  readonly line: readonly Uci[];
  /** Its marks, which are its cues. */
  readonly cues: readonly MarkedMove[];
  readonly reached: Reached;
}

/**
 * The set-up `at` as a row, `board` the learner's best-play score at the
 * board where searched: none where the board came into the set-up by a move
 * the lesson doesn't hold (a transposition), or where, in a band, it traps
 * nothing or pays no more than `LIMITS.minPayoff` (`setupWorth`), as the
 * finder keeps its set-ups. A person who has been there keeps it all the same,
 * so the row says how seldom they fall for it. Its entering move is always the
 * learner's, since only the other side's mistakes are marks.
 */
function setupOpportunity(
  lesson: Lesson,
  band: number | undefined,
  { key, before, line, cues, reached }: SetupAt,
  board: number | undefined,
): SetupOpportunity | undefined {
  const uci = line.at(-1)!;
  const entering = guideMove(lesson, before, uci);
  if (!entering) return undefined;
  const measured = band === undefined ? undefined : setupMeasured(lesson, band, key, before, board);
  const worth =
    measured &&
    (setupWorth(measured, LIMITS.minPayoff) ??
      // It shows no gain, since knowing it gains nothing.
      (lesson.positions[key].byPerson && measured));
  if (measured && !worth) return undefined;
  return {
    key,
    before,
    entering,
    san: sanAt(before, uci),
    line,
    cues: cues.map((mark) => cueAt(lesson, band, mark)).sort(byShare),
    ...reached,
    ...(worth && {
      ...worth,
      score: reached.reach === undefined ? undefined : reached.reach * worth.payoff,
    }),
  };
}

/**
 * The payoff and trapped share in `band` of the set-up at `key`, entered from
 * `before`, counted from the higher of `board` (the learner's best-play
 * score at the board) and `before`'s score (Definition). None where any of
 * the three scores is missing, which the checker refuses (`setupBoards`).
 */
function setupMeasured(
  lesson: Lesson,
  band: number,
  key: PositionKey,
  before: PositionKey,
  board: number | undefined,
): { readonly payoff: number; readonly trapped: number } | undefined {
  const at = lesson.positions[key];
  const setup = bestPlayFor(at, lesson.side);
  const beforeScore = bestPlayFor(lesson.positions[before], lesson.side);
  if (setup === undefined || beforeScore === undefined || board === undefined) return undefined;
  const scores = { setup, before: beforeScore, board };
  const ends = bandEnds(at.setup!, band);
  return { payoff: setupPayoff(ends, scores), trapped: setupTrapped(ends, scores) };
}

/** Mistakes best first, as the finder ranks its set-ups (`setupsBestFirst`). */
const mistakesBestFirst = rankBy<MistakeOpportunity>(
  ({ line }) => line,
  ({ gain }) => gain,
);

/**
 * What a guide move does toward the lesson's nearest opportunity (a marked
 * mistake of the other side, at a set-up or alone): the learner's enters the
 * position where the mistake is played (`enters`); either side's leads on
 * toward it (`leads`), named by that set-up's name where it has one.
 */
export type RouteStep = {
  /** The opportunity it enters or heads for: the position its mistake is played in. */
  readonly to: PositionKey;
} & (
  | { readonly kind: 'enters' }
  | {
      readonly kind: 'leads';
      readonly name?: string;
      /** The opponent's move leaves the learner a move that sets a trap. */
      readonly next?: true;
    }
);

/**
 * Each position of `lesson`'s guide where a guide move, the learner's or the
 * opponent's, heads for one of its opportunities, with what each such move
 * does (`RouteStep`), by position, so a line that transposes into a route
 * finds it too. A move leading to several is named for the nearest, in
 * moves. Worked out once per lesson, whatever the band, from the guide's
 * walk from the start (`sharedLevels`), which a set-up's guide reads too.
 * Example: in the Stafford after 5.d3, 5...Bc5 enters the set-up where 6.Bg5
 * is a mistake; 4.Nxc6, and after it 4...dxc6, lead to its nearest, "Pin
 * that backfires".
 */
export function opportunityRoutes(
  lesson: Lesson,
): ReadonlyMap<PositionKey, ReadonlyMap<Uci, RouteStep>> {
  let found = routes.get(lesson);
  if (!found) routes.set(lesson, (found = walkRoutes(lesson)));
  return found;
}
const routes = new WeakMap<Lesson, ReadonlyMap<PositionKey, ReadonlyMap<Uci, RouteStep>>>();

/** `opportunityRoutes`, worked out: back from each opportunity along the guide's moves, nearest first. */
function walkRoutes(lesson: Lesson): Map<PositionKey, Map<Uci, RouteStep>> {
  const found = new Map<PositionKey, Map<Uci, RouteStep>>();
  const targets = new Set(markedMistakes(lesson).map(({ key }) => key));
  if (!targets.size) return found;
  const into = new Map<PositionKey, WalkMove[]>();
  for (const level of levelsTo(lesson, targets, walkTo(lesson.start, [])!)) {
    for (const step of level) {
      const steps = into.get(step.to);
      if (steps) steps.push(step);
      else into.set(step.to, [step]);
    }
  }
  // Each position that heads for an opportunity: the nearest.
  const nearest = new Map([...targets].map((key) => [key, key]));
  // Where the learner's next move enters one. Complete before any other position
  // is walked, as the targets come first in the queue.
  const oneFromTarget = new Set<PositionKey>();
  const queue = [...targets];
  for (const to of queue) {
    const target = nearest.get(to)!;
    const name = lesson.positions[target].setup?.name;
    for (const { from, move } of into.get(to) ?? []) {
      // Only the learner's move reaches a target, where the opponent is to move.
      const step: RouteStep = targets.has(to)
        ? { kind: 'enters', to }
        : { kind: 'leads', to: target, name, ...(oneFromTarget.has(to) && { next: true }) };
      if (targets.has(to)) oneFromTarget.add(from);
      const steps = found.get(from);
      if (steps) steps.set(move.uci, step);
      else found.set(from, new Map([[move.uci, step]]));
      if (!nearest.has(from)) {
        nearest.set(from, target);
        queue.push(from);
      }
    }
  }
  return found;
}

/** A move of the guide's walk (`guideLevels`): from one position to the next. */
interface WalkMove {
  readonly from: PositionKey;
  readonly to: PositionKey;
  readonly move: LessonMove;
  /** The learner's move, among the guide's (`guideMoves`). */
  readonly learner: boolean;
}

/**
 * The moves the list's walk takes at `from`, where the board is `pos` (the
 * learner's guide moves, `guideMoves`, and every one of the opponent's), each
 * with the position it leads to. A move that isn't legal there is skipped,
 * so the checker (check.ts), which reports it, can walk any lesson; move
 * names (playMove's) are left out.
 */
function* walkSteps(lesson: Lesson, from: PositionKey, pos: Chess) {
  for (const move of guideMoves(lesson, from, lesson.side)) {
    const uci = parseUci(move.uci);
    if (!uci || !pos.isLegal(uci)) continue;
    const after = pos.clone();
    after.play(uci);
    yield { move, after, to: positionKey(after) };
  }
}

/**
 * The positions of `lesson` whose list shows a set-up (`lessonOpportunities`):
 * each set-up and each position the walk's moves (`walkSteps`) lead to one
 * from. A set-up's payoff counts from the board's best-play score
 * (`setupMeasured`), so the checker requires `LessonPosition.bestPlay` on
 * each. Example: in a Stafford lesson, the start, since 5.d3 Bc5 lies ahead.
 */
export function setupBoards(lesson: Lesson): Set<PositionKey> {
  const parents = new Map<PositionKey, PositionKey[]>();
  for (const from of Object.keys(lesson.positions)) {
    const pos = readPositionKey(from);
    if (pos) for (const { to } of walkSteps(lesson, from, pos)) append(parents, to, from);
  }
  const boards = new Set(
    Object.entries(lesson.positions).flatMap(([key, { setup }]) => (setup ? key : [])),
  );
  // Grows as it goes: each board's parents are boards too.
  for (const key of boards) for (const from of parents.get(key) ?? []) boards.add(from);
  return boards;
}

/**
 * The guide's moves from `start`, level by level (each level the moves one
 * ply deeper): the moves the finder counts as on the guide, the learner's
 * (`guideMoves`) in the file's order, so how often the learner's side plays
 * a move never picks a line, and every one of the opponent's (`walkSteps`).
 * Each position is walked on from once, at the depth it is first reached.
 */
function* guideLevels(lesson: Lesson, start: WalkStart): Generator<readonly WalkMove[]> {
  const seen = new Set([start.key]);
  let level: (readonly [PositionKey, Chess])[] = [[start.key, start.pos]];
  while (level.length) {
    const steps: WalkMove[] = [];
    const next: (readonly [PositionKey, Chess])[] = [];
    for (const [from, pos] of level) {
      const learner = pos.turn === lesson.side;
      for (const { move, after, to } of walkSteps(lesson, from, pos)) {
        steps.push({ from, to, move, learner });
        if (!seen.has(to)) {
          seen.add(to);
          next.push([to, after]);
        }
      }
    }
    yield steps;
    level = next;
  }
}

/**
 * The guide's levels of `lesson` from `start` (`guideLevels`), walked once per
 * lesson and position and only as deep as a reader asks, so the list in each
 * band shares one walk.
 */
function* sharedLevels(lesson: Lesson, start: WalkStart): Generator<readonly WalkMove[]> {
  let byStart = walks.get(lesson);
  if (!byStart) walks.set(lesson, (byStart = new Map()));
  const walk = remember(byStart, start.key, KEPT, () => ({
    levels: [],
    rest: guideLevels(lesson, start),
  }));
  for (let depth = 0; ; depth++) {
    if (depth === walk.levels.length) {
      const next = walk.rest.next();
      if (next.done) return;
      walk.levels.push(next.value);
    }
    yield walk.levels[depth];
  }
}
/** A lesson's guide levels walked so far, and the walk that goes on from there. */
interface WalkedLevels {
  readonly levels: (readonly WalkMove[])[];
  readonly rest: Generator<readonly WalkMove[]>;
}
const walks = new WeakMap<Lesson, Map<PositionKey, WalkedLevels>>();

/**
 * The guide's levels down to one past the deepest of `wanted` (so the moves
 * played there, the mistakes into their cues, count toward reach), or all of
 * them.
 */
function* levelsTo(
  lesson: Lesson,
  wanted: ReadonlySet<PositionKey>,
  start: WalkStart,
): Generator<readonly WalkMove[]> {
  const left = new Set(wanted);
  left.delete(start.key);
  for (const level of sharedLevels(lesson, start)) {
    yield level;
    if (!left.size) return;
    for (const { to } of level) left.delete(to);
  }
}

/** What `weighGuide` comes to. */
interface Walk {
  readonly start: PositionKey;
  readonly moves: readonly (OddsMove & WalkShare)[];
  readonly plies: number;
  /** The line into each position wanted: of those with fewest moves, the one games play most often. */
  readonly into: ReturnType<typeof stepsInto>;
  /** Whether any game plays the line into a position reached. */
  readonly played: (key: PositionKey) => boolean;
}

/**
 * The guide's levels (`levelsTo`) weighed in `band`: the moves games play
 * (`gamesFrom`), each with the opponent's share, and the line into each of
 * `wanted`. A step for each level.
 */
function* weighGuide(
  lesson: Lesson,
  band: number | undefined,
  wanted: ReadonlySet<PositionKey>,
  walkStart: WalkStart,
): Steps<Walk> {
  const start = walkStart.key;
  // Each position reached: how deep, how likely its likeliest fewest-move line, and that line's last step.
  const reached = new Map<
    PositionKey,
    { depth: number; odds: number; from?: PositionKey; uci?: Uci }
  >([[start, { depth: 0, odds: 1 }]]);
  const moves: (OddsMove & WalkShare)[] = [];
  const shares = new Map<PositionKey, ReturnType<typeof walkShare>>();
  const shareAt = (key: PositionKey) => {
    let share = shares.get(key);
    if (!share) shares.set(key, (share = walkShare(lesson.positions[key], band)));
    return share;
  };
  let depth = 0;
  for (const level of levelsTo(lesson, wanted, walkStart)) {
    depth++;
    for (const { from, to, move, learner } of level) {
      const weight = learner ? CHOSEN : shareAt(from)(move);
      const { share } = weight;
      const trap = !learner && move.mistake ? trapName(lesson, from, move) : undefined;
      const once = playedOnce(weight);
      moves.push({ from, to, ...weight, once, guided: true, chosen: learner, uci: move.uci, trap });
      const odds = reached.get(from)!.odds * share;
      const known = reached.get(to);
      if (!known || (known.depth === depth && odds > known.odds)) {
        reached.set(to, { depth, odds, from, uci: move.uci });
      }
    }
    yield;
  }
  return {
    start,
    moves,
    plies: DETOUR * depth,
    into: stepsInto(reached, wanted),
    played: (key) => !!reached.get(key)?.odds,
  };
}

/**
 * How often the games of `walk` (`weighGuide`) get to a position, and what
 * follows each of the board's moves (`trapOdds`). Both read one layout of the
 * games, since a big lesson's takes a while, unless some shares are guessed. A
 * guess says nothing of how often a trap catches, so for traps no game is
 * counted past one. A step for each, all told a while in a big lesson.
 */
function* countGames({ start, moves, plies }: Walk) {
  const games = gamesFrom(start, moves, plies);
  yield;
  const unguessed = moves.some(({ guessed }) => guessed)
    ? gamesFrom(
        start,
        moves.map((move) => (move.guessed ? { ...move, share: 0 } : move)),
        plies,
      )
    : games;
  yield;
  const reached = reachIn(games);
  yield;
  const wayInto = (key: PositionKey) => likeliestWay(games, key);
  return { reached, wayInto, odds: trapOdds(unguessed) };
}

/** What a list calls the trap `move`, a marked mistake at `key`, falls into: its set-up's name, its own, or else the move ("Bg5?"). */
const trapName = (lesson: Lesson, key: PositionKey, move: LessonMove) =>
  lesson.positions[key].setup?.name ?? move.mistake?.name ?? `${sanAt(key, move.uci)}?`;

/**
 * Each of `entry`'s moves' share of its games in `band` for the walk
 * (`bandShares`): none for a move the band doesn't count, since the games
 * that leave the guide don't reach what lies past it. Where the band
 * measured nothing here (no band, or a position lichess wasn't asked about
 * yet), an equal part each, `guessed`.
 */
function walkShare(
  entry: LessonPosition,
  band: number | undefined,
): (move: LessonMove) => WalkShare {
  if (band === undefined || !measuredIn(entry, band)) {
    const equal = { share: 1 / entry.moves.length, guessed: true };
    return () => equal;
  }
  const shares = bandShares(entry, band);
  return (move) => {
    const { share = 0, ofGames } = shares(move);
    return { share, ofGames, guessed: false };
  };
}

/** A move's share for the walk, and whether it only stands in for one the band never measured. */
interface WalkShare extends CountedShare {
  readonly share: number;
  readonly guessed: boolean;
}

/** The learner's own move, which they always play. */
const CHOSEN: WalkShare = { share: 1, guessed: false };

/** The line into each of `wanted` the walk reached, back along each position's last step. */
function stepsInto(
  reached: ReadonlyMap<PositionKey, Partial<LineStep>>,
  wanted: ReadonlySet<PositionKey>,
): Map<PositionKey, LineStep[]> {
  const lineTo = (key: PositionKey): LineStep[] => {
    const { from, uci } = reached.get(key)!;
    return from === undefined ? [] : [...lineTo(from), { from, uci: uci! }];
  };
  return new Map([...wanted].filter((key) => reached.has(key)).map((key) => [key, lineTo(key)]));
}

const movesOf = (steps: readonly LineStep[]) => steps.map(({ uci }) => uci);

/** Whether the punishment ends in checkmate: `line`, a mistake's (`mistakeLine`), played from `key`. */
export function endsInMate(key: PositionKey, line: readonly Uci[]): boolean {
  return playUnchecked(readPositionKey(key)!, ...line).isCheckmate();
}
