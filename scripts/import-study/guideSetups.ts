/**
 * The importer's set-up step (piece M of docs/plans/opportunities.md): on
 * every lesson with counts, it measures the set-ups entered by the learner's
 * book moves and past the places where games leave the guide
 * (`setupSources`, ./setupSources.ts) in every rating band (`measureSetup`),
 * and keeps those whose payoff from the position before the entering move
 * clears the live list's floor (`LIMITS.minPayoff`) in some band, and every
 * one where the lesson already marks a mistake (`keptSetup`), for
 * `writeSetups` (src/lesson/finds.ts). How much a set-up is worth to the
 * lesson is judged after, against the others (`negligibleSetups`).
 *
 * The sources are measured most reached first, until the step has asked for
 * `budget` answers (`settleCounted`): lichess's replies and Stockfish's full
 * searches, counted whether or not the answer stores (the finder's,
 * `bandHosts` in ./finderHost.ts) hold them, so the count is the same on
 * every run. Sketches and Maia's estimates don't count: they take a moment
 * each, where a reply waits its turn at lichess and a full search takes
 * seconds. A source started is measured in every band, and the ones left are
 * reported as skipped. So the budget caps each lesson the same way on every
 * run: a rerun measures the same sources and writes the same lesson, fetching
 * only the answers the files lack. Scouts (see `measureSources`) may already
 * have fetched some for the source after the last one measured; the files
 * keep them for a run with a larger budget.
 */
import { bestScore, type FinalAnalysis, isFinal } from '@/evaluation/evaluation';
import type { SetupFragment } from '@/lesson/finds';
import type { Lesson, PositionKey, SetupEnds, SetupNode, Uci } from '@/lesson/lesson';
import { lessonOpportunities, setupBoards } from '@/lesson/opportunities';
import { RATING_BANDS } from '@/lichess/explorer';
import { LIMITS } from '@/opportunity/limits';
import { punishingReply } from '@/opportunity/lines';
import { measureSetup, type Setup, setupWorth } from '@/opportunity/setups';
import { type Answers, legalChild, type Node, type Request, walkTo } from '@/opportunity/walk';

import { linesTo } from './lessonWalk';
import {
  allBands,
  type BandRequest,
  type FinderHost,
  type HostGroup,
  inEach,
  settle,
} from './finderHost';
import { choiceOrder, mergeLines, withAnswers, withBestDefence, withGames } from './setupLines';

/**
 * How many answers one lesson's set-up step asks for before it starts no more
 * sources (`budgeted`); it finishes the one it is on. One set-up took about 12
 * explorer requests and 50 full searches in one band (7.Ba6 in the London); a
 * book move that enters none takes a few. Not counted: the replies read to
 * order the sources (`setupSources`), even where a set-up needs them too, and
 * the searches of `boardScores`.
 */
export const SETUP_BUDGET = 30_000;

/** How many of `requests` the budget counts: lichess's replies and full searches. */
const budgeted = (requests: readonly Request[]) =>
  requests.filter(({ kind }) => kind === 'replies' || kind === 'full').length;

export interface GuideSetups {
  /** The set-ups kept, in the order first kept. */
  readonly setups: readonly SetupFragment[];
  /**
   * White's best-play score before the last move of each line measured and
   * at the position it enters, where the step searched them in full.
   */
  readonly bestPlay: Readonly<Record<PositionKey, number>>;
  /** The sources the budget left unmeasured. */
  readonly skipped: readonly SetupSource[];
  /** How many answers the step asked for, as the budget counts them. */
  readonly asked: number;
  /**
   * How many times a band's walk chose another move than its set-up's lines
   * keep, whose replies below that move the lines leave out (./setupLines.ts).
   */
  readonly differing: number;
}

/**
 * How many sources scouts run ahead of the one being measured: its own and
 * the next, in every band at once.
 */
const SCOUTED = 2;

/**
 * Where the step looks for set-ups from (`setupSources`): a book move of the
 * learner's, or an exit, where games leave the guide.
 */
export interface SetupSource {
  readonly from: 'book' | 'exit';
  /** The moves from the start through it. */
  readonly line: readonly Uci[];
  /** The share of games that get to where the book move is played, or to the exit. */
  readonly reach: number;
  /**
   * The lines whose last move enters a set-up, found on the `hosts` given
   * (`asking` hears how many answers each round asks for; `together` asks
   * every band at once, as scouts do): a book move's own line, or the set-ups
   * the live list's estimate names past an exit.
   */
  readonly entering: (
    hosts: readonly FinderHost[],
    asking: (missing: number) => void,
    together: boolean,
  ) => Promise<readonly (readonly Uci[])[]>;
}

