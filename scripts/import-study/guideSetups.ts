/**
 * The importer's set-up step (piece M of docs/plans/opportunities.md): on
 * every lesson with counts, it measures the set-up each of the learner's book
 * moves enters (`measureSetup`) in every rating band, and keeps
 * those whose payoff from the position before the move is `MISTAKE_LOSS` or
 * more in some band, and every one where the lesson already marks a mistake
 * (`keptSetup`), for `writeSetups` (src/lesson/finds.ts). Set-ups past the
 * places where games leave the guide are ./exitSetups.ts's.
 *
 * Book moves are measured nearest the start first, until the step has asked
 * for `budget` answers (`budgeted`): lichess's replies and Stockfish's full
 * searches, which the step asks for whether or not the answers files (the
 * finder's, `bandHosts` in ./finderHost.ts) hold them, so the count is the
 * same on every run. Sketches and Maia's estimates don't count: they take a
 * moment each, where a reply waits its turn at lichess and a full search
 * takes seconds. A book move started is measured in every band, and the ones
 * left are reported as skipped. So the budget caps each lesson the same way
 * on every run: a rerun measures the same book moves and writes the same
 * lesson, fetching only the answers the files lack. Scouts (see
 * `guideSetups`) may already have fetched some for the book move after the
 * last one measured; the files keep them for a run with a larger budget.
 */
import { MISTAKE_LOSS } from '@/analysis/quality';
import { type FinalAnalysis, isFinal, scoreFor } from '@/evaluation/evaluation';
import type { SetupFragment } from '@/lesson/finds';
import type { Lesson, PositionKey, SetupEnds, SetupNode, Uci } from '@/lesson/lesson';
import { setupBoards } from '@/lesson/opportunities';
import { RATING_BANDS } from '@/lichess/explorer';
import { measureSetup, punishingReply, type Setup } from '@/opportunity/setups';
import { type Answers, legalChild, type Node, type Request, walkTo } from '@/opportunity/walk';

import { linesTo } from './engineCheck';
import { allBands, type BandRequest, type FinderHost, type HostGroup, settle } from './finderHost';
import { choiceOrder, mergeLines, withAnswers, withBestDefence, withGames } from './setupLines';

/**
 * The most answers one lesson's set-up step asks for (`budgeted`). One set-up
 * took about 12 explorer requests and 50 full searches in one band (7.Ba6 in
 * the London); a book move that enters none takes a few.
 */
export const SETUP_BUDGET = 20_000;

/** How many of `requests` the budget counts: lichess's replies and full searches. */
export const budgeted = (requests: readonly Request[]) =>
  requests.filter(({ kind }) => kind === 'replies' || kind === 'full').length;

export interface GuideSetups {
  /** The set-ups kept, nearest the start first. */
  readonly setups: readonly SetupFragment[];
  /**
   * White's best-play score before each book move measured and at the
   * position it enters, where the step searched them in full.
   */
  readonly bestPlay: Readonly<Record<PositionKey, number>>;
  /** The book moves the budget left unmeasured, each as the line from the start through it. */
  readonly skipped: readonly (readonly Uci[])[];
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
 * The set-ups `lesson`'s book moves enter (see the file's comment), measured
 * on `hosts`, one per rating band of the lesson (`bandHosts`), with `scouts`
 * as `measureSources` uses them.
 */
export const guideSetups = (
  lesson: Lesson,
  hosts: readonly FinderHost[],
  {
    budget = SETUP_BUDGET,
    scouts,
  }: { readonly budget?: number; readonly scouts?: HostGroup['scouts'] } = {},
): Promise<GuideSetups> =>
  measureSources(
    lesson,
    bookMoves(lesson).map((line) => ({ line, entering: async () => [line] })),
    hosts,
    { budget, scouts },
  );

/**
 * Where the step measures set-ups from: its `line` from the start, reported
 * when the budget skips it, and the lines whose last move enters a set-up,
 * found on the `hosts` given (`asking` hears how many answers each round asks
 * for; `together` asks every band at once, as scouts do). A book move's is
 * its own line; an exit's, the set-ups the live list's estimate names past it
 * (./exitSetups.ts).
 */
export interface SetupSource {
  readonly line: readonly Uci[];
  readonly entering: (
    hosts: readonly FinderHost[],
    asking: (missing: number) => void,
    together: boolean,
  ) => Promise<readonly (readonly Uci[])[]>;
}

/**
 * The set-ups `sources` enter, in their order, measured on `hosts` and kept
 * as `measureEntering` keeps them, each set-up position once: none `known`
 * already, and the first line into one measures it. Sources stop once the
 * step has asked for `budget` answers (`budgeted`), and the rest are
 * reported as skipped. With `scouts` (`HostGroup.scouts`), each source is
 * measured first by a scout, up to `SCOUTED - 1` sources ahead, in every
 * band at once on a fresh set of hosts, so lichess and the engines are kept
 * busy; the measure on `hosts` then reads what the scouts fetched: it asks
 * for the same answers, in the same order, so it keeps the same set-ups and
 * spends the same budget as without them.
 */
