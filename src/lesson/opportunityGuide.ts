/**
 * An opened opportunity's guide (docs/plans/opportunity-guide.md, piece 6):
 * the lines the importer stored under one of a lesson's set-ups
 * (`SetupMeasure.lines`), read for the opponent's band. Every opponent reply
 * stored shows with its share; the learner's move after it is the walk's,
 * never picked by how often the learner's side plays it. Derived from the
 * lesson file on demand, like the list (`lessonOpportunities`); nothing
 * stores it.
 */
import type { Chess } from 'chessops/chess';

import {
  gameResult,
  parsePosition,
  playLine,
  playMove,
  positionKey,
  shownMove,
} from '@/game/replay';

import type { LineEnd } from '@/opportunity/setups';

import {
  isBestDefence,
  type Lesson,
  type PositionKey,
  type SetupMove,
  type SetupNode,
  type Uci,
} from './lesson';
import { startsWith } from './openings';
import { lessonOpportunities, type SetupOpportunity } from './opportunities';
import { guideMove, lineKeys } from './select';
import { bandShare } from './share';
import type { GuideRowPreview } from './view';

/** A move of the guide as the scoresheet names it: `ply` 1 is White's first move. */
export interface GuideMove {
  readonly uci: Uci;
  readonly san: string;
  readonly ply: number;
}

/**
 * How a line ends: the learner mates, forced or on the board (`mate`), or
 * holds another concrete advantage (`won`); or the game ends another way, a
 * draw or stalemate (`over`). A line that stops without one stays open.
 */
type GuideEnd = Exclude<LineEnd['kind'], 'open'>;

/** One of the opponent's replies in the guide, the learner's answer, and the replies after it. */
export interface GuideReply {
  /** The moves from the set-up through this reply, which tell it from every other row of the tree. */
  readonly id: string;
  /** The moves from the set-up through this reply and the learner's answer, if any. */
  readonly path: readonly Uci[];
  readonly move: GuideMove;
  /** Its share of the band's games where it is played, where counted. */
  readonly share?: number;
  /** What it gives away, where it is a mistake. */
  readonly cost?: number;
  /** The set-up's best defence: the first line of its full search, the one reply whose stored node keeps that search's `bestPlay`. */
  readonly best: boolean;
  /** The position after it, where the learner answers. */
  readonly after: PositionKey;
  /** The learner's move after it, where the line goes on. */
  readonly answer?: GuideMove;
  /** The position after the answer, else after the reply: where `replies` are played. */
  readonly next: PositionKey;
  /** How the line ends here, where it ends in the learner's favor. */
  readonly end?: GuideEnd;
  /** The answer sets up another trap (a nested set-up): a reply after it is a mistake. */
  readonly setsUp: boolean;
  readonly replies: readonly GuideReply[];
}

/** A set-up's guide: how the lesson gets there, then the opponent's replies there. */
export interface OpportunityGuide {
  /** The set-up: the position the learner's entering move leads to. */
  readonly key: PositionKey;
  /** The moves from the lesson's start to the set-up, the entering move last (the guide's walk). */
  readonly line: readonly Uci[];
  /** "Get there": the opponent's move before the entering move, with its share, where it has one. */
  readonly before?: GuideMove & { readonly share?: number };
  readonly entering: GuideMove;
  /** The position the entering move is played in. */
  readonly enteringAt: PositionKey;
  /** The opponent's replies at the set-up, most played in the band first. */
  readonly replies: readonly GuideReply[];
  /** The list row's cause and effect: the likeliest mistake at the set-up, where there is one. */
  readonly cause?: GuideCause;
  /**
   * Every set-up further down the tree (nested set-ups), in the tree's order:
   * the rows whose answer sets up another trap. The same position reached by
   * two lines is listed once.
   */
  readonly nested: readonly GuideReply[];
}

