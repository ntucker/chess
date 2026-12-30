/**
 * Set-ups the learner saved (docs/plans/opportunity-guide.md, piece 10),
 * remembered on the device by lesson: each the line into the set-up, the
 * numbers its one source measured and its lines (`GuideLines`), which the
 * network answers behind them don't outlive, so its guide opens at once on
 * any later visit. One saved from the set-up estimate holds only its likely
 * mistakes until a measure walks its lines (`withMeasure`); a lesson plays
 * each measured mistake back as it plays its own marks (`withSavedSetups`).
 * It is read and saved through src/resources/savedSetups.ts.
 */
import { Chess } from 'chessops/chess';
import { INITIAL_FEN } from 'chessops/fen';

import { isObject, parseStoredObject } from '@/context/storage';
import { lastStep, playMove } from '@/game/replay';
import { cached, latest } from '@/lesson/cache';
import { findPlays, thousandths, writeFinds } from '@/lesson/finds';
import { type GameGuides, type GuideSource, isLesson } from '@/lesson/guides';
import type { GuidePages, Lesson, PositionKey, Uci } from '@/lesson/lesson';
import {
  type GuideLine,
  type GuideLines,
  guideOf,
  type GuideOutline,
  holdsMistake,
  type OpportunityGuide,
  outlineOf,
  walkedLines,
} from '@/lesson/opportunityGuide';
import { type GuidePath, inGuideOrder } from '@/lesson/openings';
import type { CountedLesson } from '@/lesson/opportunities';
import { guideMove, lineKeys } from '@/lesson/select';
import type { SharedGuide } from '@/lesson/shared';
import { bandRatings, RATING_BANDS } from '@/lichess/explorer';
import { isMaiaRating } from '@/maia/ratings';
import { accountsOf, choiceKey, gameNoun, isPersonChoice } from '@/profile/person';
import { listed } from '@/words';

import { findScore, rankBy } from './finder';
import { LIMITS } from './limits';
import type { Setup, WalkedLines } from './setups';
import { estimateSource, type ReplySource } from './walk';

/** A set-up as the device keeps it: how it is entered, what its one source measured, and its lines. */
export interface SavedSetup {
  /** The moves from the lesson's start to the set-up, the learner's entering move last. */
  readonly line: readonly Uci[];
  /** Whose replies measured it: its numbers never rank beside another source's. */
  readonly source: ReplySource;
  /** Set up: how often the source's games reached it from where it was found. */
  readonly reach: number;
  /** `reach` rests on one game of the person it was found against (`Setup.reachOnce`). */
  readonly reachOnce?: true;
  /** Trapped: how often its lines end in the learner's favor (the estimate's: how often a mistake is played). */
  readonly trapped: number;
  /** `trapped` rests on a move that person played in one game (`Setup.trappedOnce`). */
  readonly trappedOnce?: true;
  /** Gain: what each of those adds to the learner's winning chances. */
  readonly gain: number;
  /**
   * Its lines: the whole walk once `measured`, before that its likely
   * mistakes, one or more. None where the measure found that no likely reply
   * is a mistake, so there is no trap.
   */
  readonly lines: GuideLines;
  /** Whether a measure walked `lines` (`withMeasure`). */
  readonly measured: boolean;
  /** The `MEASURE_REVISION` that measured it: none before there were any. */
  readonly revision?: number;
}

/**
 * Raised when a measure starts to answer differently, so that older ones are
 * done again (`needsMeasure`). 1: a line ends where it comes back to a
 * position it went through, so a repeated check counts once.
 */
export const MEASURE_REVISION = 1;

/**
 * Whether `setup` is to be measured when opened: it never was, or its measure
 * is outdated, of an older revision. One with no mistake on its lines has
 * nothing to trap with by any revision. An outdated measure stays in use until
 * a new one is whole: a set-up saved against a person removed since can't be
 * measured any more.
 */
export const needsMeasure = ({
  measured,
  revision = 0,
  lines,
}: Pick<SavedSetup, 'measured' | 'revision' | 'lines'>) =>
  !measured || (revision < MEASURE_REVISION && holdsMistake(lines));

/** Every lesson's saved set-ups, by lesson id. */
export type SavedSetups = Readonly<Record<string, readonly SavedSetup[]>>;

/**
 * The position `setup` enters, which keys it: one is kept per set-up.
 * Worked out once per set-up, since it replays the line.
 */