/**
 * The set-ups `sources` enter in `lesson`, in their order, measured on
 * `hosts`, one per rating band of the lesson (`bandHosts`), and kept as
 * `measureEntering` keeps them, each set-up position once: by the first line
 * into one that keeps it, but a book move's over one past an exit, so the
 * guide gains no moves for a set-up a measured book move enters (`settled`).
 * A line into a position that isn't kept leaves it to the next, since the move
 * before decides the payoff and the cost (`measureSetup`). Sources stop once
 * the step has asked for `budget` answers (`budgeted`), and the rest are reported as
 * skipped. With `scouts` (`HostGroup.scouts`), each source is measured first by
 * a scout, up to `SCOUTED - 1` sources ahead, in every band at once on a fresh
 * set of hosts, so lichess and the engines are kept busy; the measure on
 * `hosts` then reads what the scouts fetched: it asks for the same answers, in
 * the same order, so it keeps the same set-ups and spends the same budget as
 * without them.
 */
export async function measureSources(
  lesson: Lesson,
  sources: readonly SetupSource[],
  hosts: readonly FinderHost[],
  {
    budget = SETUP_BUDGET,
    scouts,
  }: { readonly budget?: number; readonly scouts?: HostGroup['scouts'] } = {},
): Promise<GuideSetups> {
  const kept = new Map<PositionKey, KeptSetup>();
  const bestPlay: Record<PositionKey, number> = {};
  let measured = 0;
  let asked = 0;
  const asking = (missing: number) => {
    asked += missing;
  };
  const order = choiceOrder(lesson.popularity?.ratingBands ?? RATING_BANDS);
  const scouting = scouts && scoutEach(lesson, sources, scouts, order, kept);
  try {
    for (; measured < sources.length && asked < budget; measured++) {
      const source = sources[measured];
      scouting?.ahead(measured);
      for (const line of await source.entering(hosts, asking, false)) {
        const key = walkTo(lesson.start, line)!.key;
        if (settled(kept, source, key)) continue;
        const at = await measureEntering(lesson, line, hosts, order, asking);
        Object.assign(bestPlay, at.bestPlay);
        if (at.kept) kept.set(key, { ...at.kept, from: source.from });
      }
    }
  } finally {
    scouting?.stop();
  }
  const found = [...kept.values()];
  return {
    setups: found.map(({ setup }) => setup),
    bestPlay,
    skipped: sources.slice(measured),
    asked,
    differing: found.reduce((sum, { differing }) => sum + differing, 0),
  };
}

/**
 * The share of a lesson's opportunity value that its least worth set-ups may
 * add together and still be left out (`negligibleSetups`).
 */
export const NEGLIGIBLE_SHARE = 0.01;

/**
 * `setups` split by worth, judged on `judged` (`lesson` with every one of them
 * written, counted, scored from its boards and estimated where counts are thin,
 * as the app ranks them): a set-up is left out where `negligibleSetups` finds
 * it and `lesson` marks no mistake there, since study traps and finds stay.
 * The judging runs once: a kept set-up whose lines ended at a dropped one
 * gets those lines back when written, so it only gains.
 */
export function splitNegligible(
  lesson: Lesson,
  judged: Lesson,
  setups: readonly SetupFragment[],
): { kept: SetupFragment[]; dropped: SetupFragment[] } {
  const negligible = negligibleSetups(judged);
  const kept: SetupFragment[] = [];
  const dropped: SetupFragment[] = [];
  for (const setup of setups) {
    const { key } = walkTo(lesson.start, setup.line)!;
    (negligible.has(key) && !marksMistake(lesson, key) ? dropped : kept).push(setup);
  }
  return { kept, dropped };
}

/**
 * The set-ups of `lesson` too little worth to keep: in every rating band
 * whose list from the lesson's start (`lessonOpportunities`) scores them,
 * they are in its tail (`bandTail`). A set-up no band scores is kept, since
 * nothing judges it. Example: in Berlin's shipped lesson, 58 of its 85
 * set-ups are this small.
 */
