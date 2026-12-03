/**
 * The importer's set-up step (piece M of docs/plans/opportunities.md): on a
 * lesson whose recipe sets `opportunities`, it measures the set-up each of the
 * learner's book moves enters (`measureSetup`) in every rating band, and keeps
 * those whose payoff from the position before the move is `MISTAKE_LOSS` or
 * more in some band, and every one where the lesson already marks a mistake
 * (`keptSetup`), for `writeSetups` (src/lesson/finds.ts). Set-ups off the
 * guide come later.
 *
 * Book moves are measured nearest the start first, until the step has asked
 * for `budget` answers: lichess's replies and Stockfish's full searches,
 * which the step asks for whether or not the answers files (the finder's,
 * `bandHosts` in ./finderHost.ts) hold them, so the count is the same on
 * every run. Sketches don't count, since the files answer those without
 * being asked. A book move started is measured in every band, and the ones
 * left are reported as skipped. So the budget caps each lesson the same way
 * on every run: a rerun measures the same book moves and writes the same
 * lesson, fetching only the answers the files lack.
 */
import { MISTAKE_LOSS } from '@/analysis/quality';
import { type Analysis, isFinal, scoreFor } from '@/evaluation/evaluation';
import type { SetupFragment } from '@/lesson/finds';
import type { Lesson, PositionKey, SetupEnds, SetupNode, Uci } from '@/lesson/lesson';
import { RATING_BANDS } from '@/lichess/explorer';
import { measureSetup, punishingReply, type Setup } from '@/opportunity/setups';
import { type Answers, legalChild, type Node, walkTo } from '@/opportunity/walk';

import { linesTo } from './engineCheck';
import { type FinderHost, settle } from './finderHost';
import { choiceOrder, mergeLines, withGames } from './setupLines';

/**
 * The most answers one lesson's set-up step asks for. One set-up took about
 * 12 explorer requests and 50 full searches in one band (7.Ba6 in the
 * London); a book move that enters none takes a few.
 */
export const SETUP_BUDGET = 20_000;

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
 * The set-ups `lesson`'s book moves enter (see the file's comment), measured
 * on `hosts`, one per rating band of the lesson (`bandHosts`).
 */
export async function guideSetups(
  lesson: Lesson,
  hosts: readonly FinderHost[],
  budget = SETUP_BUDGET,
): Promise<GuideSetups> {
  // The bands' hosts share their searches and the guide.
  const [{ answers }] = hosts;
  const setups: SetupFragment[] = [];
  const bestPlay: Record<PositionKey, number> = {};
  const skipped: Uci[][] = [];
  let asked = 0;
  let differing = 0;
  const asking = (missing: number) => {
    asked += missing;
  };
  const order = choiceOrder(lesson.popularity?.ratingBands ?? RATING_BANDS);
  for (const line of bookMoves(lesson)) {
    if (asked >= budget) {
      skipped.push(line);
      continue;
    }
    const measured = await inBands(lesson, line, hosts, asking);
    const entered = walkTo(lesson.start, line)!;
    for (const node of [walkTo(lesson.start, line.slice(0, -1))!, entered]) {
      const analysis = answers.analysis(node);
      if (isFinal(analysis)) bestPlay[node.key] = scoreFor(analysis.lines[0].evaluation, 'white');
    }
    if (!keptSetup(lesson, entered, measured)) continue;
    const kept = await setupLines(entered, measured, answers, hosts, order, asking);
    differing += kept.differing;
    setups.push(fragment(answers, entered, measured, kept.lines));
  }
  return { setups, bestPlay, skipped, asked, differing };
}

/**
 * The lines of the set-up `entered`, from its measure in each band: the
 * bands' walks merged by `order` (`mergeLines`), White's best-play score after
 * its best defence, and each band's games (`counted`).
 */
async function setupLines(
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
  return {
    lines: await counted(withBestDefence(lines, answers.analysis(entered)), entered, hosts, asking),
    differing,
  };
}

/**
 * `lines` with White's best-play score after the set-up's best defence, the
 * first move of `analysis` (the set-up's full search). Every band's walk
 * plays it, since the walk always plays the erring side's best move.
 */
function withBestDefence(lines: SetupNode, analysis: Analysis | undefined): SetupNode {
  if (!isFinal(analysis)) throw new Error('A kept set-up has its full search');
  const [{ uci, evaluation }] = analysis.lines;
  const bestPlay = scoreFor(evaluation, 'white');
  if (!lines.moves.some((move) => move.uci === uci))
    throw new Error(`No walk played the set-up's best defence ${uci}`);
  return {
    ...lines,
    moves: lines.moves.map((move) =>
      move.uci === uci ? { ...move, then: { moves: [], ...move.then, bestPlay } } : move,
    ),
  };
}

/**
 * `lines` from the set-up `entered` with each band's games (`withGames`),
 * asking each band's host (`hosts`, in the bands' order) for the replies it
 * lacks, a level of the tree a round; `asking` hears how many each round asks for.
 */
async function counted(
  lines: SetupNode,
  entered: Node,
  hosts: readonly FinderHost[],
  asking: (missing: number) => void,
): Promise<SetupNode> {
  for (let asked = new Set<string>(); ;) {
    const missing = new Map<string, { band: number; node: Node }>();
    const done = withGames(lines, entered, hosts.length, (node, band) => {
      const replies = hosts[band].answers.replies(node);
      if (!replies) missing.set(`${band} ${node.key}`, { band, node });
      return replies;
    });
    if (done) return done;
    const again = [...missing.keys()].find((id) => asked.has(id));
    if (again) throw new Error(`The host didn't answer the replies it was asked for: ${again}`);
    asked = new Set(missing.keys());
    asking(missing.size);
    for (const [band, host] of hosts.entries())
      await host.answer(
        [...missing.values()].flatMap(({ band: of, node: spot }) =>
          of === band ? [{ kind: 'replies' as const, spot }] : [],
        ),
      );
  }
}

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
): Promise<(Setup | undefined)[]> {
  const measured: (Setup | undefined)[] = [];
  for (const host of hosts) {
    const { setup } = await settle(host, (ask) => {
      const result = measureSetup({
        start: lesson.start,
        line,
        side: lesson.side,
        answers: host.answers,
      });
      result.requests.forEach(ask);
      asking(result.requests.filter(({ kind }) => kind !== 'sketch').length);
      return result.requests.length ? undefined : { setup: result.setup };
    });
    measured.push(setup);
  }
  return measured;
}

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