/** The likeliest mistake at a set-up, whether its likeliest line mates, and how many other mistakes there are. */
export interface GuideCause {
  readonly reply: GuideReply;
  readonly mates: boolean;
  readonly more: number;
}

/** What a guide is called: its entering move, "5…Bc5", until set-ups have names. */
export const guideName = ({ entering }: OpportunityGuide) => shownMove(entering.san, entering.ply);

/**
 * The guide of `lesson`'s set-up at `key` in `band` (an index into its
 * rating bands, none where it has no counts), or none where the set-up
 * stores no lines, or the guide's moves from the lesson's start don't reach
 * it as a set-up (`lessonOpportunities`, in no band). The tree is worked out
 * once per lesson and set-up, its shares and order once per band.
 */
export function opportunityGuide(
  lesson: Lesson,
  key: PositionKey,
  band: number | undefined,
): OpportunityGuide | undefined {
  const tree = cached(trees, lesson, key, () => buildTree(lesson, key));
  return tree && cached(guides, tree, `${band}`, () => inBand(lesson, tree, band));
}

/**
 * The guide a cue's card opens: that of the set-up where the cue's mistake
 * is played (`before`, the position the learner's entering move led to),
 * where the lesson guides it, unless the `opened` guide's tree already holds
 * that set-up, as its own or one further down (`nested`).
 */
export function cueGuide(
  lesson: Lesson,
  before: PositionKey,
  band: number | undefined,
  opened: OpportunityGuide | undefined,
): OpportunityGuide | undefined {
  const held =
    opened && (opened.key === before || opened.nested.some(({ next }) => next === before));
  return held ? undefined : opportunityGuide(lesson, before, band);
}

/**
 * `make()`, kept under `owner` and `key`. Unbounded, unlike the list's
 * `remember`, since its keys are bounded by their owner (a lesson's set-ups,
 * a tree's bands, a guide's rows) and go with it, and a set-up with no guide
 * keeps its `undefined`.
 */
function cached<O extends object, T>(
  kept: WeakMap<O, Map<string, T>>,
  owner: O,
  key: string,
  make: () => T,
): T {
  let byKey = kept.get(owner);
  if (!byKey) kept.set(owner, (byKey = new Map()));
  if (!byKey.has(key)) byKey.set(key, make());
  return byKey.get(key)!;
}
const trees = new WeakMap<Lesson, Map<string, Tree | undefined>>();
const guides = new WeakMap<Tree, Map<string, OpportunityGuide>>();
const rowPreviews = new WeakMap<OpportunityGuide, Map<string, GuideRowPreview>>();

/** A guide before a band is read: the stored moves each row counts its share among. */
interface Tree {
  readonly key: PositionKey;
  readonly line: readonly Uci[];
  /** The opponent's move before the entering move, and the position it is played in. */
  readonly before?: GuideMove & { readonly at: PositionKey };
  readonly entering: GuideMove;
  readonly enteringAt: PositionKey;
  readonly replies: Branches;
}

/** The opponent's replies at one node of the stored lines, before a band orders them. */
interface Branches {
  readonly node: SetupNode;
  readonly rows: readonly Row[];
}

/** A reply's row before a band gives it a share: the stored move it counts. */
interface Row {
  readonly move: SetupMove;
  readonly reply: Omit<GuideReply, 'share' | 'replies'>;
  readonly replies?: Branches;
}

function buildTree(lesson: Lesson, key: PositionKey): Tree | undefined {
  const lines = lesson.positions[key]?.setup?.lines;
  if (!lines) return undefined;
  // The line in, without a band: whether it is listed doesn't depend on the band's numbers.
  const row = lessonOpportunities(lesson, undefined, []).setups.find((setup) => setup.key === key);
  if (!row) return undefined;
  const { line } = row;
  const pos = parsePosition(lesson.start)!;
  // The key before each move and the move's SAN; `pos` ends at the set-up.
  const steps = [...playLine(line, pos)].map(({ key, move }) => ({ key, san: move?.san }));
  const moveAt = (n: number): GuideMove => ({ uci: line[n], san: steps[n + 1].san!, ply: n + 1 });
  // The entering move is the learner's, so the move before it is the opponent's.
  const beforeAt = line.length - 2;
  return {
    key,
    line,
    before: beforeAt >= 0 ? { ...moveAt(beforeAt), at: steps[beforeAt].key } : undefined,
    entering: moveAt(line.length - 1),
    enteringAt: steps[line.length - 1].key,
    replies: branchesAt(lines, pos, line.length, [], true),
  };
}