export function savedKey(setup: Pick<SavedSetup, 'line'>): PositionKey {
  let key = keys.get(setup);
  if (key === undefined) keys.set(setup, (key = lastStep(setup.line).key));
  return key;
}
const keys = new WeakMap<Pick<SavedSetup, 'line'>, PositionKey>();

/** `setup`'s guide, from its own lines, played from the initial position, each share credited to `setup`'s source or its estimate's. Worked out once per set-up. */
export const savedGuide = (setup: SavedSetup): OpportunityGuide =>
  cached(guides, setup, '', () => {
    const { source, line, lines } = setup;
    const sources = { counted: source, estimated: estimateSource(source) };
    return withTrap(setup, guideOf(INITIAL_FEN, line, lines, undefined, sources));
  });
const guides = new WeakMap<SavedSetup, Map<string, OpportunityGuide>>();

/** `setup`'s guide's outline (`outlineOf`), what its list row shows. Worked out once per set-up. */
export const savedOutline = (setup: SavedSetup): GuideOutline =>
  cached(outlines, setup, '', () =>
    withTrap(setup, outlineOf(INITIAL_FEN, setup.line, setup.lines)),
  );
const outlines = new WeakMap<SavedSetup, Map<string, GuideOutline>>();

/** Whether `setup`'s measure found that it traps nothing: a mistake there, if any, wins nothing. */
const isCleared = ({ measured, trapped }: Pick<SavedSetup, 'measured' | 'trapped'>) =>
  measured && !trapped;

/** `guide`, `setup`'s, with no `cause` where its measure cleared it, and whether its trap rests on one game. */
const withTrap = <T extends GuideOutline>(setup: SavedSetup, guide: T): T => ({
  ...guide,
  ...(isCleared(setup) && { cause: undefined }),
  ...(setup.trappedOnce && { once: true }),
});

/**
 * The set-up estimate's `setup` (`estimateSetups`, run from `from`, the moves
 * from the start) as the device keeps it: its likely mistakes, not yet
 * measured.
 */
export const estimatedSetup = (
  from: readonly Uci[],
  { line, reach, reachOnce, trapped, trappedOnce, gain, mistakes }: Setup,
  source: ReplySource,
): SavedSetup =>
  rounded({
    line: [...from, ...line],
    source,
    reach,
    ...(reachOnce && { reachOnce }),
    trapped,
    ...(trappedOnce && { trappedOnce }),
    gain,
    lines: mistakes.map(({ uci, share, ofGames, estimated, cost }) => ({
      uci,
      share,
      ofGames,
      estimated,
      cost,
    })),
    measured: false,
  });

/**
 * `seed` with its measure (`measureSetup`): while it runs, its lines as far
 * as the answers go, where they show any (a screen's view of it filling
 * in); once `whole`, its lines and the Trapped and Gain they give. Both are 0
 * where that is no `setup`: its lines trap nothing, or by the full searches
 * none of the estimate's mistakes is one, which leaves it no lines. Its Set
 * up stays the one found, since a measure opens at the set-up.
 */
export function withMeasure(
  seed: SavedSetup,
  {
    setup,
    walked,
    whole,
  }: { readonly setup?: Setup; readonly walked?: WalkedLines; readonly whole: boolean },
): SavedSetup {
  // An outdated one keeps its old lines until the new ones are whole.
  if (!needsMeasure(seed) || (seed.measured && !whole)) return seed;
  const lines = walked ? walkedLines(walked.lines, walked.defence) : [];
  if (whole) {
    const { trapped, trappedOnce, gain } = setup ?? { trapped: 0, trappedOnce: undefined, gain: 0 };
    return rounded({
      ...seed,
      trapped,
      trappedOnce,
      gain,
      lines,
      measured: true,
      revision: MEASURE_REVISION,
    });
  }
  // Lines with no mistake yet (only the best defence searched) keep the seed's, so the guide
  // keeps its cause and a save keeps the mistake `parseSavedSetups` asks of it.
  return holdsMistake(lines) ? rounded({ ...seed, lines }) : seed;
}

/** `setup` with its numbers to a thousandth, finer than any screen shows. */
const rounded = (setup: SavedSetup): SavedSetup => ({
  ...setup,
  reach: thousandths(setup.reach),
  trapped: thousandths(setup.trapped),
  gain: thousandths(setup.gain),
  lines: roundedLines(setup.lines),
});