export function negligibleSetups(lesson: Lesson): Set<PositionKey> {
  const keptSomewhere = new Set<PositionKey>();
  const inTail = new Set<PositionKey>();
  for (const band of lesson.popularity?.ratingBands.keys() ?? []) {
    const { tail, rest } = bandTail(lesson, band);
    for (const key of tail) inTail.add(key);
    for (const key of rest) keptSomewhere.add(key);
  }
  return new Set([...inTail].filter((key) => !keptSomewhere.has(key)));
}

/**
 * The scored set-ups of `band`'s list from the lesson's start, split into its
 * tail (the lowest-scored rows that together add under `NEGLIGIBLE_SHARE` of
 * all its rows' scores) and the rest. The marked mistakes' rows count toward
 * that total but are never in either.
 */
function bandTail(lesson: Lesson, band: number) {
  const { setups, mistakes } = lessonOpportunities(lesson, band, []);
  const scored = (rows: readonly { key: PositionKey; score?: number }[], isSetup: boolean) =>
    rows.flatMap(({ key, score }) =>
      score !== undefined && Number.isFinite(score) ? [{ key, score, isSetup }] : [],
    );
  return lowestRows([...scored(setups, true), ...scored(mistakes, false)]);
}

/**
 * The keys of `rows`' set-ups among the lowest-scored rows that together add
 * under `NEGLIGIBLE_SHARE` of all their scores (`tail`), and of the rest. A
 * sum within rounding of that share counts as reaching it, so it stays.
 */
export function lowestRows(
  rows: readonly { readonly key: PositionKey; readonly score: number; readonly isSetup: boolean }[],
) {
  const total = rows.reduce((sum, { score }) => sum + score, 0);
  const floor = NEGLIGIBLE_SHARE * total * (1 - ROUNDING);
  const tail: PositionKey[] = [];
  const rest: PositionKey[] = [];
  let fromHere = 0;
  // Best first as the list ranks them, ties in its order, then from the lowest up.
  const lowestFirst = rows.toSorted((a, b) => b.score - a.score).reverse();
  for (const { key, score, isSetup } of lowestFirst) {
    fromHere += score;
    if (isSetup) (fromHere < floor ? tail : rest).push(key);
  }
  return { tail, rest };
}

/** How far apart two sums of the same scores, added in different orders, can be. */
const ROUNDING = 1e-9;

/** A set-up kept, with how many band choices its lines leave out and the kind of source its line comes from. */
interface KeptSetup {
  readonly setup: SetupFragment;
  readonly differing: number;
  readonly from: SetupSource['from'];
}

/**
 * Whether `source` can't change what is kept at `key`: a book move's line there
 * stays, and an exit's gives way only to a book move's.
 */
function settled(
  kept: ReadonlyMap<PositionKey, KeptSetup>,
  source: SetupSource,
  key: PositionKey,
): boolean {
  const by = kept.get(key)?.from;
  return by === 'book' || by === source.from;
}

/** White's best-play score in a full search (`LessonPosition.bestPlay`). */
const whiteScore = (analysis: FinalAnalysis) => bestScore(analysis, 'white');

/**
 * White's best-play score at each position of `lesson` its list shows a
 * set-up from (`setupBoards`) that holds none, from a full search on `host`:
 * a board's payoff counts from its own score, and `measureSources` scores
 * only the positions around the entering moves it measures. `lesson` is the one
 * `writeSetups` wrote, since its set-ups decide the boards. Its searches
 * fall outside `SETUP_BUDGET`: the guide bounds them, and the checker needs
 * each. A board no line from the start reaches is left out. Example:
 * Stafford's start, where 5.d3 Bc5 lies ahead.
 */
export async function boardScores(
  lesson: Lesson,
  host: FinderHost,
): Promise<Record<PositionKey, number>> {
  const unscored = [...setupBoards(lesson)].filter(
    (key) => lesson.positions[key].bestPlay === undefined,
  );
  if (!unscored.length) return {};
  const lines = linesTo(lesson);
  const nodes = unscored.flatMap((key) => {
    const to = lines.get(key);
    return to ? (walkTo(lesson.start, to.line) ?? []) : [];
  });
  return settle(host, (ask) => {
    const scores: Record<PositionKey, number> = {};
    for (const node of nodes) {
      const analysis = host.answers.analysis(node);
      if (isFinal(analysis)) scores[node.key] = whiteScore(analysis);
      else ask({ kind: 'full', spot: node });
    }
    return scores;
  });
}

/**
 * The set-up `line`'s last move enters in each band of `hosts` (`inBands`), and its
 * lines where it is kept (`keptSetup`, `setupLines`); `asking` hears how
 * many answers each round asks for (`budgeted`). `together` measures the
 * bands side by side, as scouts do.
 */
