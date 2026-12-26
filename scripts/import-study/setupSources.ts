/**
 * Where the importer's set-up step (./guideSetups.ts) looks for set-ups, most
 * reached first: each of the learner's book moves, which may enter one, and
 * each exit, a place where games leave the guide, so the traps the live list
 * finds past it ship in the lesson (docs/plans/opportunities.md, piece M).
 * One order over both spends the step's budget on the positions the
 * learner meets most: in the London 1.d4, 1% or more of some band's games get
 * to where 57 of its 1,619 book moves are played.
 *
 * An exit is an opponent's move the guide doesn't list, into a position the
 * book doesn't reach either, at a position the learner reaches by book moves
 * once the lesson is picked (`OpeningLine`, src/lesson/openings.ts: past it
 * the app keeps the lesson whatever the moves). The Italian's
 * 7.Nc3 lists only 7...d6, where 66% of lichess 1800 games play 7...Nxe4.
 * Exits are kept where some band plays the move `RARE_SHARE` or more of the
 * time and `EXIT_REACH` or more of its games get to it. From each, the live
 * list's estimate (`estimateSetups`, with `EXIT_LIMITS`) names the set-ups
 * ahead in every band, and the best `EXIT_CANDIDATES` of each band are
 * measured and kept as a book move's. A set-up we get to by a blunder is
 * passed over (`playsBlunder`): the estimate may offer one, a sacrifice down to
 * `GAMBIT_FLOOR`, but the lesson would teach its moves as book moves (the
 * Vienna's 8.Ke2, leaving a bishop to be taken where 8.Bg3 keeps White two
 * pawns ahead). Only the trap lines are written:
 * `writeSetups` adds the exit and the moves to the set-up, ours booked as
 * found where the guide has none, so the repertoire stays the study's.
 *
 * Reach is the share of a band's games, from where the lesson's picks part,
 * that get to a position while the learner steers there (`reachOf`: every
 * move order the walk met counts), in the band that gets there most. An exit
 * has its own; a book move has that of the position it is played at, so of
 * two that enter one position the more common way in goes first. A band's
 * `Walk` along the guide counts it, so a position too few games reach has
 * Maia's estimate, never a whole share for want of counts.
 */
import type { Lesson, PositionKey, Uci } from '@/lesson/lesson';
import { beforePicking } from '@/lesson/openings';
import { lineKeys, RARE_SHARE } from '@/lesson/select';
import { type Limits, LIMITS, LIVE_SETUP_LIMITS } from '@/opportunity/limits';
import { estimateSetups } from '@/opportunity/setups';
import { type Context, type Reply, Walk, walkTo } from '@/opportunity/walk';

import { type Evaluate, playsBlunder } from './engineCheck';
import { bookReach, linesTo, startOf } from './lessonWalk';
import { type FinderHost, inEach, settle } from './finderHost';
import { settleCounted, type SetupSource } from './guideSetups';

/**
 * The least share of a band's games where the lesson's picks part that must
 * get to an exit for the step to look past it. In the Italian at 1800, from
 * 3.Bc4, the most reached exit is 7.Nc3 Nxe4, at 12.6%.
 */
const EXIT_REACH = 0.01;

/** How many of each band's estimated set-ups past an exit that need no blunder of ours, best first, are measured in full. */
const EXIT_CANDIDATES = 3;

/**
 * How far the estimate looks past an exit, and how many positions it sketches
 * there, in the order it walks them (nearest first). Deeper and wider than the
 * live list (`LIVE_SETUP_LIMITS`, 6 plies and `LIVE_SETUP_SKETCHES`), since a
 * lesson ships what it finds once. From the Italian's 7...Nxe4 at 1800 they
 * find 8.O-O Nxc3 9.bxc3 Bxc3 10.Ng5 and 9.Re1+, though not 11...Na5 12.d6,
 * nine plies on, which the live list finds from 11.d5.
 */
const EXIT_LIMITS: Partial<Limits> = { ...LIVE_SETUP_LIMITS, maxPlies: 10, sketches: 1_000 };

/**
 * `lesson`'s book moves and exits, most reached first, ties nearest the start
 * first and then by line, so every run gives the same order. Each band's walk
 * (`walkBand`) runs on its own host of `hosts`, side by side. `picks` are the
 * lines that pick the lesson (`IndexEntry.lines`); every game reaches the
 * positions before they part, and a book move at a position the walks don't
 * get to counts as reached by none. The walks' answers aren't budgeted: the
 * popularity step asked for all but a few hundred of them, at the guide's ends.
 * `evaluate`, the app's own search, tells our blunders past an exit as the app
 * labels them; its searches aren't budgeted either.
 */