/**
 * The opponent's replies stored at `node`, at `pos`, `ply` moves into the
 * game, each walked on through the learner's answer, in the stored order.
 * `path` is the moves from the set-up; `root`, the node at the set-up, where
 * the best defence is marked.
 */
function branchesAt(
  node: SetupNode,
  pos: Chess,
  ply: number,
  path: readonly Uci[],
  root: boolean,
): Branches {
  return {
    node,
    rows: node.moves.map((move) => {
      const after = pos.clone();
      const { san } = playMove(after, move.uci)!;
      const through = [...path, move.uci];
      const reply = {
        id: through.join(' '),
        move: { uci: move.uci, san, ply: ply + 1 },
        cost: move.cost,
        best: root && isBestDefence(move),
      };
      return { move, ...answered(reply, move.then, after, ply + 1, through) };
    }),
  };
}

/**
 * The rest of the row of `reply`, an opponent's move that led to `pos`,
 * `ply` moves into the game, `ours` the stored node after it: the learner's
 * answer, where the line goes on, how the line ends, whether the answer sets
 * up another trap, and the replies after it. Plays the answer on `pos`.
 */
function answered(
  reply: Pick<GuideReply, 'id' | 'move' | 'cost' | 'best'>,
  ours: SetupNode | undefined,
  pos: Chess,
  ply: number,
  path: readonly Uci[],
): Omit<Row, 'move'> {
  const [move] = ours?.moves ?? [];
  const after = positionKey(pos);
  if (!move) {
    // The learner to move: a board that ended in mate ended against the learner, no end of the guide's.
    const end = ours?.end ?? (pos.isCheckmate() ? undefined : boardEnd(pos));
    return { reply: { ...reply, path, after, next: after, end, setsUp: false } };
  }
  const { san } = playMove(pos, move.uci)!;
  const through = [...path, move.uci];
  const theirs = move.then;
  return {
    reply: {
      ...reply,
      path: through,
      after,
      answer: { uci: move.uci, san, ply: ply + 1 },
      next: positionKey(pos),
      end: ours?.end ?? boardEnd(pos),
      setsUp: theirs?.moves.some(({ cost }) => cost !== undefined) ?? false,
    },
    replies: theirs && branchesAt(theirs, pos, ply + 1, through, false),
  };
}

/** How the game stands at `pos`, where it is over (`gameResult`, which sees the fifty-move rule). */
function boardEnd(pos: Chess): GuideEnd | undefined {
  const result = gameResult(pos, 1);
  return result && (result.reason === 'checkmate' ? 'mate' : 'over');
}

/** `tree` read in `band`: each reply's share, most played first, then in the stored order. */
function inBand(lesson: Lesson, tree: Tree, band: number | undefined): OpportunityGuide {
  const replies = ordered(tree.replies, band);
  const mistakes = replies.filter(({ cost }) => cost !== undefined);
  const [likeliest] = mistakes;
  return {
    key: tree.key,
    line: tree.line,
    before: tree.before && withShare(lesson, tree.before, band),
    entering: tree.entering,
    enteringAt: tree.enteringAt,
    replies,
    cause: likeliest && {
      reply: likeliest,
      mates: matesAfter(likeliest),
      more: mistakes.length - 1,
    },
    nested: nestedSetups(replies),
  };
}

