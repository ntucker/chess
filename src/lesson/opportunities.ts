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

import { keyTurn, playMove, positionKey, readPositionKey } from '@/game/replay';
import { findScore, type Move, rankBy, reachOf } from '@/opportunity/finder';
import { LIMITS } from '@/opportunity/limits';
import { setupPayoff, setupTrapped } from '@/opportunity/setups';
import { type Node, walkTo } from '@/opportunity/walk';

import {
  bandEnds,
  bestPlayFor,
  type Lesson,
  type LessonMove,
  type LessonPosition,
  type PositionKey,
  type Uci,
} from './lesson';
import { guideMoves, type MarkedMove, markedMoves, mistakeLine } from './mistakes';
import { bandShare } from './share';

/** The lesson's list from the board's position (`lessonOpportunities`): two parts, ranked apart. */
export interface LessonOpportunities {
  /** The measured set-ups ahead, best first. */
  readonly setups: readonly SetupOpportunity[];
  /** The marked mistakes ahead that no measured set-up holds, best first. */
  readonly mistakes: readonly MistakeOpportunity[];
}

/**
 * A set-up the importer measured, with what its row shows: its score is
 * reach × payoff, shown as Set up × Trapped × Gain (Definition).
 */
export interface SetupOpportunity {
  /** The set-up: the position the learner's entering move leads to, the opponent to move. */
  readonly key: PositionKey;
  /** The learner's entering move, and its name. */
  readonly entering: LessonMove;
  readonly san: string;
  /** The moves from the lesson's start through the board's position to the entering move. */
  readonly line: readonly Uci[];
  /** The marked mistakes the opponent may play there, most played in the band first. */
  readonly cues: readonly Cue[];
  /** The chance the opponent's moves lead from the board to the set-up (1 at it). Absent without a band. */
  readonly reach?: number;
  /** The share of its lines that end above the baseline (`setupTrapped`), where scored. */
  readonly trapped?: number;
  /** `payoff` ÷ `trapped`, where scored. */
  readonly gain?: number;
  /** The expected score where its lines end, over the higher of the board's and the before position's (`setupPayoff`). */
  readonly payoff?: number;
  /** `reach` × `payoff`. Absent without a band or a best-play score it counts from. */
  readonly score?: number;
}

/** One of a set-up's marked mistakes. */
export interface Cue {
  readonly move: LessonMove;
  readonly san: string;
  /** The cue: the position the mistake leads to. */
  readonly next: PositionKey;
  /** The mistake's share of the band's games at the set-up, where counted. */
  readonly share?: number;
  /** The learner's reply that punishes the mistake (`mistakeLine`), where the line has one. */
  readonly reply?: Uci;
  /** The punishment ends in mate. */
  readonly mates: boolean;
}