const roundedLines = (lines: GuideLines): GuideLines =>
  lines.map(({ share, cost, then, ...line }) => ({
    ...line,
    // One person's stays whole, as its count is read from it (`personCount`): a rounded 1 of 1,600 games would read 2.
    ...(share !== undefined && { share: line.ofGames ? share : thousandths(share) }),
    ...(cost !== undefined && { cost: thousandths(cost) }),
    ...(then && { then: roundedLines(then) }),
  }));

/** `saved` with `setup` among the lesson `lesson`'s, in place of one saved at its set-up. */
export const withSaved = (saved: SavedSetups, lesson: string, setup: SavedSetup): SavedSetups =>
  withLesson(saved, lesson, (setups) => [...without(setups, savedKey(setup)), setup]);

/** `saved` without the set-up at `key`, in whichever lessons have it: the inverse of `withSaved`. */
export const withoutSaved = (saved: SavedSetups, key: PositionKey): SavedSetups =>
  Object.keys(saved).reduce(
    (left, lesson) => withLesson(left, lesson, (setups) => without(setups, key)),
    saved,
  );

/**
 * `saved` with `measured` in place of the lesson `lesson`'s set-up of the
 * same key and source while that one still needs it (`needsMeasure`): a
 * measure never brings back a set-up forgotten meanwhile, nor replaces
 * another source's.
 */
export function withMeasured(
  saved: SavedSetups,
  lesson: string,
  measured: SavedSetup,
): SavedSetups {
  const key = savedKey(measured);
  const replaces = (setup: SavedSetup) =>
    savedKey(setup) === key &&
    needsMeasure(setup) &&
    sourceId(setup.source) === sourceId(measured.source);
  if (!saved[lesson]?.some(replaces)) return saved;
  return withLesson(saved, lesson, (setups) =>
    setups.map((setup) => (replaces(setup) ? measured : setup)),
  );
}

/** `saved` with the lesson `lesson`'s set-ups changed by `change`; a lesson left with none is dropped. */
function withLesson(
  saved: SavedSetups,
  lesson: string,
  change: (setups: readonly SavedSetup[]) => readonly SavedSetup[],
): SavedSetups {
  const { [lesson]: setups = [], ...rest } = saved;
  const changed = change(setups);
  return changed.length ? { ...rest, [lesson]: changed } : rest;
}

const without = (setups: readonly SavedSetup[], key: PositionKey) =>
  setups.filter((setup) => savedKey(setup) !== key);

/**
 * What `savedSetupsText` writes; version 1 held single mistakes
 * (`readVersion1`). Raise it only where an older version can't read the text:
 * a tab still on that one takes it for no saves, and its next save replaces
 * them all.
 */
const VERSION = 2;

/** `saved` as the text the device keeps. */
export const savedSetupsText = (saved: SavedSetups) =>
  JSON.stringify({ version: VERSION, lessons: saved });

/**
 * The saved set-ups kept as `text` (`savedSetupsText`). A version-1 save, a
 * single mistake, reads as its set-up, not yet measured, so it is measured
 * again when opened; those at one set-up join (`onePerSetup`). Another
 * version reads as none; a set-up missing a field, or whose moves don't
 * play, is dropped, so a damaged save loses only what it damaged.
 */
export function parseSavedSetups(text: string): SavedSetups {
  const saved = parseStoredObject(text);
  const read: ((setups: unknown[]) => SavedSetup[]) | undefined =
    saved.version === VERSION
      ? (setups) => setups.flatMap(readSetup)
      : saved.version === 1
        ? (setups) => onePerSetup(setups.flatMap(readVersion1))
        : undefined;
  if (!read || !isObject(saved.lessons)) return {};
  return Object.fromEntries(
    Object.entries(saved.lessons).flatMap(([lesson, setups]) => {
      const kept = Array.isArray(setups) ? read(setups) : [];
      return kept.length ? [[lesson, kept]] : [];
    }),
  );
}

const START = Chess.default();

/**
 * Version-1 `setups` with one per set-up, as `withSaved` keeps them: version
 * 1 kept one save per mistake, so those at one set-up join under the first's
 * source, to be measured again. A mistake from the same source adds its
 * share to Trapped, as an estimate's does; one from another source joins
 * without its share, since sources never mix.
 */
