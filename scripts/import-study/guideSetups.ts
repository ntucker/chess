/**
 * The importer's set-up step (piece M of docs/plans/opportunities.md): on a
 * lesson whose recipe sets `opportunities`, it measures the set-up each of the
 * learner's book moves enters (`measureSetup`) in every rating band, and keeps
 * those whose payoff from the position before the move is `MISTAKE_LOSS` or
 * more in some band, for `writeSetups` (src/lesson/finds.ts). Set-ups off the
 * guide come later.
 *
 * Book moves are measured nearest the start first, until the step has asked
 * for `budget` answers (lichess's and Stockfish's together, answers files
 * already hold none of them): a book move started is measured in every band,
 * and the ones left are reported as skipped. The answers are the finder's
 * (`bandHosts` in ./finderHost.ts), so a rerun asks only for new ones.
 */
import { MISTAKE_LOSS } from '@/analysis/quality';
import { isFinal, scoreFor } from '@/evaluation/evaluation';
import type { SetupFragment } from '@/lesson/finds';
import type { Lesson, PositionKey, SetupEnds, Uci } from '@/lesson/lesson';
import { measureSetup, type Setup } from '@/opportunity/setups';
import { legalChild, type Node, walkTo } from '@/opportunity/walk';

import { linesTo } from './engineCheck';
import { type FinderHost, settle } from './finderHost';

/**
 * The most answers one lesson's set-up step asks for. One set-up took about
 * 12 explorer requests and 50 full searches in one band (7.Ba6 in the
 * London); a book move that enters none takes a few.
 */
export const SETUP_BUDGET = 20_000;

export interface GuideSetups {
  /** The set-ups kept, nearest the start first. */
  readonly setups: readonly SetupFragment[];
  /** White's best-play score at each position the step searched in full. */
  readonly bestPlay: Readonly<Record<PositionKey, number>>;
  /** The book moves the budget left unmeasured, each as the line from the start through it. */
  readonly skipped: readonly (readonly Uci[])[];
  /** How many answers the step asked for. */
  readonly asked: number;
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
  const setups: SetupFragment[] = [];
  const bestPlay: Record<PositionKey, number> = {};
  const skipped: Uci[][] = [];
  let asked = 0;
  for (const line of bookMoves(lesson)) {
    if (asked >= budget) {
      skipped.push(line);
      continue;
    }
    const measured: (Setup | undefined)[] = [];
    for (const host of hosts) {
      const { setup } = await settle(
        host,
        (ask) => {
          const { setup, requests } = measureSetup({
            start: lesson.start,
            line,
            side: lesson.side,
            answers: host.answers,
          });
          requests.forEach(ask);
          return requests.length ? undefined : { setup };
        },
        (_round, missing) => {
          asked += missing;
        },
      );
      measured.push(setup);
    }
    const [before, entered] = [
      walkTo(lesson.start, line.slice(0, -1))!,
      walkTo(lesson.start, line)!,
    ];
    for (const node of [before, entered]) {
      const analysis = hosts[0].answers.analysis(node);
      if (isFinal(analysis)) bestPlay[node.key] = scoreFor(analysis.lines[0].evaluation, 'white');
    }
    if (measured.some((setup) => setup && setup.payoff >= MISTAKE_LOSS))
      setups.push(fragment(hosts[0], entered, measured));
  }
  return { setups, bestPlay, skipped, asked };
}

/** Each of `lesson`'s book moves, as the line from the start through it, nearest the start first. */
function bookMoves(lesson: Lesson): Uci[][] {
  return [...linesTo(lesson).entries()].flatMap(([key, { line, pos }]) =>
    pos.turn === lesson.side
      ? lesson.positions[key].moves.filter((move) => move.book).map(({ uci }) => [...line, uci])
      : [],
  );
}

const NONE: SetupEnds = { won: 0, score: 0, cost: 0 };

/**
 * The set-up at `entered` as the lesson keeps it, from its measure in each
 * band (none where it is no set-up there): each band's ends, and every
 * band's mistakes once, each with the reply that punishes it (`punishingReply`).
 */
function fragment(
  host: FinderHost,
  entered: Node,
  measured: readonly (Setup | undefined)[],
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
    },
    mistakes: [...costs].map(([uci, cost]) => ({
      uci,
      cost,
      reply: punishingReply(host, legalChild(entered, uci, 0)),
    })),
  };
}

/**
 * A move that punishes the mistake that led to `cue`, of those the payoff
 * walk tries there (`findSetups`: Stockfish's best and the guide's moves it
 * lists): the guide's first that Stockfish lists, else Stockfish's best. The
 * walk searched the cue, so its analysis is in.
 */
function punishingReply(host: FinderHost, cue: Node): Uci {
  const lines = host.answers.analysis(cue)?.lines ?? [];
  const listed = (uci: Uci) => lines.some((line) => line.uci === uci);
  const reply = host.answers.guideMoves?.(cue)?.find(listed) ?? lines[0]?.uci;
  if (!reply) throw new Error(`No search names a reply at the cue ${cue.key}`);
  return reply;
}
