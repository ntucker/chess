/**
 * The importer's exit step: the set-ups past the places where games leave the
 * guide, so the traps the live list finds there ship in the lesson
 * (docs/plans/opportunities.md, piece M). An exit is an opponent's move the
 * guide doesn't list, into a position the book doesn't reach either, at a
 * position the learner reaches by book moves once the lesson is picked
 * (`OpeningLine`, src/lesson/openings.ts: past it the app keeps the lesson
 * whatever the moves). The Italian's
 * 7.Nc3 lists only 7...d6, where 66% of lichess 1800 games play 7...Nxe4.
 *
 * Exits are found by walking the guide in each band (`Walk`) from where the
 * lesson's picks part, and kept where some band plays the move `RARE_SHARE`
 * or more of the time and `EXIT_REACH` or more of its games there get to it
 * (`reachOf`: every move order the walk met counts). From each, most reached
 * first, the live list's estimate (`estimateSetups`, with `EXIT_LIMITS`) names the set-ups ahead in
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
import { beforePicking } from '@/lesson/openings';
import { RARE_SHARE } from '@/lesson/select';
import { rankBy } from '@/opportunity/finder';
import { type Limits, LIMITS, LIVE_SETUP_LIMITS } from '@/opportunity/limits';
import { estimateSetups } from '@/opportunity/setups';
import { type Answers, type Reply, requestLog, Walk, walkTo } from '@/opportunity/walk';

import { bookReach } from './engineCheck';
import { type FinderHost, type HostGroup, inEach } from './finderHost';
import { type GuideSetups, measureSources, type SetupSource, settleCounted } from './guideSetups';

/**
 * The least share of a band's games where the lesson's picks part that must
 * get to an exit for the step to look past it. In the Italian at 1800, from
 * 3.Bc4, the most reached exit is 7.Nc3 Nxe4, at 12.6%.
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
 * `lesson`'s exits, most reached first (ties: by line), each band's walk
 * (`exitWalk`) on its own host of `hosts`, side by side; `asking` hears how
 * many answers each round asks for. An exit's reach is the share of the
 * band's games where the picks part (`beforePicking`) that get to it, every
 * move order the walk met counted (`reachOf`).
 */
export async function exitsOf(
  lesson: Lesson,
  hosts: readonly FinderHost[],
  picks: readonly (readonly Uci[])[],
  asking: (missing: number) => void,
): Promise<Exit[]> {
  const root = beforePicking(picks);
  const afterPicks = bookReach(
    lesson,
    picks.map((line) => walkTo(lesson.start, line)!.pos),
  );
  const fromStart = bookReach(lesson);
  const walks = await inEach(hosts, true, (host) =>
    settleCounted(host, () => exitWalk(lesson, root, afterPicks, fromStart, host.answers), asking),
  );
  // One exit per position, with the line of the first band it counts in: the set-ups past it start there whatever the line.
  const exits = new Map<PositionKey, Exit>();
  for (const { leaving, reach } of walks)
    for (const reply of leaving) {
      if (reply.share < RARE_SHARE) continue;
      const to = reply.next.key;
      const share = reach(to, false);
      if (share < EXIT_REACH) continue;
      const earlier = exits.get(to);
      exits.set(to, {
        line: earlier?.line ?? reply.next.line,
        reach: Math.max(share, earlier?.reach ?? 0),
      });
    }
  return [...exits.values()].sort(rankBy<Exit>(({ line }) => line));
}

/**
 * How far past where the picks part the exit walk goes, in plies: a backstop,
 * since the guide's ends and `EXIT_REACH` stop it first. For 1% of a band's
 * games to get 20 opponent moves past the picks, each of those moves must be
 * played about 80% of the time on average (0.8^20 is about 1%).
 */
const EXIT_WALK_PLIES = 40;

/**
 * One band's walk (`Walk`, with `answers`) along `lesson`'s guide from `root`,
 * where its picks part: our book moves, and the opponent's replies the guide
 * lists or that reach a position the book reaches another way (`fromStart`),
 * while `EXIT_REACH` or more of the band's games get there. A reply past a
 * pick (`afterPicks`) that does neither leaves the guide: the walk takes it and
 * stops. Returns the replies leaving the guide, the walk's `reachOf`, and the
 * answers still missing.
 */
function exitWalk(
  lesson: Lesson,
  root: readonly Uci[],
  afterPicks: ReadonlySet<PositionKey>,
  fromStart: ReadonlySet<PositionKey>,
  answers: Answers,
) {
  const { requests, ask } = requestLog();
  const limits = { ...LIMITS, shareFloor: 0, reachFloor: EXIT_REACH, maxPlies: EXIT_WALK_PLIES };
  const walk = new Walk(lesson.start, root, { side: lesson.side, answers, limits, ask });
  const leaving: Reply[] = [];
  for (const node of walk) {
    const guide = lesson.positions[node.key]?.moves ?? [];
    if (node.pos.turn === lesson.side) {
      for (const { uci, book } of guide) if (book) walk.play(node, uci, true);
      continue;
    }
    const listed = new Set(guide.map(({ uci }) => uci));
    for (const reply of walk.replies(node) ?? []) {
      if (listed.has(reply.uci) || fromStart.has(reply.next.key)) walk.follow(node, reply);
      else if (afterPicks.has(node.key)) {
        walk.follow(node, reply, true);
        leaving.push(reply);
      }
    }
  }
  // Only the replies the walk still holds: a lift may have forgotten the rest (`Walk.holds`).
  return {
    requests,
    leaving: leaving.filter(({ next }) => walk.holds(next)),
    reach: walk.reachOf(),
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