async function measureLine(
  lesson: Lesson,
  line: readonly Uci[],
  hosts: readonly FinderHost[],
  order: readonly number[],
  {
    asking = () => {},
    together = false,
  }: { readonly asking?: (missing: number) => void; readonly together?: boolean },
) {
  const measured = await inBands(lesson, line, hosts, asking, together);
  const entered = walkTo(lesson.start, line)!;
  if (!keptSetup(lesson, entered, measured)) return { entered, measured };
  const [{ answers }] = hosts;
  return {
    entered,
    measured,
    kept: await setupLines(entered, measured, answers, hosts, order, asking),
  };
}

/**
 * The set-up `line`'s last move enters, measured in every band of `hosts`
 * (`measureLine`), as the step keeps it: White's best-play scores before
 * and after that move where searched in full, and its fragment where kept
 * (`keptSetup`), with how many band choices its lines left out.
 */
async function measureEntering(
  lesson: Lesson,
  line: readonly Uci[],
  hosts: readonly FinderHost[],
  order: readonly number[],
  asking: (missing: number) => void,
): Promise<{
  readonly bestPlay: Record<PositionKey, number>;
  readonly kept?: Omit<KeptSetup, 'from'>;
}> {
  const { entered, measured, kept } = await measureLine(lesson, line, hosts, order, { asking });
  // The bands' hosts share their searches.
  const [{ answers }] = hosts;
  const bestPlay: Record<PositionKey, number> = {};
  for (const node of [walkTo(lesson.start, line.slice(0, -1))!, entered]) {
    const analysis = answers.analysis(node);
    if (isFinal(analysis)) bestPlay[node.key] = whiteScore(analysis);
  }
  return {
    bestPlay,
    ...(kept && {
      kept: { setup: fragment(answers, entered, measured, kept.lines), differing: kept.differing },
    }),
  };
}

/**
 * Scouts for `sources`, each source's set-ups but those `settled` in
 * `kept`, on its own set of `scouts`, every band at once: `ahead(index)`
 * starts those for the source at `index` and the next `SCOUTED - 1` not
 * started yet, and `stop` ends them all. A scout's own result is dropped, and
 * so is any error, which the measure meets again.
 */
function scoutEach(
  lesson: Lesson,
  sources: readonly SetupSource[],
  scouts: HostGroup['scouts'],
  order: readonly number[],
  kept: ReadonlyMap<PositionKey, KeptSetup>,
) {
  let started = 0;
  const scouting = new AbortController();
  const scout = async (source: SetupSource) => {
    const hosts = scouts(scouting.signal);
    for (const line of await source.entering(hosts, () => {}, true))
      if (!settled(kept, source, walkTo(lesson.start, line)!.key))
        await measureLine(lesson, line, hosts, order, { together: true });
  };
  return {
    ahead(index: number) {
      for (; started < Math.min(index + SCOUTED, sources.length); started++)
        scout(sources[started]).catch(() => {});
    },
    stop: () => scouting.abort(),
  };
}

/**
 * The lines of the set-up `entered`, from its measure in each band: the
 * bands' walks merged by `order` (`mergeLines`), White's best-play score after
 * its best defence, our answer to each mistake (`withAnswers`), and each
 * band's games (`counted`).
 */
export async function setupLines(
  entered: Node,
  measured: readonly (Setup | undefined)[],
  answers: Answers,
  hosts: readonly FinderHost[],
  order: readonly number[],
  asking: (missing: number) => void,
): Promise<{ readonly lines?: SetupNode; readonly differing: number }> {
  const { lines, differing } = mergeLines(
    measured.map((setup) => setup?.lines),
    order,
  );
  if (!lines) return { differing };
  const answered = withAnswers(withBestDefence(lines, answers.analysis(entered)), entered, (cue) =>
    reply(answers, cue),
  );
  return { lines: await counted(answered, entered, hosts, asking), differing };
}

/**
 * `lines` from the set-up `entered` with each band's games (`withGames`),
 * asking each band's host (`hosts`, in the bands' order) for the replies it
 * lacks, a level of the tree a round; `asking` hears how many replies each
 * round asks for.
 */