export async function measureSources(
  lesson: Lesson,
  sources: readonly SetupSource[],
  hosts: readonly FinderHost[],
  {
    budget,
    scouts,
    known = new Set(),
  }: {
    readonly budget: number;
    readonly scouts?: HostGroup['scouts'];
    readonly known?: ReadonlySet<PositionKey>;
  },
): Promise<GuideSetups> {
  const setups: SetupFragment[] = [];
  const bestPlay: Record<PositionKey, number> = {};
  const skipped: Uci[][] = [];
  const measured = new Set(known);
  let asked = 0;
  let differing = 0;
  const asking = (missing: number) => {
    asked += missing;
  };
  const order = choiceOrder(lesson.popularity?.ratingBands ?? RATING_BANDS);
  const scouting = scouts && scoutEach(lesson, sources, scouts, order);
  try {
    for (const [index, source] of sources.entries()) {
      if (asked >= budget) {
        skipped.push([...source.line]);
        continue;
      }
      scouting?.ahead(index);
      for (const line of await source.entering(hosts, asking, false)) {
        const key = walkTo(lesson.start, line)!.key;
        if (measured.has(key)) continue;
        measured.add(key);
        const at = await measureEntering(lesson, line, hosts, order, asking);
        Object.assign(bestPlay, at.bestPlay);
        if (!at.kept) continue;
        differing += at.kept.differing;
        setups.push(at.kept.setup);
      }
    }
  } finally {
    scouting?.stop();
  }
  return { setups, bestPlay, skipped, asked, differing };
}

/** White's best-play score in a full search (`LessonPosition.bestPlay`). */
const whiteScore = (analysis: FinalAnalysis) => scoreFor(analysis.lines[0].evaluation, 'white');

/**
 * White's best-play score at each position of `lesson` its list shows a
 * set-up from (`setupBoards`) that holds none, from a full search on `host`:
 * a board's payoff counts from its own score, and `guideSetups` scores only
 * the positions around the book moves it measures. `lesson` is the one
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
 * Book move `line`'s set-up in each band of `hosts` (`inBands`), and its
 * lines where it is kept (`keptSetup`, `setupLines`); `asking` hears how
 * many answers each round asks for (`budgeted`). `together` measures the
 * bands side by side, as scouts do.
 */
async function measureBookMove(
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
 * (`measureBookMove`), as the step keeps it: White's best-play scores before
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
  readonly kept?: { readonly setup: SetupFragment; readonly differing: number };
}> {
  const { entered, measured, kept } = await measureBookMove(lesson, line, hosts, order, { asking });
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
 * Scouts for `sources`, each source's set-ups measured on its own set of
 * `scouts`, every band at once: `ahead(index)` starts those for the source at
 * `index` and the next `SCOUTED - 1` not started yet, and `stop` ends them
 * all. A scout's own result is dropped, and so is any error, which the
 * measure meets again.
 */
function scoutEach(
  lesson: Lesson,
  sources: readonly SetupSource[],
  scouts: HostGroup['scouts'],
  order: readonly number[],
) {
  let started = 0;
  const scouting = new AbortController();
  const scout = async (source: SetupSource) => {
    const hosts = scouts(scouting.signal);
    for (const line of await source.entering(hosts, () => {}, true))
      await measureBookMove(lesson, line, hosts, order, { together: true });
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
 * `measure` run on each of `hosts`, in their order: one after another, or with
 * `together` side by side.
 */
export async function inEach<T>(
  hosts: readonly FinderHost[],
  together: boolean,
  measure: (host: FinderHost) => Promise<T>,
): Promise<T[]> {
  if (together) return Promise.all(hosts.map(measure));
  const results: T[] = [];
  for (const host of hosts) results.push(await measure(host));
  return results;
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
 * it pays `MISTAKE_LOSS` or more in some band, or where it is a set-up in
 * some band and `lesson` already marks a mistake there. The plan keeps
 * "every study trap"; the finds the opportunities step marked (./finds.ts)
 * are kept too, so every mark the list shows is ranked as a set-up. The
 * importer builds `lesson` from its sources on every run, so a set-up's own
 * marks from a run before never keep it.
 */
function keptSetup(lesson: Lesson, entered: Node, measured: readonly (Setup | undefined)[]) {
  const pays = measured.some((setup) => setup && setup.payoff >= MISTAKE_LOSS);
  const marked = !!lesson.positions[entered.key]?.moves.some(({ mistake }) => mistake);
  return pays || (marked && measured.some(Boolean));
}

/** Each of `lesson`'s book moves, as the line from the start through it, nearest the start first. */
function bookMoves(lesson: Lesson): Uci[][] {
  return [...linesTo(lesson).entries()].flatMap(([key, { line, pos }]) =>
    pos.turn === lesson.side
      ? (lesson.positions[key]?.moves ?? [])
          .filter((move) => move.book)
          .map(({ uci }) => [...line, uci])
      : [],
  );
}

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