function onePerSetup(setups: readonly SavedSetup[]): SavedSetup[] {
  const kept = new Map<PositionKey, SavedSetup>();
  for (const setup of setups) {
    const key = savedKey(setup);
    const first = kept.get(key);
    if (!first) {
      kept.set(key, setup);
      continue;
    }
    const sameSource = sourceId(first.source) === sourceId(setup.source);
    const more = setup.lines.filter(({ uci }) => !first.lines.some((line) => line.uci === uci));
    if (!more.length) continue;
    const joined: GuideLine[] = sameSource ? more : more.map(({ share: _, ...line }) => line);
    const trapped = joined.reduce((total, { share = 0 }) => total + share, first.trapped);
    kept.set(key, { ...first, trapped, lines: [...first.lines, ...joined] });
  }
  return [...kept.values()];
}

/** `value` as a saved set-up, in a list for `flatMap`: empty where it isn't one. */
function readSetup(value: unknown): SavedSetup[] {
  if (!isObject(value)) return [];
  const { line, source, reach, reachOnce, trapped, trappedOnce, gain, lines, measured, revision } =
    value;
  if (
    !isMoves(line) ||
    !line.length ||
    !isSource(source) ||
    !isNumber(reach) ||
    !isMark(reachOnce) ||
    !isNumber(trapped) ||
    !isMark(trappedOnce) ||
    !isNumber(gain) ||
    typeof measured !== 'boolean' ||
    !isOptionalNumber(revision)
  )
    return [];
  const pos = START.clone();
  if (!line.every((uci) => playMove(pos, uci))) return [];
  const read = readLines(lines, pos, 0);
  // Only a measure that cleared it leaves none (`withMeasure`), and it gains nothing.
  if (!read || !(holdsMistake(read) || (isCleared({ measured, trapped }) && !gain))) return [];
  // Only one person's games are counted, so only they can have played a move once.
  if (source.from !== 'person' && (reachOnce || trappedOnce || countGames(read))) return [];
  return [
    {
      line,
      source,
      reach,
      reachOnce,
      trapped,
      trappedOnce,
      gain,
      lines: read,
      measured,
      revision,
    },
  ];
}

/** Whether any of `lines` counts one person's games (`CountedShare.ofGames`). */
const countGames = (lines: GuideLines): boolean =>
  lines.some(({ ofGames, then }) => ofGames !== undefined || (then && countGames(then)));

/** How deep saved lines may go: each of the learner's moves past the entering one, with the reply before it, and room for the last. */
const MAX_DEPTH = LIMITS.setupMoves + 2;

/** `value` as lines whose every move plays from `pos`, `depth` levels down; none where any doesn't. */
function readLines(value: unknown, pos: Chess, depth: number): GuideLines | undefined {
  if (!Array.isArray(value) || depth > MAX_DEPTH) return undefined;
  const lines: GuideLine[] = [];
  for (const line of value) {
    const read = isObject(line) ? readLine(line, pos.clone(), depth) : undefined;
    if (!read) return undefined;
    lines.push(read);
  }
  return lines;
}

function readLine(
  { uci, share, ofGames, estimated, cost, best, answer, end, then }: Record<string, unknown>,
  pos: Chess,
  depth: number,
): GuideLine | undefined {
  if (typeof uci !== 'string' || !playMove(pos, uci)) return undefined;
  if (!isOptionalNumber(share) || !isOptionalNumber(cost)) return undefined;
  if (!isMark(best) || !isMark(estimated)) return undefined;
  if (ofGames !== undefined && !isGames(ofGames)) return undefined;
  // A person's count is a share of their games, never Maia's estimate.
  if (ofGames !== undefined && (!isShare(share) || estimated)) return undefined;
  if (end !== undefined && end !== 'mate' && end !== 'won') return undefined;
  const reply: GuideLine = { uci, share, ofGames, estimated, cost, best, end };
  if (answer === undefined) return then === undefined ? reply : undefined;
  if (typeof answer !== 'string' || !playMove(pos, answer)) return undefined;
  const after = then === undefined ? undefined : readLines(then, pos, depth + 1);
  if (then !== undefined && !after) return undefined;
  return { ...reply, answer, then: after };
}

/**
 * `value`, a version-1 save (a mistake the finder found, its punishment and
 * the numbers its source measured), as the set-up its line enters: its one
 * mistake and the reply that punishes it, not yet measured.
 */
