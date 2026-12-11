/**
 * The importer's exit step: the set-ups past the places where games leave the
 * guide, so the traps the live list finds there ship in the lesson
 * (docs/plans/opportunities.md, piece M, Off the guide). An exit is an
 * opponent's move the guide doesn't list, at a position the learner reaches
 * by book moves once the lesson is picked (`OpeningLine`, src/lesson/openings.ts:
 * past it the app keeps the lesson whatever the moves). The Italian's
 * 7.Nc3 lists only 7...d6, where 66% of lichess 1800 games play 7...Nxe4.
 *
 * Exits are found by walking the guide from where the lesson is picked, each
 * band's reach the product of its opponent moves' shares (ours count 1), and
 * kept where some band's reach of the exit is `EXIT_REACH` or more. From
 * each, most reached first, the live list's estimate (`estimateSetups`, with
 * `EXIT_LIMITS`) names the set-ups ahead in every band, and the best
 * `EXIT_CANDIDATES` of each band are measured in full and kept as the guide
 * step keeps a book move's (`measureEntering`, ./guideSetups.ts). Only the
 * trap lines are written (Nathaniel, 2026-12-11): `writeSetups` adds the
 * exit and the moves to the set-up, ours booked as found where the guide has
 * none, so the repertoire stays the study's.
 *
 * The exits share no budget with the book moves: they stop once the step has
 * asked for `budget` answers, counted as the guide step counts them, and the
 * exits left are reported as skipped, so a rerun cuts the same place.
 */
import type { Lesson, PositionKey, Uci } from '@/lesson/lesson';
import { RARE_SHARE } from '@/lesson/select';
import { RATING_BANDS } from '@/lichess/explorer';
import { type Limits, LIVE_SETUP_LIMITS } from '@/opportunity/limits';
import { estimateSetups } from '@/opportunity/setups';
import { legalChild, walkTo } from '@/opportunity/walk';

import { allBands, type BandRequest, type FinderHost, settle } from './finderHost';
import { budgeted, type GuideSetups, measureEntering } from './guideSetups';
import { choiceOrder } from './setupLines';

/**
 * The least share of the games reaching where the lesson is picked that must
 * play an exit, in some band, for the step to look past it. In the Italian at
 * 1800, after 3.Bc4, 15 exits reach 1.2% or more and the largest 12.6%.
 */
export const EXIT_REACH = 0.01;

/** The most answers the exit step asks for in one lesson, counted as `SETUP_BUDGET` counts them. */
export const EXIT_BUDGET = 10_000;

/** How many of each band's estimated set-ups past an exit, best first, are measured in full. */
export const EXIT_CANDIDATES = 3;

/**
 * How far the estimate looks past an exit, and how many positions it sketches
 * there, in the order it walks them (nearest first). Deeper and wider than the
 * live list (`LIVE_SETUP_LIMITS`, 6 plies and `LIVE_SETUP_SKETCHES`), since a
 * lesson ships what it finds once: from the Italian's 7...Nxe4 at 1800, 10
 * plies and 1,000 sketches find 8.O-O Nxc3 9.bxc3 Bxc3 10.Ng5 and 9.Re1+,
 * which 6 plies miss.
 */
export const EXIT_LIMITS: Partial<Limits> = { ...LIVE_SETUP_LIMITS, maxPlies: 10, sketches: 1_000 };

/** An opponent's move off the guide, as the line from the start through it, and its reach in the band that reaches it most. */
export interface Exit {
  readonly line: readonly Uci[];
  readonly reach: number;
}

export interface ExitSetups extends GuideSetups {
  /** The exits found, most reached first. */
  readonly exits: readonly Exit[];
}

/**
 * The set-ups past `lesson`'s exits (see the file's comment), measured on
 * `hosts`, one per rating band of the lesson (`bandHosts`). `picks` are the
 * lines that pick the lesson (`IndexEntry.lines`); `known` are the set-up
 * positions already measured (the guide step's), which are skipped.
 */
