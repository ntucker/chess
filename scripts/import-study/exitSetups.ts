/**
 * The importer's exit step: the set-ups past the places where games leave the
 * guide, so the traps the live list finds there ship in the lesson
 * (docs/plans/opportunities.md, piece M, Off the guide). An exit is an
 * opponent's move the guide doesn't list, at a position the learner reaches
 * by book moves once the lesson is picked (`OpeningLine`, src/lesson/openings.ts:
 * past it the app keeps the lesson whatever the moves). The Italian's
 * 7.Nc3 lists only 7...d6, where 66% of lichess 1800 games play 7...Nxe4.
 *
 * Exits are found by walking the guide from where the lesson is picked, and
 * kept where some band plays the move `RARE_SHARE` or more of the time and
 * `EXIT_REACH` or more of its games get to it (`reachOf`: every move order
 * the walk met counts). From each, most reached first, the live list's
 * estimate (`estimateSetups`, with `EXIT_LIMITS`) names the set-ups ahead in
 * every band, and the best `EXIT_CANDIDATES` of each band are measured and
 * kept as the guide step keeps a book move's (`measureSources`,
 * ./guideSetups.ts). Only the trap lines are written: `writeSetups` adds the
 * exit and the moves to the set-up, ours booked as found where the guide has
 * none, so the repertoire stays the study's.
 *
 * The exits share no budget with the book moves: the walk's answers count
 * toward `budget`, and once the step has asked for that many the exits left
 * are reported as skipped, so a rerun cuts the same place.
 */
import type { Lesson, PositionKey, Uci } from '@/lesson/lesson';
import { RARE_SHARE } from '@/lesson/select';
import { rankBy } from '@/opportunity/finder';
import { type Limits, LIVE_SETUP_LIMITS } from '@/opportunity/limits';
import { estimateSetups } from '@/opportunity/setups';
import {
  legalChild,
  type Move,
  type Node,
  reachOf,
  type Replies,
  repliesAt,
  walkTo,
} from '@/opportunity/walk';

import { bookReach } from './engineCheck';
import {
  allBands,
  type BandRequest,
  type FinderHost,
  type HostGroup,
  inEach,
  settle,
} from './finderHost';
import {
  budgeted,
  type GuideSetups,
  measureSources,
  type SetupSource,
  settleCounted,
} from './guideSetups';

/**
 * The least share of the games reaching where the lesson is picked that must
 * get to an exit, in some band, for the step to look past it. In the Italian
 * at 1800, after 3.Bc4, 15 exits reach 1.2% or more and the largest 12.6%.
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
 * lesson ships what it finds once. From the Italian's 7...Nxe4 at 1800 they
 * find 8.O-O Nxc3 9.bxc3 Bxc3 10.Ng5 and 9.Re1+, though not 11...Na5 12.d6,
 * nine plies on, which the live list finds from 11.d5.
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
 * `hosts`, one per rating band of the lesson (`bandHosts`), with `scouts` as
 * `measureSources` uses them. `picks` are the lines that pick the lesson
 * (`IndexEntry.lines`); `known` are the set-up positions kept already (the
 * guide step's), which are skipped.
 */
export async function exitSetups(
  lesson: Lesson,
  hosts: readonly FinderHost[],
  {
    picks,
    known,
    budget = EXIT_BUDGET,
    scouts,
  }: {
    readonly picks: readonly (readonly Uci[])[];
    readonly known?: ReadonlySet<PositionKey>;
    readonly budget?: number;
    readonly scouts?: HostGroup['scouts'];
  },
): Promise<ExitSetups> {
  let walked = 0;
  const exits = await exitsOf(lesson, hosts, picks, (missing) => {
    walked += missing;
  });
  const sources: SetupSource[] = exits.map((exit) => ({
    line: exit.line,
    entering: (on, asking, together) => candidates(lesson, exit, on, asking, together),
  }));
  const found = await measureSources(lesson, sources, hosts, {
    budget: budget - walked,
    scouts,
    known,
  });
  return { ...found, asked: found.asked + walked, exits };
}

/**
 * `lesson`'s exits, most reached first (ties: by line), each band's replies
 * asked of `hosts` at the opponent positions the walk reaches; `asking`
 * hears how many each round asks for. A thin position is read by Maia's
 * estimate (`repliesAt`). A band is asked at a position only while
 * `EXIT_REACH` or more of its games get there by one move order, so the walk
 * ends where none are; an exit's reach then counts every move order the walk
 * met (`reachOf`). A move into a position the learner's book moves reach
 * another way (`bookReach`) is no exit: the walk goes on there as on the
 * guide.
 */
export async function exitsOf(
  lesson: Lesson,
  hosts: readonly FinderHost[],
  picks: readonly (readonly Uci[])[],
  asking: (missing: number) => void,
): Promise<Exit[]> {
  const starts = picks.flatMap((line) => walkTo(lesson.start, line) ?? []);
  const booked = bookReach(lesson);
  const walk = await settle(
    allBands(hosts),
    (ask: (request: BandRequest) => void) => guideWalk(lesson, booked, hosts, starts, ask),
    (_, missing) => asking(budgeted(missing)),
  );
  const reaches = walk.moves.map((band) => starts.map(({ key }) => reachOf(key, band, walk.plies)));
  // One exit per position, by the first line into it that qualifies: the set-ups past it start there whatever the line.
  const exits = new Map<PositionKey, Exit>();
  for (const { node, uci, shares } of walk.offGuide) {
    const to = legalChild(node, uci, 0).key;
    if (exits.has(to)) continue;
    const reach = Math.max(
      ...shares.map((share, band) =>
        share >= RARE_SHARE ? Math.max(...reaches[band].map((of) => of(to, false))) : 0,
      ),
    );
    if (reach >= EXIT_REACH) exits.set(to, { line: [...node.line, uci], reach });
  }
  return [...exits.values()].sort(rankBy<Exit>(({ line }) => line));
}