function readVersion1(value: unknown): SavedSetup[] {
  if (!isObject(value)) return [];
  const { line, mistake, replies, payoff, cost, source, reach, share, gain, score } = value;
  if (
    !isMoves(line) ||
    !line.length ||
    typeof mistake !== 'string' ||
    !isMoves(replies) ||
    !replies.length ||
    !isMoves(payoff) ||
    !isNumber(cost) ||
    !isNumber(reach) ||
    !isNumber(share) ||
    !(reach > 0 && share > 0) ||
    !isSource(source)
  )
    return [];
  const known = isNumber(gain) ? gain : olderGain(reach, share, score);
  if (known === undefined || !findPlays(START, { line, mistake, replies, payoff })) return [];
  return [
    {
      line,
      source,
      reach,
      trapped: share,
      gain: known,
      lines: [{ uci: mistake, share, cost, answer: replies[0] }],
      measured: false,
    },
  ];
}

/**
 * The gain of a version-1 save made before finds kept their gain, from the
 * score it kept then, about reach × share × gain (more where another move
 * order reaches the cue too), so gain is about score ÷ (reach × share): an
 * estimate. None
 * where it kept no score. Reach and share are above 0.
 */
const olderGain = (reach: number, share: number, score: unknown) =>
  // Another move order into the cue can push the estimate past all the winning chances: kept to them.
  isNumber(score) ? Math.min(score / (reach * share), 1) : undefined;

const isNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);

const isOptionalNumber = (value: unknown): value is number | undefined =>
  value === undefined || isNumber(value);

/** Whether `value` is a mark: `true`, or left out. */
const isMark = (value: unknown): value is true | undefined => value === undefined || value === true;

const isShare = (value: number | undefined) => value !== undefined && value >= 0 && value <= 1;

/** How many games a share is of: at least one. */
const isGames = (value: unknown): value is number => Number.isInteger(value) && Number(value) > 0;

const isMoves = (value: unknown): value is Uci[] =>
  Array.isArray(value) && value.every((uci) => typeof uci === 'string');

function isSource(value: unknown): value is ReplySource {
  if (!isObject(value)) return false;
  if (value.from === 'lichess') return (RATING_BANDS as readonly unknown[]).includes(value.band);
  if (!isMaiaRating(value.rating)) return false;
  return value.from === 'maia' || (value.from === 'person' && isPersonChoice(value));
}

/**
 * `lesson` with the mistakes `saved` measured at their set-ups written into
 * its tree as marks (`writeFinds`), each ending at the learner's answer as a
 * lesson's own set-ups' do (`writeSetups`), so it plays them back as it
 * plays its own marks. A mistake the lesson already marks is left to the
 * lesson's own mark, with its counted numbers; one not yet answered (an
 * estimate's) waits for its measure. The marks carry the cost alone, so a
 * source's numbers never rank beside the lesson's counted ones. With none,
 * it is `lesson` itself. A saved set-up's moves play (`parseSavedSetups`),
 * and the finder runs for the lesson's side, so its mistakes are the other
 * side's.
 */
export const withSavedSetups = <L extends GuidePages & Pick<Lesson, 'start'>>(
  lesson: L,
  saved: readonly SavedSetup[],
): L =>
  writeFinds(
    lesson,
    saved.flatMap((setup) => {
      const { line } = setup;
      const key = savedKey(setup);
      return answeredMistakes(setup).flatMap(({ uci, cost, answer }) =>
        guideMove(lesson, key, uci)?.mistake
          ? []
          : [{ line, mistake: uci, replies: [answer], payoff: [], cost }],
      );
    }),
  );

/** The mistakes of `setup`'s position that were measured with an answer: those marked in a lesson. */
const answeredMistakes = ({ lines }: SavedSetup) =>
  lines.flatMap(({ uci, cost, answer }) =>
    cost === undefined || answer === undefined ? [] : [{ uci, cost, answer }],
  );

/** One source's saved set-ups best first (`rankBy`), by the score their three numbers multiply to (`findScore`), which nothing stores. */
function bestFirst(setups: readonly SavedSetup[]): SavedSetup[] {
  const scored = setups.map((setup) => ({
    setup,
    line: setup.line,
    reach: setup.reach,
    score: findScore(setup.reach, setup.trapped, setup.gain),
  }));
  return scored.sort(rankScored).map(({ setup }) => setup);
}
const rankScored = rankBy<{
  readonly line: readonly Uci[];
  readonly reach: number;
  readonly score: number;
}>(({ line }) => line);