/** `branches` with their shares in `band`, most played first, then in the stored order. */
function ordered({ node, rows }: Branches, band: number | undefined): GuideReply[] {
  const share = bandShare(node, band);
  return rows
    .map((row, order) => ({
      order,
      reply: {
        ...row.reply,
        share: share(row.move),
        replies: row.replies ? ordered(row.replies, band) : [],
      },
    }))
    .sort((a, b) => (b.reply.share ?? -1) - (a.reply.share ?? -1) || a.order - b.order)
    .map(({ reply }) => reply);
}

/** The opponent's move `before` the entering move, played `at` a position of the lesson, with its share in `band`. */
function withShare(
  lesson: Lesson,
  { at, ...before }: NonNullable<Tree['before']>,
  band: number | undefined,
) {
  const move = guideMove(lesson, at, before.uci);
  return { ...before, share: move && bandShare(lesson.positions[at], band)(move) };
}

/** The rows under `replies` whose answer sets up another trap, each position once, in the tree's order. */
function nestedSetups(replies: readonly GuideReply[]): readonly GuideReply[] {
  const found = new Map<PositionKey, GuideReply>();
  const visit = (rows: readonly GuideReply[]) => {
    for (const reply of rows) {
      if (reply.setsUp && !found.has(reply.next)) found.set(reply.next, reply);
      visit(reply.replies);
    }
  };
  visit(replies);
  return [...found.values()];
}

/** Whether the likeliest line after `reply` (each most played reply in turn) ends in mate. */
function matesAfter(reply: GuideReply): boolean {
  let at = reply;
  while (at.replies.length) at = at.replies[0];
  return at.end === 'mate';
}

/**
 * What a move at the board's position does in an opened guide's trap, for
 * the candidate list: the learner's entering move sets it up; each of the
 * opponent's replies has its cost where it is a mistake, mates where the
 * learner's answer does, is the best defence, or none, and the learner's
 * answer after it; the learner's answer after a reply punishes it where it
 * was a mistake, and mates where it does.
 */
export type GuideStep =
  | { readonly kind: 'enters' }
  | {
      readonly kind: 'reply';
      readonly cost?: number;
      readonly mates: boolean;
      readonly best: boolean;
      readonly answer?: GuideMove;
    }
  | { readonly kind: 'answer'; readonly punishes?: GuideMove; readonly mates: boolean };

/** Where the board is in an opened guide (`guidePlace`). */
export interface GuidePlace {
  /**
   * The rows the board's line has played through, whose branches open: each
   * whose answer (its `next`) the line reached, by any move order, and each above one.
   */
  readonly reached: ReadonlySet<string>;
  /** The rows being played, from the opponent's move on: two lines can reach one position. */
  readonly playing: ReadonlySet<string>;
  /** The board is on "Get there": where the entering move is played, or at the set-up. */
  readonly route: boolean;
  /** What each move at the board's position does in the trap, where the guide has it. */
  readonly steps: ReadonlyMap<Uci, GuideStep>;
}

/**
 * Where the board is in `guide`, `keys` its line's positions from the start
 * to the one it shows. Playing on reveals the guide a step at a time, as the
 * book does. Example: under the Stafford's 5.d3 Bc5, after 6.Bg5 the 6.Bg5
 * row is being played, its branch still folded, and 6...Nxe4 punishes it;
 * after 6...Nxe4 the branch opens, and 7.Bxd8 is a mistake 7...Bxf2+ mates
 * after.
 */