export async function exitSetups(
  lesson: Lesson,
  hosts: readonly FinderHost[],
  {
    picks,
    known = new Set(),
    budget = EXIT_BUDGET,
  }: {
    readonly picks: readonly (readonly Uci[])[];
    readonly known?: ReadonlySet<PositionKey>;
    readonly budget?: number;
  },
): Promise<ExitSetups> {
  let asked = 0;
  const asking = (missing: number) => {
    asked += missing;
  };
  const exits = await exitsOf(lesson, hosts, picks, asking);
  const order = choiceOrder(lesson.popularity?.ratingBands ?? RATING_BANDS);
  const measured = new Set(known);
  const setups: ExitSetups['setups'][number][] = [];
  const bestPlay: Record<PositionKey, number> = {};
  const skipped: Uci[][] = [];
  let differing = 0;
  for (const exit of exits) {
    if (asked >= budget) {
      skipped.push([...exit.line]);
      continue;
    }
    for (const line of await candidates(lesson, exit, hosts, asking)) {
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
  return { setups, bestPlay, skipped, asked, differing, exits };
}

/**
 * `lesson`'s exits, most reached first (ties: the shorter line, then the
 * line), each band's replies asked of `hosts` at every opponent position the
 * walk reaches; `asking` hears how many each round asks for. A position is
 * walked once, by the first line that reaches it, and a band goes no further
 * than a position too few of its games reach to judge by its counts (`thin`).
 */
export async function exitsOf(
  lesson: Lesson,
  hosts: readonly FinderHost[],
  picks: readonly (readonly Uci[])[],
  asking: (missing: number) => void,
): Promise<Exit[]> {
  const exits = await settle(
    allBands(hosts),
    (ask: (request: BandRequest) => void) => {
      let waiting = false;
      const found = new Map<string, Exit>();
      const seen = new Set<PositionKey>();
      const queue = picks.flatMap((line) => {
        const node = walkTo(lesson.start, line);
        return node ? [{ node, reach: hosts.map(() => 1) }] : [];
      });
      for (let next = queue.shift(); next; next = queue.shift()) {
        const { node, reach } = next;
        if (seen.has(node.key)) continue;
        seen.add(node.key);
        const moves = lesson.positions[node.key]?.moves ?? [];
        if (node.pos.turn === lesson.side) {
          for (const { uci, book } of moves)
            if (book) queue.push({ node: legalChild(node, uci, 0), reach });
          continue;
        }
        const replies = hosts.map((host, band) => {
          const answer = host.answers.replies(node);
          if (!answer) ask({ kind: 'replies', spot: node, band });
          return answer;
        });
        if (replies.some((answer) => !answer)) {
          waiting = true;
          continue;
        }
        const guide = new Set(moves.map(({ uci }) => uci));
        const ucis = new Set(replies.flatMap((answer) => Object.keys(answer!.shares)));
        for (const uci of [...ucis].sort()) {
          // A band too few of whose games reach here to judge by its counts goes no further.
          const shares = replies.map((answer) => (answer!.thin ? 0 : (answer!.shares[uci] ?? 0)));
          const after = reach.map((r, band) => r * shares[band]);
          if (guide.has(uci)) {
            if (Math.max(...after) >= EXIT_REACH)
              queue.push({ node: legalChild(node, uci, 0), reach: after });
            continue;
          }
          const exiting = after.filter((r, band) => r >= EXIT_REACH && shares[band] >= RARE_SHARE);
          if (!exiting.length) continue;
          const line = [...node.line, uci];
          found.set(line.join(' '), { line, reach: Math.max(...exiting) });
        }
      }
      return waiting ? undefined : [...found.values()];
    },
    (_, missing) => asking(budgeted(missing)),
  );
  return exits.sort(
    (a, b) =>
      b.reach - a.reach ||
      a.line.length - b.line.length ||
      a.line.join(' ').localeCompare(b.line.join(' ')),
  );
}

/**
 * The set-ups the live list's estimate names past `exit` in each band of
 * `hosts`, the best `EXIT_CANDIDATES` of each by score, each as the line
 * from the start through its entering move, in the bands' order, once each.
 */
async function candidates(
  lesson: Lesson,
  exit: Exit,
  hosts: readonly FinderHost[],
  asking: (missing: number) => void,
): Promise<Uci[][]> {
  const lines = new Map<string, Uci[]>();
  for (const host of hosts) {
    const { setups } = await settle(host, (ask) => {
      const result = estimateSetups({
        start: lesson.start,
        line: exit.line,
        side: lesson.side,
        answers: host.answers,
        limits: EXIT_LIMITS,
      });
      result.requests.forEach(ask);
      asking(budgeted(result.requests));
      return result.requests.length ? undefined : result;
    });
    // The estimate lists its set-ups best first.
    for (const { line } of setups.slice(0, EXIT_CANDIDATES)) {
      const whole = [...exit.line, ...line];
      lines.set(whole.join(' '), whole);
    }
  }
  return [...lines.values()];
}