/** One source's saved set-ups, best first. */
interface SavedGroup {
  readonly source: ReplySource;
  readonly setups: readonly SavedSetup[];
}

/** A lesson by its id and the name its rows show. */
export type LessonName = Pick<Lesson, 'id' | 'title'>;

/** Set-ups of the learner's own in one lesson: those they saved under it, or found on it. */
export interface SetupsIn {
  readonly lesson: LessonName;
  readonly setups: readonly SavedSetup[];
}

/** The set-ups `savedIn` says the learner saved in each of `lessons`, in their order. */
export const savedAmong = (
  lessons: readonly CountedLesson[],
  savedIn: (id: string) => readonly SavedSetup[],
): readonly SetupsIn[] =>
  lessons.map(({ shipped }) => ({ lesson: shipped, setups: savedIn(shipped.id) }));

/** A set-up of the learner's own: one they saved, or one the set-up estimate found, and the lesson it is of. */
export interface OwnSetup {
  readonly from: 'saved' | 'found';
  readonly lesson: LessonName;
  readonly setup: SavedSetup;
}

/**
 * The learner's own set-ups, each once, by its position (`savedKey`): the
 * `saved`, the first lesson's where several have one, then the `found` they haven't saved.
 */
export function ownSetups(
  saved: readonly SetupsIn[],
  found?: SetupsIn,
): ReadonlyMap<PositionKey, OwnSetup> {
  const own = new Map<PositionKey, OwnSetup>();
  const add = (from: OwnSetup['from'], { lesson, setups }: SetupsIn) => {
    for (const setup of setups) {
      const key = savedKey(setup);
      if (!own.has(key)) own.set(key, { from, lesson, setup });
    }
  };
  for (const each of saved) add('saved', each);
  if (found) add('found', found);
  return own;
}

/**
 * `setups` in one group per source, so no score ranks beside another
 * source's: the people's first, then lichess's bands, lowest first, then
 * Maia's estimates by rating; each group best first.
 */
export function bySource(setups: readonly SavedSetup[]): SavedGroup[] {
  const groups = new Map<string, { source: ReplySource; setups: SavedSetup[] }>();
  for (const setup of setups) {
    const id = sourceId(setup.source);
    const group = groups.get(id) ?? { source: setup.source, setups: [] };
    group.setups.push(setup);
    groups.set(id, group);
  }
  return [...groups.values()]
    .sort((a, b) => sourceOrder(a.source) - sourceOrder(b.source))
    .map(({ source, setups: group }) => ({ source, setups: bestFirst(group) }));
}

/** One source's id, the same for each of its saves. */
export function sourceId(source: ReplySource) {
  switch (source.from) {
    case 'lichess':
      return `lichess ${source.band}`;
    case 'maia':
      return `maia ${source.rating}`;
    case 'person':
      return `person ${choiceKey(source)} ${source.rating}`;
  }
}

/** Whose replies `source` counts or estimates, in a tooltip's words. */
export function sourceShares(source: ReplySource) {
  if (source.from === 'lichess') {
    return `Counted: how often lichess players rated ${bandRatings(source.band)} play each move, from lichess's opening explorer with your account.`;
  }
  if (source.from === 'person') {
    // Each account by its name, since two saves may differ in only one of theirs.
    const places = source.also?.length
      ? accountsOf(source).map(({ site, name }) => `${site} (${name})`)
      : [source.site];
    return `Counted: how often ${source.name} played each move, in their own ${gameNoun(source)}s on ${listed(places)}.`;
  }
  return `Estimates: how often players rated about ${source.rating} play each move is Maia ${source.rating}'s guess, not counted games.`;
}

/** A person's games, then lichess's, then Maia's estimates, each by rating. */
const sourceOrder = (source: ReplySource) =>
  SOURCES.indexOf(source.from) * 10_000 + (source.from === 'lichess' ? source.band : source.rating);
const SOURCES: readonly ReplySource['from'][] = ['person', 'lichess', 'maia'];

