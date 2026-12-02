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

import { keyTurn, parsePosition, playMove, positionKey, readPositionKey } from '@/game/replay';

import type { Lesson, PositionKey, SetupMove, SetupNode, Uci } from './lesson';
import { lessonOpportunities } from './opportunities';
import { bandShare } from './share';

/** A move of the guide as the scoresheet names it: `ply` 1 is White's first move. */
export interface GuideMove {
  readonly uci: Uci;
  readonly san: string;
  readonly ply: number;
}

/**
 * Where a line ends in the learner's favor: mate, forced or on the board
 * (`mate`), another concrete advantage (`won`), or the game's end another
 * way (`over`). A line that stops without one stays open.
 */
export type GuideEnd = 'mate' | 'won' | 'over';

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
  /** The set-up's best defence: the first line of its full search. */
  readonly best: boolean;
  /** The learner's move after it, where the line goes on. */
  readonly answer?: GuideMove;
  /** The position after the answer, else after the reply: where `replies` are played. */
  readonly next: PositionKey;
  /** How the line ends here, where it ends in the learner's favor. */
  readonly end?: GuideEnd;
  /**
   * The answer sets up another trap (a nested set-up): a reply after it is a
   * mistake. `stored` where the lesson measured that set-up (`LessonPosition.setup`).
   */
  readonly setup?: 'stored' | 'derived';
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
  /** The opponent's replies at the set-up, most played in the band first. */
  readonly replies: readonly GuideReply[];
}

/**
 * The guide of `lesson`'s set-up at `key` in `band` (an index into its
 * rating bands, none where it has no counts), or none where the set-up
 * stores no lines, or the guide's moves from the lesson's start don't reach
 * it as a set-up (`lessonOpportunities`, in no band). Worked out once per
 * lesson, band and set-up.
 */
export function opportunityGuide(
  lesson: Lesson,
  key: PositionKey,
  band: number | undefined,
): OpportunityGuide | undefined {
  let byKey = guides.get(lesson);
  if (!byKey) guides.set(lesson, (byKey = new Map()));
  const asked = `${band} ${key}`;
  if (!byKey.has(asked)) byKey.set(asked, buildGuide(lesson, key, band));
  return byKey.get(asked);
}
const guides = new WeakMap<Lesson, Map<string, OpportunityGuide | undefined>>();

function buildGuide(
  lesson: Lesson,
  key: PositionKey,
  band: number | undefined,
): OpportunityGuide | undefined {
  const lines = lesson.positions[key]?.setup?.lines;
  if (!lines) return undefined;
  // The line in, without a band: whether it is listed doesn't depend on the band's numbers.
  const row = lessonOpportunities(lesson, undefined, []).setups.find((setup) => setup.key === key);
  if (!row) return undefined;
  const { line } = row;
  const pos = parsePosition(lesson.start)!;
  const keys: PositionKey[] = [positionKey(pos)];
  const sans = line.map((uci) => {
    const { san } = playMove(pos, uci)!;
    keys.push(positionKey(pos));
    return san;
  });
  const at = (n: number): GuideMove => ({ uci: line[n], san: sans[n], ply: n + 1 });
  const enteringAt = line.length - 1;
  const beforeAt = enteringAt - 1;
  // The opponent's move into the position the entering move is played in.
  const before =
    beforeAt >= 0 && keyTurn(keys[beforeAt]) !== lesson.side
      ? { ...at(beforeAt), share: shareOf(lesson, keys[beforeAt], line[beforeAt], band) }
      : undefined;
  const walk: Walk = { lesson, band };
  return {
    key,
    line,
    before,
    entering: at(enteringAt),
    replies: repliesAt(walk, lines, readPositionKey(key)!, line.length, [], true),
  };
}