const counted = (
  lines: SetupNode,
  entered: Node,
  hosts: readonly FinderHost[],
  asking: (missing: number) => void,
): Promise<SetupNode> =>
  settle(
    allBands(hosts),
    (ask: (request: BandRequest) => void) => {
      const askFor =
        <R>(kind: 'replies' | 'estimate', answerOf: (answers: Answers, node: Node) => R) =>
        (node: Node, band: number) => {
          const answer = answerOf(hosts[band].answers, node);
          if (!answer) ask({ kind, spot: node, band });
          return answer;
        };
      return withGames(lines, entered, hosts.length, {
        replies: askFor('replies', (answers, node) => answers.replies(node)),
        estimate: askFor('estimate', (answers, node) => answers.estimate(node)),
      });
    },
    (_, missing) => asking(budgeted(missing)),
  );

/**
 * The set-up `line`'s last move enters in `lesson`, measured on each of
 * `hosts` (`measureSetup`), none where it is no set-up in that band;
 * `asking` hears how many replies and full searches each round asks for.
 */
async function inBands(
  lesson: Lesson,
  line: readonly Uci[],
  hosts: readonly FinderHost[],
  asking: (missing: number) => void,
  together: boolean,
): Promise<(Setup | undefined)[]> {
  const measured = await inEach(hosts, together, (host) =>
    settleCounted(
      host,
      () => measureSetup({ start: lesson.start, line, side: lesson.side, answers: host.answers }),
      asking,
    ),
  );
  return measured.map(({ setup }) => setup);
}

/**
 * `find`'s result once `host` has every answer its requests ask for, as
 * `settleFind` gives it; `asking` hears how many of each round's are
 * budgeted (`budgeted`).
 */
export const settleCounted = <R extends { readonly requests: readonly Request[] }>(
  host: FinderHost,
  find: () => R,
  asking: (missing: number) => void,
): Promise<R> =>
  settle(
    host,
    (ask) => {
      const result = find();
      result.requests.forEach(ask);
      return result.requests.length ? undefined : result;
    },
    (_, missing) => asking(budgeted(missing)),
  );

/**
 * Whether the set-up `entered` is kept, from its measure in each band: where
 * its payoff clears the live list's floor (`LIMITS.minPayoff`) in some band,
 * as the app lists it from a board at the position before, or where it is a set-up in
 * some band and `lesson` already marks a mistake there. The plan keeps
 * "every study trap"; the finds the opportunities step marked (./finds.ts)
 * are kept too (and never left out as negligible), so every mark the list
 * shows is ranked as a set-up. The
 * importer builds `lesson` from its sources on every run, so a set-up's own
 * marks from a run before never keep it.
 */
function keptSetup(lesson: Lesson, entered: Node, measured: readonly (Setup | undefined)[]) {
  const pays = measured.some((setup) => setup && setupWorth(setup, LIMITS.minPayoff));
  return pays || (marksMistake(lesson, entered.key) && measured.some(Boolean));
}

/** Whether `lesson` marks a mistake at `key`: a study trap, or a find the opportunities step marked. */
const marksMistake = (lesson: Lesson, key: PositionKey) =>
  !!lesson.positions[key]?.moves.some(({ mistake }) => mistake);

const NONE: SetupEnds = { won: 0, score: 0, cost: 0 };

/**
 * The set-up at `entered` as the lesson keeps it, from its measure in each
 * band (none where it is no set-up there): each band's ends, its `lines`,
 * and every band's mistakes once, each with the reply that punishes it.
 */
function fragment(
  answers: Answers,
  entered: Node,
  measured: readonly (Setup | undefined)[],
  lines: SetupNode | undefined,
): SetupFragment {
  const ends = measured.map((setup) => setup?.ends ?? NONE);
  const costs = new Map(
    measured.flatMap((setup) => setup?.mistakes ?? []).map(({ uci, cost }) => [uci, cost]),
  );
  return {
    line: entered.line,
    measure: {
      won: ends.map(({ won }) => won),
      score: ends.map(({ score }) => score),
      cost: ends.map(({ cost }) => cost),
      ...(lines && { lines }),
    },
    mistakes: [...costs].map(([uci, cost]) => ({
      uci,
      cost,
      reply: reply(answers, legalChild(entered, uci, 0)),
    })),
  };
}

/** The reply that punishes the mistake leading to `cue` (`punishingReply`), which the walk searched. */
function reply(answers: Answers, cue: Node): Uci {
  const uci = punishingReply(answers, cue);
  if (!uci) throw new Error(`No search names a reply at the cue ${cue.key}`);
  return uci;
}