/** The positions the answered mistakes of a lesson's saved set-ups have moves for, and those they end at. */
interface SavedPlaces {
  readonly moves: ReadonlySet<PositionKey>;
  readonly ends: ReadonlySet<PositionKey>;
}

/** Where the marks `withSavedSetups` writes for `saved` go. */
const savedPlaces = (saved: readonly SavedSetup[]): SavedPlaces =>
  cached(placesFound, saved, '', () => {
    const moves = new Set<PositionKey>();
    const ends = new Set<PositionKey>();
    for (const setup of saved)
      for (const { uci, answer } of answeredMistakes(setup)) {
        const keys = lineKeys([...setup.line, uci, answer]);
        ends.add(keys.pop()!);
        for (const key of keys) moves.add(key);
      }
    return { moves, ends };
  });
const placesFound = new WeakMap<readonly SavedSetup[], Map<string, SavedPlaces>>();

/**
 * The path of `guides`, with each lesson, loaded or not, at the positions its set-ups `savedIn` it
 * reach past its shipped guide too, among that position's guides in the index's order. Example: a set-up saved in the Boden-Kieseritzky after 1.e4 e5 2.Nf3 Nf6 3.Bc4 Nc6 4.Ng5 puts it
 * beside the Italian there, whatever order the moves came in. The opening named stays.
 */
export function throughSaved(
  { path, index, lessons }: Pick<GameGuides, 'path' | 'index' | 'lessons'>,
  savedIn: (id: string) => readonly SavedSetup[],
): GuidePath {
  const ids = index
    ? Object.keys(index).filter((id) => index[id].side === path.side)
    : Object.keys(lessons);
  const places = ids.flatMap((id) => {
    const saved = savedIn(id);
    return saved.length ? [{ id, ...savedPlaces(saved) }] : [];
  });
  if (!places.length) return path;
  const steps = path.steps.map((step) => {
    if (step.picking) return step;
    const joining = (part: 'moves' | 'ends', listed: readonly string[]) =>
      places.flatMap((at) => (at[part].has(step.key) && !listed.includes(at.id) ? [at.id] : []));
    const guides = joining('moves', step.guides);
    const ends = joining('ends', step.ends ?? []);
    if (!guides.length && !ends.length) return step;
    const all = [...step.guides, ...guides];
    return {
      ...step,
      guides: guides.length && index ? inGuideOrder(index, new Set(all)) : all,
      ends: [...(step.ends ?? []), ...ends],
    };
  });
  return steps.some((step, n) => step !== path.steps[n]) ? { ...path, steps } : path;
}

/** Each guide with the learner's saved set-ups marked in it (`playedGuides`). */
const marked = new WeakMap<GuideSource, { input: readonly SavedSetup[]; value: GuideSource }>();

/** `guide` with the mistakes of the set-ups `saved` in it, the same object while they stay. */
const withOwn = (guide: GuideSource, saved: readonly SavedSetup[]): GuideSource =>
  latest(marked, guide, saved, () =>
    isLesson(guide)
      ? withSavedSetups(guide, saved)
      : // Every lesson starts where a game does; the file's part leaves that out.
        withSavedSetups({ ...guide, start: INITIAL_FEN }, saved),
  );

/**
 * `guides` as the board plays them: each lesson loaded, and the shared file's part of each other,
 * with the mistakes the learner's saved set-ups measured (`withSavedSetups`), and the game through
 * it where they are (`throughSaved`). So a set-up ends its line, or carries another on, whether or
 * not its lesson has loaded. The lesson screen and the review list its moves alike. A guide is the
 * same object while what the learner saved in it stays, since what is worked out of a lesson is kept
 * by lesson.
 */
export const playedGuides = (
  guides: GameGuides,
  savedIn: (id: string) => readonly SavedSetup[],
): GameGuides => {
  const lessons: Record<string, Lesson | undefined> = { ...guides.lessons };
  const shared: Record<string, SharedGuide> = { ...guides.shared };
  for (const id of new Set([...Object.keys(lessons), ...Object.keys(shared)])) {
    const saved = savedIn(id);
    if (!saved.length) continue;
    const guide = lessons[id] ?? shared[id];
    const own = withOwn(guide, saved);
    if (isLesson(own)) lessons[id] = own;
    else shared[id] = own;
  }
  return {
    ...guides,
    lessons,
    shared: guides.shared && shared,
    path: throughSaved(guides, savedIn),
  };
};