/** The share in `band` of `uci`, a guide move at `key`, where counted. */
function shareOf(lesson: Lesson, key: PositionKey, uci: Uci, band: number | undefined) {
  const entry = lesson.positions[key];
  const move = entry?.moves.find((each) => each.uci === uci);
  return entry && move && bandShare(entry, band)(move);
}

/** What every step of a guide's walk reads: the lesson and the band. The stored lines are a tree, so the walk ends. */
interface Walk {
  readonly lesson: Lesson;
  readonly band: number | undefined;
}

/**
 * The opponent's replies stored at `node`, at `pos`, `ply` moves into the
 * game, each walked on through the learner's answer: most played in the
 * band first, then in the stored order. `path` is the moves from the
 * set-up; `root`, the node at the set-up, where the best defence is marked.
 */
function repliesAt(
  walk: Walk,
  node: SetupNode,
  pos: Chess,
  ply: number,
  path: readonly Uci[],
  root: boolean,
): GuideReply[] {
  const share = bandShare(node, walk.band);
  return node.moves
    .map((move, order) => {
      const after = pos.clone();
      const { san } = playMove(after, move.uci)!;
      const through = [...path, move.uci];
      const reply = {
        id: through.join(' '),
        move: { uci: move.uci, san, ply: ply + 1 },
        share: share(move),
        cost: move.cost,
        best: root && move.then?.bestPlay !== undefined,
      };
      return { order, reply: { ...reply, ...answered(walk, move, after, ply + 1, through) } };
    })
    .sort((a, b) => (b.reply.share ?? -1) - (a.reply.share ?? -1) || a.order - b.order)
    .map(({ reply }) => reply);
}

/**
 * The rest of the row of `reply`, an opponent's move that led to `pos`,
 * `ply` moves into the game: the learner's answer, where the line goes on,
 * how the line ends, whether the answer sets up another trap, and the
 * replies after it.
 */
function answered(
  walk: Walk,
  reply: SetupMove,
  pos: Chess,
  ply: number,
  path: readonly Uci[],
): Pick<GuideReply, 'path' | 'answer' | 'next' | 'end' | 'setup' | 'replies'> {
  const ours = reply.then;
  const [move] = ours?.moves ?? [];
  if (!move) return { path, next: positionKey(pos), end: ours?.end ?? boardEnd(pos), replies: [] };
  const { san } = playMove(pos, move.uci)!;
  const next = positionKey(pos);
  const through = [...path, move.uci];
  const theirs = move.then;
  const replies = theirs ? repliesAt(walk, theirs, pos, ply + 1, through, false) : [];
  return {
    path: through,
    answer: { uci: move.uci, san, ply: ply + 1 },
    next,
    end: ours?.end ?? boardEnd(pos),
    setup: theirs?.moves.some(({ cost }) => cost !== undefined)
      ? walk.lesson.positions[next]?.setup
        ? 'stored'
        : 'derived'
      : undefined,
    replies,
  };
}

/** How the game stands at `pos`, where the board says it ended. */
const boardEnd = (pos: Chess): GuideEnd | undefined =>
  pos.isCheckmate() ? 'mate' : pos.isEnd() ? 'over' : undefined;

/**
 * Every set-up further down `guide`'s tree (nested set-ups), in the tree's
 * order: the learner's answers after which a reply is a mistake. The same
 * position reached by two lines is listed once.
 */
export function nestedSetups(guide: OpportunityGuide): readonly GuideReply[] {
  const found = new Map<PositionKey, GuideReply>();
  const visit = (replies: readonly GuideReply[]) => {
    for (const reply of replies) {
      if (reply.setup && !found.has(reply.next)) found.set(reply.next, reply);
      visit(reply.replies);
    }
  };
  visit(guide.replies);
  return [...found.values()];
}

/** Whether the likeliest line after `reply` (each most played reply in turn) ends in mate. */
export function matesAfter(reply: GuideReply): boolean {
  let at = reply;
  while (at.replies.length) at = at.replies[0];
  return at.end === 'mate';
}