/** A band's replies where too few of its games get to ask: none, so its walk ends there. */
const UNASKED: Replies = { shares: {} };

/** An opponent's move at `node` the guide doesn't list, into a position the book doesn't reach, and each band's share of it. */
interface OffGuide {
  readonly node: Node;
  readonly uci: Uci;
  readonly shares: readonly number[];
}

/**
 * The guide past `starts`, walked once all its answers are in (undefined
 * while `ask` asks for some): each band's moves (`Move`, ours chosen), the
 * opponent's moves off it, and how many plies past a start the walk goes.
 * A position is walked again when some band's games get there more by a
 * later move order than by any before. A reply into a position `booked`
 * (`bookReach`) is walked as one the guide lists.
 */
function guideWalk(
  lesson: Lesson,
  booked: ReadonlySet<PositionKey>,
  hosts: readonly FinderHost[],
  starts: readonly Node[],
  ask: (request: BandRequest) => void,
) {
  let waiting = false;
  let plies = 0;
  const moves = hosts.map(() => new Map<string, Move>());
  const offGuide = new Map<string, OffGuide>();
  const best = new Map<PositionKey, readonly number[]>();
  const queue = starts.map((node) => ({ node, depth: 0, reach: hosts.map(() => 1) }));
  const take = (band: number, from: Node, to: Node, share: number, chosen: boolean) =>
    moves[band].set(`${from.key} ${to.key}`, {
      from: from.key,
      to: to.key,
      share,
      guided: true,
      chosen,
    });
  for (let next = queue.shift(); next; next = queue.shift()) {
    const { node, depth, reach } = next;
    const before = best.get(node.key);
    if (before && reach.every((r, band) => r <= before[band])) continue;
    best.set(
      node.key,
      reach.map((r, band) => Math.max(r, before?.[band] ?? 0)),
    );
    plies = Math.max(plies, depth + 1);
    const guide = lesson.positions[node.key]?.moves ?? [];
    if (node.pos.turn === lesson.side) {
      for (const { uci, book } of guide) {
        if (!book) continue;
        const to = legalChild(node, uci, 0);
        hosts.forEach((_, band) => take(band, node, to, 1, true));
        queue.push({ node: to, depth: depth + 1, reach });
      }
      continue;
    }
    const replies = hosts.map((host, band): Replies | undefined =>
      reach[band] < EXIT_REACH
        ? UNASKED
        : repliesAt(node, undefined, {
            answers: host.answers,
            ask: (kind, spot) => ask({ kind, spot, band }),
          }),
    );
    if (replies.some((answer) => !answer)) {
      waiting = true;
      continue;
    }
    const listed = new Set(guide.map(({ uci }) => uci));
    const ucis = new Set(replies.flatMap((answer) => Object.keys(answer!.shares)));
    for (const uci of [...ucis].sort()) {
      const shares = replies.map((answer) => answer!.shares[uci] ?? 0);
      const to = legalChild(node, uci, 0);
      shares.forEach((share, band) => share && take(band, node, to, share, false));
      const exit = !listed.has(uci) && !booked.has(to.key);
      if (exit) {
        const id = `${node.key} ${uci}`;
        const earlier = offGuide.get(id);
        offGuide.set(id, {
          // The exit keeps the first line into it.
          node: earlier?.node ?? node,
          uci,
          // A band a later walk leaves unasked keeps the share an earlier walk asked it for.
          shares: shares.map((share, band) => Math.max(share, earlier?.shares[band] ?? 0)),
        });
      } else
        queue.push({
          node: to,
          depth: depth + 1,
          reach: reach.map((r, band) => r * shares[band]),
        });
    }
  }
  return waiting
    ? undefined
    : {
        moves: moves.map((band) => [...band.values()]),
        offGuide: [...offGuide.values()],
        plies,
      };
}

/**
 * The set-ups the live list's estimate names past `exit` in each band of
 * `hosts`, the best `EXIT_CANDIDATES` of each by score, each as the line
 * from the start through its entering move, in the bands' order, once each
 * (`SetupSource.entering`).
 */
async function candidates(
  lesson: Lesson,
  exit: Exit,
  hosts: readonly FinderHost[],
  asking: (missing: number) => void,
  together: boolean,
): Promise<Uci[][]> {
  const estimates = await inEach(hosts, together, (host) =>
    settleCounted(
      host,
      () =>
        estimateSetups({
          start: lesson.start,
          line: exit.line,
          side: lesson.side,
          answers: host.answers,
          limits: EXIT_LIMITS,
        }),
      asking,
    ),
  );
  const lines = new Map<string, Uci[]>();
  // The estimate lists its set-ups best first.
  for (const { setups } of estimates)
    for (const { line } of setups.slice(0, EXIT_CANDIDATES)) {
      const whole = [...exit.line, ...line];
      lines.set(whole.join(' '), whole);
    }
  return [...lines.values()];
}