/** One of the other side's marked mistakes, with what its row shows. */
export interface MistakeOpportunity {
  /** The position the mistake is played in. */
  readonly key: PositionKey;
  /** The marked mistake: its name, cost and gains. */
  readonly move: LessonMove;
  readonly san: string;
  /** The cue: the position the mistake leads to. */
  readonly next: PositionKey;
  /**
   * Act I, then the mistake: the moves from the lesson's start, through the
   * board's position the list is from (`guideLines`).
   */
  readonly line: readonly Uci[];
  /**
   * The share of the band's games from the board's position that reach `key`
   * while the learner plays the guide's moves (`reachOf`; `guideLines` says
   * how positions the band doesn't count weigh). Absent without a band.
   */
  readonly reach?: number;
  /** The mistake's share of the band's games at `key`, where counted. */
  readonly share?: number;
  /** The learner's reply that punishes the mistake (`mistakeLine`), where the line has one. */
  readonly reply?: Uci;
  /** The punishment ends in mate. */
  readonly mates: boolean;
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
function markedMistakes(lesson: Lesson): readonly MarkedMove[] {
  let found = marked.get(lesson);
  if (!found) {
    found = markedMoves(lesson).filter(({ key }) => keyTurn(key) !== lesson.side);
    marked.set(lesson, found);
  }
  return found;
}
const marked = new WeakMap<Lesson, readonly MarkedMove[]>();

/**
 * The cues of the opportunities `lesson` lists from its start
 * (`lessonOpportunities`): its marked mistakes the guide leads to, in both
 * parts, wherever the board is now. Read once per lesson; no band is
 * needed, since which mistakes the guide leads to doesn't depend on one.
 */
export function guideCues(lesson: Lesson): ReadonlySet<PositionKey> {
  let found = cues.get(lesson);
  if (!found) {
    const { setups, mistakes } = lessonOpportunities(lesson, undefined, []);
    found = new Set([
      ...setups.flatMap(({ cues }) => cues.map(({ next }) => next)),
      ...mistakes.map(({ next }) => next),
    ]);
    cues.set(lesson, found);
  }
  return found;
}
const cues = new WeakMap<Lesson, ReadonlySet<PositionKey>>();

/**
 * How many times the walk's depth a move order through the moves it went may
 * take and still count: a longer detour is rare, and counting further costs
 * a pass per ply where a circle goes round (twice costs what the fewest-move
 * reach did, measured on the Caro-Kann).
 */
const DETOUR = 2;

/** Where the guide's walk starts: the board's position and its key. */
type WalkStart = Pick<Node, 'key' | 'pos'>;

/** How many positions' lists and walks each lesson keeps: the board's and the few it steps between. */
const KEPT = 16;

/**
 * `kept`'s value for `key`, made once and kept among the `KEPT` most recently
 * asked for, so the positions the board steps back and forth between stay.
 */
function remember<T>(kept: Map<string, T>, key: string, make: () => T): T {
  let value = kept.get(key);
  // Asked for again: moved to the newest end, which a Map keeps in order of setting.
  if (value !== undefined) kept.delete(key);
  else value = make();
  kept.set(key, value);
  if (kept.size > KEPT) kept.delete(kept.keys().next().value!);
  return value;
}

/**
 * The opportunities of `lesson` in `band` (an index into its rating bands,
 * none where it has no counts) still ahead of the board after `line`, the
 * moves from the lesson's start, in two parts (`LessonOpportunities`), each
 * with the scored rows best first, then the unscored; ties go by reach, then
 * by the line, as the finder ranks its finds (`rankBy`). Only what the
 * guide's moves reach from the board's position is listed, as the finder
 * keeps only finds on the guide for a lesson, so reach rises as the line
 * nears a set-up and one the opponent has answered drops out; a set-up stays
 * listed while the board is at it. In a band, a set-up that traps nothing or
 * pays no more than `LIMITS.minPayoff` from the board makes no row. Worked
 * out once per lesson, band and position.
 */
export function lessonOpportunities(
  lesson: Lesson,
  band: number | undefined,
  line: readonly Uci[],
): LessonOpportunities {
  let byLine = listed.get(lesson);
  if (!byLine) listed.set(lesson, (byLine = new Map()));
  return remember(byLine, `${band} ${line.join(' ')}`, () => rankOpportunities(lesson, band, line));
}
/** Each lesson's lists, by band and the board's line. */
const listed = new WeakMap<Lesson, Map<string, LessonOpportunities>>();

const NONE: LessonOpportunities = { setups: [], mistakes: [] };

/** `lessonOpportunities`, worked out. */
function rankOpportunities(
  lesson: Lesson,
  band: number | undefined,
  line: readonly Uci[],
): LessonOpportunities {
  const marks = markedMistakes(lesson);
  if (!marks.length) return NONE;
  // The board's moves are the game's, so they play.
  const from = walkTo(lesson.start, line)!;
  const walk = guideLines(lesson, band, new Set(marks.map(({ key }) => key)), from);
  const reachAt = reachOf(walk.start, walk.moves, walk.plies);
  // Every move the walk takes is on the guide, so reach counts those alone.
  // Without a band there are no counts to reach by.
  const onGuide = (key: PositionKey) => (band === undefined ? undefined : reachAt(key, true));
  // The marks on each measured set-up, which are its cues.
  const atSetup = new Map<PositionKey, MarkedMove[]>();
  for (const mark of marks) {
    if (!lesson.positions[mark.key].setup) continue;
    const cues = atSetup.get(mark.key);
    if (cues) cues.push(mark);
    else atSetup.set(mark.key, [mark]);
  }
  const board = bestPlayFor(lesson.positions[from.key], lesson.side);
  const setups = [...atSetup].flatMap(([key, cues]) => {
    const into = walk.lines.get(key);
    if (!into) return [];
    // At the set-up itself, the board's last move entered it.
    const before =
      walk.before(key) ?? (line.length ? walkTo(lesson.start, line.slice(0, -1))!.key : undefined);
    if (before === undefined) return [];
    const row = setupOpportunity(
      lesson,
      band,
      { key, before, line: [...line, ...into], cues, reach: onGuide(key) },
      board,
    );
    return row ? [row] : [];
  });
  const mistakes = marks.flatMap(({ key, move }): MistakeOpportunity[] => {
    const into = walk.lines.get(key);
    if (!into || atSetup.has(key)) return [];
    const { san, next, share, reply, mates } = cueAt(lesson, band, key, move);
    const gain = band === undefined ? undefined : move.mistake?.gain?.[band];
    const reach = onGuide(key);
    return [
      {
        key,
        move,
        san,
        next,
        line: [...line, ...into, move.uci],
        reach,
        share,
        reply,
        mates,
        gain,
        score:
          gain === undefined || share === undefined || reach === undefined
            ? undefined
            : findScore(reach, share, gain),
      },
    ];
  });
  return { setups: setups.sort(byRank), mistakes: mistakes.sort(byRank) };
}

/** The marked mistake `move` at `key` as a cue, its share in `band` where counted. */
function cueAt(lesson: Lesson, band: number | undefined, key: PositionKey, move: LessonMove): Cue {
  const after = readPositionKey(key)!;
  const { san } = playMove(after, move.uci)!; // which plays it on `after`
  const punished = mistakeLine(lesson, key, move);
  return {
    move,
    san,
    next: positionKey(after),
    share: bandShare(lesson.positions[key], band)(move),
    reply: punished[1],
    mates: mates(key, punished),
  };
}

/** Where a set-up the guide's walk reaches sits, for its row (`setupOpportunity`). */
interface SetupAt {
  readonly key: PositionKey;
  /** The position the learner's entering move is played in. */
  readonly before: PositionKey;
  /** The moves from the lesson's start to the set-up, ending with the entering move. */
  readonly line: readonly Uci[];
  /** Its marks, which are its cues. */
  readonly cues: readonly MarkedMove[];
  readonly reach?: number;
}

/**
 * The set-up `at` as a row, `board` the learner's best-play score at the
 * board where searched: none where the board came into the set-up by a move
 * the lesson doesn't hold (a transposition), or where, in a band, it traps
 * nothing or pays no more than `LIMITS.minPayoff` (`setupMeasured`). Its
 * entering move is always the learner's, since only the other side's
 * mistakes are marks.
 */
function setupOpportunity(
  lesson: Lesson,
  band: number | undefined,
  { key, before, line, cues, reach }: SetupAt,
  board: number | undefined,
): SetupOpportunity | undefined {
  const uci = line.at(-1)!;
  const entering = lesson.positions[before]?.moves.find((move) => move.uci === uci);
  if (!entering) return undefined;
  const row: SetupOpportunity = {
    key,
    entering,
    san: playMove(readPositionKey(before)!, uci)!.san,
    line,
    cues: cues
      .map(({ move }) => cueAt(lesson, band, key, move))
      .sort((a, b) => (b.share ?? -1) - (a.share ?? -1)),
    reach,
  };
  if (band === undefined) return row;
  const measured = setupMeasured(lesson, band, key, before, board);
  if (!measured) return row;
  const { payoff, trapped } = measured;
  if (!trapped || payoff <= LIMITS.minPayoff) return undefined;
  return {
    ...row,
    trapped,
    gain: payoff / trapped,
    payoff,
    score: reach === undefined ? undefined : reach * payoff,
  };
}

/**
 * The payoff and trapped share in `band` of the set-up at `key`, entered from
 * `before`, counted from the higher of `board` (the learner's best-play
 * score at the board, which counts as `before`'s where unsearched) and
 * `before`'s score (Definition). None where the set-up's or `before`'s score
 * is missing.
 */
function setupMeasured(
  lesson: Lesson,
  band: number,
  key: PositionKey,
  before: PositionKey,
  board: number | undefined,
): { readonly payoff: number; readonly trapped: number } | undefined {
  const at = lesson.positions[key];
  const scores = {
    setup: bestPlayFor(at, lesson.side),
    before: bestPlayFor(lesson.positions[before], lesson.side),
  };
  if (scores.setup === undefined || scores.before === undefined) return undefined;
  const counted = { setup: scores.setup, before: scores.before, board: board ?? scores.before };
  const ends = bandEnds(at.setup!, band);
  return {
    payoff: setupPayoff(ends, counted),
    trapped: setupTrapped(ends, counted),
  };
}

/** Best first, as the finder ranks (`rankBy`), by each row's line. */
const byRank = rankBy<SetupOpportunity | MistakeOpportunity>(({ line }) => line);

/** A move of the guide's walk (`guideLevels`): from one position to the next. */
interface GuideStep {
  readonly from: PositionKey;
  readonly to: PositionKey;
  readonly move: LessonMove;
  /** The learner's move, among the guide's (`guideMoves`). */
  readonly learner: boolean;
}

/**
 * The guide's moves from `start`, level by level (each level the moves one
 * ply deeper): the moves the finder counts as on the guide, the learner's
 * (`guideMoves`) in the file's order, so how often the learner's side plays
 * a move never picks a line, and every one of the opponent's. Each position
 * is walked on from once, at the depth it is first reached.
 */
function* guideLevels(lesson: Lesson, start: WalkStart): Generator<readonly GuideStep[]> {
  const seen = new Set([start.key]);
  let level: (readonly [PositionKey, Chess])[] = [[start.key, start.pos]];
  while (level.length) {
    const steps: GuideStep[] = [];
    const next: (readonly [PositionKey, Chess])[] = [];
    for (const [from, pos] of level) {
      const entry = lesson.positions[from];
      if (!entry) continue;
      const learner = pos.turn === lesson.side;
      for (const move of learner ? guideMoves(lesson, from, lesson.side) : entry.moves) {
        // A shipped lesson's moves are checked (check.ts), so this skips playMove's checks and move names.
        const after = pos.clone();
        after.play(parseUci(move.uci)!);
        const to = positionKey(after);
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
function* sharedLevels(lesson: Lesson, start: WalkStart): Generator<readonly GuideStep[]> {
  let byStart = walks.get(lesson);
  if (!byStart) walks.set(lesson, (byStart = new Map()));
  const walk = remember(byStart, start.key, () => ({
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
interface GuideWalk {
  readonly levels: (readonly GuideStep[])[];
  readonly rest: Generator<readonly GuideStep[]>;
}
const walks = new WeakMap<Lesson, Map<PositionKey, GuideWalk>>();

/**
 * The guide's levels down to one past the deepest of `wanted` (so the moves
 * played there, the mistakes into their cues, count toward reach), or all of
 * them.
 */
function levelsTo(
  lesson: Lesson,
  wanted: ReadonlySet<PositionKey>,
  start: WalkStart,
): readonly (readonly GuideStep[])[] {
  const levels: (readonly GuideStep[])[] = [];
  const left = new Set(wanted);
  left.delete(start.key);
  for (const level of sharedLevels(lesson, start)) {
    levels.push(level);
    if (!left.size) break;
    for (const { to } of level) left.delete(to);
  }
  return levels;
}

/**
 * The guide's levels (`levelsTo`) weighed in `band`: the moves `reachOf`
 * reads, each with the opponent's share, and the line into each of `wanted`:
 * of the lines with fewest moves, the one games play most often. Where the
 * band has no counts at a position (often deep in a line, past what the
 * explorer was asked), its guide moves take its games equally, so reach is
 * of the games that come that far.
 */
function guideLines(
  lesson: Lesson,
  band: number | undefined,
  wanted: ReadonlySet<PositionKey>,
  walkStart: WalkStart,
) {
  const start = walkStart.key;
  // Each position reached: how deep, how likely its likeliest fewest-move line, and that line's last step.
  const reached = new Map<
    PositionKey,
    { depth: number; odds: number; from?: PositionKey; uci?: Uci }
  >([[start, { depth: 0, odds: 1 }]]);
  const moves: Move[] = [];
  const shares = new Map<PositionKey, (move: LessonMove) => number>();
  const shareAt = (key: PositionKey) => {
    let share = shares.get(key);
    if (!share) shares.set(key, (share = walkShare(lesson.positions[key], band)));
    return share;
  };
  const levels = levelsTo(lesson, wanted, walkStart);
  levels.forEach((level, i) => {
    const depth = i + 1;
    for (const { from, to, move, learner } of level) {
      const share = learner ? 1 : shareAt(from)(move);
      moves.push({ from, to, share, guided: true, chosen: learner });
      const odds = reached.get(from)!.odds * share;
      const known = reached.get(to);
      if (!known || (known.depth === depth && odds > known.odds)) {
        reached.set(to, { depth, odds, from, uci: move.uci });
      }
    }
  });
  return {
    start,
    moves,
    plies: DETOUR * levels.length,
    lines: linesInto(reached, wanted),
    /** Where the line into `key` (`lines`) last moved from: none at the walk's start. */
    before: (key: PositionKey) => reached.get(key)?.from,
  };
}

/**
 * Each of `entry`'s moves' share of its games in `band` for the walk: as
 * counted (none for a move without counts), or, where the band counts no
 * move here, an equal part each.
 */
function walkShare(entry: LessonPosition, band: number | undefined) {
  const share = bandShare(entry, band);
  const counted = entry.moves.some((move) => share(move) !== undefined);
  return (move: LessonMove) => (counted ? (share(move) ?? 0) : 1 / entry.moves.length);
}

/** The line into each of `wanted` the walk reached, back along each position's last step. */
function linesInto(
  reached: ReadonlyMap<PositionKey, { readonly from?: PositionKey; readonly uci?: Uci }>,
  wanted: ReadonlySet<PositionKey>,
): Map<PositionKey, Uci[]> {
  const lineTo = (key: PositionKey): Uci[] => {
    const { from, uci } = reached.get(key)!;
    return from === undefined ? [] : [...lineTo(from), uci!];
  };
  return new Map([...wanted].filter((key) => reached.has(key)).map((key) => [key, lineTo(key)]));
}

/** Whether the punishment ends in checkmate: `line`, a mistake's (`mistakeLine`), played from `key`. */
function mates(key: PositionKey, line: readonly Uci[]): boolean {
  const pos = readPositionKey(key)!;
  // Checked lines (check.ts), so this skips playMove's checks and move names, as `guideLevels` does.
  for (const uci of line) pos.play(parseUci(uci)!);
  return pos.isCheckmate();
}