export function guidePlace(guide: OpportunityGuide, keys: readonly PositionKey[]): GuidePlace {
  const here = keys.at(-1);
  const line = new Set(keys);
  const reached = new Set<string>();
  const playing = new Set<string>();
  const steps = new Map<Uci, GuideStep>();
  // Two branches can reach the board's position with different steps from it:
  // the first the walk meets wins (depth first, each row's replies likeliest first).
  const keepFirst = (uci: Uci, value: GuideStep) => {
    if (!steps.has(uci)) steps.set(uci, value);
  };
  const replyStep = (rows: readonly GuideReply[]) => {
    for (const { move, cost, end, best, answer } of rows) {
      keepFirst(move.uci, { kind: 'reply', cost, mates: end === 'mate', best, answer });
    }
  };
  if (here === guide.enteringAt) keepFirst(guide.entering.uci, { kind: 'enters' });
  if (here === guide.key) replyStep(guide.replies);
  const visit = (rows: readonly GuideReply[]): boolean => {
    let any = false;
    for (const reply of rows) {
      const { after, next, answer } = reply;
      if (here === after || here === next) playing.add(reply.id);
      if (answer && here === after) {
        const punishes = reply.cost === undefined ? undefined : reply.move;
        keepFirst(answer.uci, { kind: 'answer', punishes, mates: reply.end === 'mate' });
      }
      if (answer && here === next) replyStep(reply.replies);
      // Every row under it is visited, since two branches can reach one position.
      const under = visit(reply.replies);
      if (under || line.has(next)) {
        reached.add(reply.id);
        any = true;
      }
    }
    return any;
  };
  visit(guide.replies);
  return {
    reached,
    playing,
    route: here === guide.enteringAt || here === guide.key,
    steps,
  };
}

/**
 * The moves from the start to `guide`'s row `path` (moves from the set-up),
 * through the set-up the way `played` (a game's moves) went, where it went
 * through it, else by the guide's line.
 */
export function rowLine(
  guide: OpportunityGuide,
  played: readonly Uci[],
  path: readonly Uci[],
): Uci[] {
  const at = lineKeys(played).indexOf(guide.key);
  return [...(at < 0 ? guide.line : played.slice(0, at)), ...path];
}

/**
 * What hovering or holding `row` of `guide` previews, or its "Get there"
 * row's without one: the row's last three moves on the position before
 * them (`GuideRowPreview`), from the guide's line. Example: under the
 * Stafford's 5.d3 Bc5, 6.Bg5's row previews 5...Bc5, 6.Bg5 (a mistake) and
 * 6...Nxe4 from the position after 5.d3; "Get there" previews 4...dxc6, 5.d3
 * and 5...Bc5 from the position after 4.Nxc6. Kept per row, since every
 * row of an open guide asks whether the board previews it at each render.
 */
export function guideRowPreview(guide: OpportunityGuide, row?: GuideReply): GuideRowPreview {
  // A reply's id is its moves, never empty, so "Get there" is kept under ''.
  return cached(rowPreviews, guide, row?.id ?? '', () => readRowPreview(guide, row));
}

function readRowPreview(guide: OpportunityGuide, row?: GuideReply): GuideRowPreview {
  const line = [...guide.line, ...(row?.path ?? [])];
  // The answer's index in `line`, past its end where the row has none; for
  // "Get there", the entering move's. A reply's `ply` counts from 1, so its
  // answer is at index `ply`.
  const answer = row ? row.move.ply : guide.line.length - 1;
  return {
    kind: 'guideRow',
    at: lineKeys(line.slice(0, Math.max(answer - 2, 0))).at(-1)!,
    led: line[answer - 2],
    reply: line[answer - 1],
    mistake: row?.cost !== undefined,
    answer: line[answer],
  };
}

/**
 * `guide`'s set-up as the list measures it in `band`: from `board` (the
 * moves from the start) while the board is on the way there, else from just
 * before the entering move, where the learner reaches it, so its numbers
 * stay once the board goes into its lines. None where the list has no row for it.
 */
export function guideSetup(
  lesson: Lesson,
  band: number | undefined,
  board: readonly Uci[],
  { key, line }: OpportunityGuide,
): SetupOpportunity | undefined {
  const from = board.length < line.length && startsWith(line, board) ? board : line.slice(0, -1);
  return lessonOpportunities(lesson, band, from).setups.find((setup) => setup.key === key);
}