export async function setupSources(
  lesson: Lesson,
  hosts: readonly FinderHost[],
  picks: readonly (readonly Uci[])[],
  evaluate: Evaluate,
): Promise<SetupSource[]> {
  const root = beforePicking(picks);
  const afterPicks = bookReach(
    lesson,
    picks.map((line) => walkTo(lesson.start, line)!.pos),
  );
  const fromStart = bookReach(lesson);
  const walks = await inEach(hosts, true, (host) =>
    settle(host, (ask) =>
      walkBand(lesson, root, afterPicks, fromStart, {
        answers: host.answers,
        ask: (kind, spot) => ask({ kind, spot }),
      }),
    ),
  );
  const beforeParting = new Set(lineKeys(root, startOf(lesson)));
  const mostReach = (key: PositionKey) =>
    beforeParting.has(key) ? 1 : Math.max(...walks.map(({ reach }) => reach(key)));
  const exits = [...exitsOf(walks)].map(([key, line]) =>
    exitSource(lesson, line, mostReach(key), evaluate),
  );
  const book = [...linesTo(lesson)].flatMap(([key, { line }]) =>
    (lesson.positions[key]?.moves ?? [])
      .filter((move) => move.book)
      .map(({ uci }) => bookSource([...line, uci], mostReach(key))),
  );
  return [...book, ...exits].sort(
    (a, b) =>
      b.reach - a.reach ||
      a.line.length - b.line.length ||
      a.line.join(' ').localeCompare(b.line.join(' ')),
  );
}

// The sources are made out here so that `entering`, kept while they are measured, doesn't hold the walks.

const bookSource = (line: readonly Uci[], reach: number): SetupSource => ({
  from: 'book',
  line,
  reach,
  entering: async () => [line],
});

const exitSource = (
  lesson: Lesson,
  line: readonly Uci[],
  reach: number,
  evaluate: Evaluate,
): SetupSource => ({
  from: 'exit',
  line,
  reach,
  entering: (hosts, asking, together) =>
    candidates(lesson, line, evaluate, hosts, asking, together),
});

/**
 * The exits `walks` (one per band) found, by position, each with the line of
 * the first band it counts in: the set-ups past it start there whatever the line.
 */
function exitsOf(walks: readonly BandWalk[]): Map<PositionKey, readonly Uci[]> {
  const exits = new Map<PositionKey, readonly Uci[]>();
  for (const { leaving, reach } of walks)
    for (const { share, next } of leaving)
      if (share >= RARE_SHARE && reach(next.key) >= EXIT_REACH && !exits.has(next.key))
        exits.set(next.key, next.line);
  return exits;
}

/**
 * The walk goes on only from positions at least this share of a band's games
 * reach by one move order; the book moves past there go last, as reached by
 * none. In the London it gets to where 777 of the 1,619 book moves are played.
 */
const WALK_REACH = 0.0001;

/** How far past where the picks part the walk goes, in plies: a backstop, since `WALK_REACH` and the guide's ends stop nearly every line first. */
const WALK_PLIES = 60;

type BandWalk = ReturnType<typeof walkBand>;

/**
 * One band's walk (`Walk`, reading `context`) along `lesson`'s guide from `root`,
 * where its picks part: our book moves, and the opponent's replies the guide
 * lists or that reach a position the book reaches another way (`fromStart`),
 * while `WALK_REACH` or more of the band's games get there. A reply past a
 * pick (`afterPicks`) that does neither leaves the guide: the walk takes it and
 * stops. Returns the replies leaving the guide that the walk still holds
 * (`Walk.holds`: a lift may forget some) and each position's reach (`reachOf`),
 * 0 where the walk didn't get to.
 */
function walkBand(
  lesson: Lesson,
  root: readonly Uci[],
  afterPicks: ReadonlySet<PositionKey>,
  fromStart: ReadonlySet<PositionKey>,
  context: Pick<Context, 'answers' | 'ask'>,
) {
  const limits = { ...LIMITS, shareFloor: 0, reachFloor: WALK_REACH, maxPlies: WALK_PLIES };
  const walk = new Walk(lesson.start, root, { ...context, side: lesson.side, limits });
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
  const reachOf = walk.reachOf();
  return {
    leaving: leaving.filter(({ next }) => walk.holds(next)),
    // `reachOf` gives 0 off the walk too, but only after going through every move.
    reach: (key: PositionKey) => (walk.reached(key) ? reachOf(key, false) : 0),
  };
}

/**
 * The set-ups the live list's estimate names past `exit` in each band of
 * `hosts`, the best `EXIT_CANDIDATES` of each by score that need no blunder of
 * ours (`playsBlunder`), each as the line from the start through its entering
 * move, in the bands' order, once each (`SetupSource.entering`).
 */
async function candidates(
  lesson: Lesson,
  exit: readonly Uci[],
  evaluate: Evaluate,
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
          line: exit,
          side: lesson.side,
          answers: host.answers,
          limits: EXIT_LIMITS,
        }),
      asking,
    ),
  );
  const lines = new Map<string, Uci[]>();
  for (const { setups } of estimates) {
    let kept = 0;
    // The estimate lists its set-ups best first.
    for (const { line } of setups) {
      if (kept === EXIT_CANDIDATES) break;
      const whole = [...exit, ...line];
      if (await playsBlunder(lesson, whole, exit.length, evaluate)) continue;
      lines.set(whole.join(' '), whole);
      kept++;
    }
  }
  return [...lines.values()];
}
