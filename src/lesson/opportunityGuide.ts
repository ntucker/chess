/**
 * An opened opportunity's guide (docs/plans/opportunity-guide.md, pieces 6
 * and 10), built one way from either source of lines (`guideOf`): those the
 * importer stored under one of a lesson's set-ups, read for the opponent's
 * band, each set-up further down from its own (`setupTree`), or those a
 * measure walked behind the board for a saved or found set-up
 * (`walkedLines`), as far as its lines lead to a trap (`ReplyRow.shown`). Every
 * opponent reply shows with its share; the learner's move after it is the
 * walk's, never picked by how often the learner's side plays it. A list row
 * reads only its outline (`outlineOf`), which skips building the tree.
 * Derived on demand; nothing stores it.
 */
import type { Chess } from 'chessops/chess';

import {
  gameResult,
  parsePosition,
  playLine,
  playMove,
  playUnchecked,
  positionKey,
  sanAt,
  shownMove,
} from '@/game/replay';

import type { OurTurn, TheirTurn } from '@/opportunity/lines';
import type { ReplySource } from '@/opportunity/walk';

import { cached } from './cache';
import type { ReachedCue } from './cue';
import {
  type AiWriter,
  isBestDefence,
  type Lesson,
  type Note,
  type PositionKey,
  type SetupNode,
  type Uci,
} from './lesson';
import {
  endsInMate,
  lessonOpportunities,
  opportunityRoutes,
  type RouteStep,
  type LessonOpportunities,
  type SetupOpportunity,
} from './opportunities';
import { withoutTrapAt } from './mistakes';
import { sameLine } from './openings';
import { estimatedBy, guideMove, lineKeys } from './select';
import { setupTree } from './setupTree';
import { bandShares, type CountedShare, playedOnce } from './share';
import type { TrapOdds } from './trapOdds';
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
type GuideEnd = 'mate' | 'won' | 'over';

/**
 * One of the opponent's replies in the guide, with its share of the games where
 * it is played, where counted, the learner's answer, and the replies after it.
 */
export interface GuideReply extends CountedShare {
  /** The moves from the set-up through this reply, which tell it from every other row of the tree. */
  readonly id: string;
  /** The moves from the set-up through this reply and the learner's answer, if any. */
  readonly path: readonly Uci[];
  readonly move: GuideMove;
  /** Whose replies `share` counts or estimates, where not the lesson's games (`ShareSources`). */
  readonly sharedBy?: ReplySource;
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

/**
 * What an opportunity list row reads of a set-up's guide (`guideOutline`):
 * the way in, the name and idea, the likeliest mistake and the set-ups
 * further down. A full guide is one too.
 */
export interface GuideOutline {
  /** The set-up: the position the learner's entering move leads to. */
  readonly key: PositionKey;
  /** The moves from the lesson's start to the set-up, the entering move last (the guide's walk). */
  readonly line: readonly Uci[];
  /** "Get there": the opponent's move before the entering move, with its share, where it has one. */
  readonly before?: GuideMove & CountedShare;
  readonly entering: GuideMove;
  /** What the set-up is called and why it works, where the importer wrote them (`SetupMeasure.name`, `SetupMeasure.idea`), and who named it where the idea doesn't say (`SetupMeasure.namedBy`). */
  readonly name?: string;
  readonly namedBy?: AiWriter;
  readonly idea?: Note;
  /** The list row's cause and effect: the likeliest mistake at the set-up. None where it sets no trap. */
  readonly cause?: GuideCause;
  /**
   * Every set-up further down the tree (nested set-ups), at any depth, in the
   * tree's order: the positions after each answer that sets up another trap,
   * each once.
   */
  readonly nested: readonly PositionKey[];
  /** Every line that traps rests on one move a person played in one of their games, who may not repeat it (`trapOnce`, `Setup.trappedOnce`). */
  readonly once?: true;
}

/** A set-up's guide: how the lesson gets there, then the opponent's replies there. */
export interface OpportunityGuide extends GuideOutline {
  /** The position the entering move is played in. */
  readonly enteringAt: PositionKey;
  /** The opponent's replies at the set-up, most played in the band first. */
  readonly replies: readonly GuideReply[];
}

/** What an outline's likeliest mistake shows of its row. */
type CauseReply = Pick<GuideReply, 'move' | 'share' | 'ofGames' | 'answer'>;

/** The likeliest mistake at a set-up, whether its likeliest line mates, and how many other mistakes there are. */
export interface GuideCause {
  readonly reply: CauseReply;
  readonly mates: boolean;
  readonly more: number;
}

/**
 * The opponent's replies at one position of a set-up's lines, each share
 * already read for one rating band or source: what `guideOf` builds a guide
 * from, whether the lines are a lesson's (`bandLines`), a measure's
 * (`walkedLines`) or a saved set-up's (src/opportunity/saved.ts).
 */
export type GuideLines = readonly GuideLine[];

/**
 * One of the opponent's replies on a set-up's lines, with its share of the
 * games where it is played, where counted, and the learner's answer to it.
 */
export interface GuideLine extends CountedShare {
  readonly uci: Uci;
  /** `share` is an estimate, standing in where too few games reach the position to count it. */
  readonly estimated?: true;
  /** What it gives away, where it is a mistake. */
  readonly cost?: number;
  /** The set-up's best defence: at the set-up only. */
  readonly best?: true;
  /** The learner's move after it, where the line goes on. */
  readonly answer?: Uci;
  /**
   * The learner has a forced mate or another concrete advantage after it,
   * which `answer` takes. Absent: the board tells (mate, the game over), else
   * the line stays open.
   */
  readonly end?: Exclude<GuideEnd, 'over'>;
  /** The replies after `answer`. */
  readonly then?: GuideLines;
}

/** Whose replies a guide's lines count, where not the lesson's games, and whose estimate stands in for them (`GuideLine.estimated`). */
interface ShareSources {
  readonly counted?: ReplySource;
  readonly estimated?: ReplySource;
}

/** What a guide is called: its set-up's name, like "Pin that backfires", else its entering move, "5…Bc5". */
export const guideName = ({ name, entering }: Pick<GuideOutline, 'name' | 'entering'>) =>
  name ?? shownMove(entering.san, entering.ply);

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
  const held = opened && (opened.key === before || opened.nested.includes(before));
  return held ? undefined : opportunityGuide(lesson, before, band);
}

/**
 * The guide of `lesson`'s set-up at `key` in `band` (an index into its
 * rating bands, none where it has no counts), or none where the set-up
 * stores no lines, or the guide's moves from the lesson's start don't reach
 * it as a set-up (`lessonOpportunities`, in no band). Worked out once per
 * lesson, set-up and band.
 */
export function opportunityGuide(
  lesson: Lesson,
  key: PositionKey,
  band: number | undefined,
): OpportunityGuide | undefined {
  return cached(guides, lesson, `${key} ${band}`, () => fromSetup(lesson, key, band, guideOf));
}

/**
 * The outline of `lesson`'s set-up's guide (`opportunityGuide`), what its
 * list row shows, without building the tree: a big lesson lists dozens of
 * set-ups. Worked out once per lesson, set-up and band, but for a row whose
 * `line` there, the board's own, takes the moves in another order than the
 * guide's: its outline tells that line.
 */
export function guideOutline(
  lesson: Lesson,
  key: PositionKey,
  band: number | undefined,
  line?: readonly Uci[],
): GuideOutline | undefined {
  const usual = cached(outlines, lesson, `${key} ${band}`, () =>
    fromSetup(lesson, key, band, outlineOf),
  );
  if (!usual || !line || sameLine(usual.line, line)) return usual;
  // The replies are numbered on from the line: after as many moves only the way in is another,
  // and reading them all again for each row of a big lesson takes long.
  return usual.line.length === line.length
    ? { ...usual, ...wayIn(lesson.start, line, beforeShare(lesson, line, band)).way }
    : fromSetup(lesson, key, band, outlineOf, line);
}

const guides = new WeakMap<Lesson, Map<string, OpportunityGuide | undefined>>();
const outlines = new WeakMap<Lesson, Map<string, GuideOutline | undefined>>();
const rowPreviews = new WeakMap<OpportunityGuide, Map<string, GuideRowPreview>>();

/**
 * `build` (`guideOf` or `outlineOf`) run on `lesson`'s set-up at `key`, read
 * in `band`, with the set-up's name and idea (see `opportunityGuide`), reached
 * by the guide's moves unless by `given`.
 */
function fromSetup<Built extends GuideOutline>(
  lesson: Lesson,
  key: PositionKey,
  band: number | undefined,
  build: (...from: Parameters<typeof guideOf>) => Built,
  given?: readonly Uci[],
): Built | undefined {
  const setup = lesson.positions[key]?.setup;
  const lines = setupTree(lesson, key);
  if (!setup || !lines) return undefined;
  const rowIn = (band: number | undefined) =>
    lessonOpportunities(lesson, band, []).setups.find((row) => row.key === key);
  // The line in is its list row's; one that traps too little in the band to be listed still has a guide.
  const line = given ?? (rowIn(band) ?? rowIn(undefined))?.line;
  if (!line) return undefined;
  const defence = lines.moves.find(isBestDefence)?.uci;
  const played = withDefence(bandLines(lines, band), defence);
  return {
    ...build(lesson.start, line, played, beforeShare(lesson, line, band), {
      estimated: estimatedBy(lesson, band),
    }),
    name: setup.name,
    namedBy: setup.namedBy,
    idea: setup.idea,
    ...(trapOnce(played) && { once: true }),
  };
}

/** Whether every line of `lesson`'s set-up at `key` that traps in `band` goes through one move a person played once (`trapOnce`). */
export function trappedOnce(lesson: Lesson, key: PositionKey, band: number | undefined): boolean {
  const lines = setupTree(lesson, key);
  return !!lines && !!trapOnce(bandLines(lines, band));
}

/** The share in `band` of the opponent's move before `line`'s last (the entering move): none where the lesson lacks it. */
function beforeShare(lesson: Lesson, line: readonly Uci[], band: number | undefined) {
  if (line.length < 2) return undefined;
  const at = positionKey(playUnchecked(parsePosition(lesson.start)!, ...line.slice(0, -2)));
  const move = guideMove(lesson, at, line[line.length - 2]);
  return move && bandShares(lesson.positions[at], band)(move);
}

/** Whether `lines`, the opponent's replies at a position, hold a mistake: a set-up's do. */
export const holdsMistake = (lines: GuideLines) => lines.some(({ cost }) => cost !== undefined);

/**
 * A lesson's set-up's lines (`setupTree`: its stored lines, each nested
 * set-up's own below it) read in `band`: each reply's share there
 * (`bandShares`).
 */
export function bandLines(node: SetupNode, band: number | undefined): GuideLines {
  const share = bandShares(node, band);
  return node.moves.map((move) => {
    const ours = move.then;
    const [answer] = ours?.moves ?? [];
    return {
      uci: move.uci,
      ...share(move),
      cost: move.cost,
      answer: answer?.uci,
      end: ours?.end,
      then: answer?.then && bandLines(answer.then, band),
    };
  });
}

/**
 * A measure's walked lines (`Setup.lines`, `WalkedLines`) with their one
 * source's shares: where the walk still waits on answers (`pending`), the
 * lines stop. `defence`, the set-up's best defence, is marked (`withDefence`).
 */
export const walkedLines = (turn: TheirTurn, defence?: Uci): GuideLines =>
  withDefence(theirLines(turn), defence);

/** `lines` with `defence`, the set-up's best defence, marked, or added without lines where they don't play it. */
function withDefence(lines: GuideLines, defence: Uci | undefined): GuideLines {
  if (defence === undefined) return lines;
  const marked = lines.map((line) =>
    line.uci === defence ? { ...line, best: true as const } : line,
  );
  return lines.some(({ uci }) => uci === defence)
    ? marked
    : [...marked, { uci: defence, best: true }];
}

const theirLines = (turn: TheirTurn): GuideLines =>
  'replies' in turn
    ? turn.replies.map(({ uci, share, ofGames, estimated, cost, then }) => ({
        uci,
        share,
        ofGames,
        estimated,
        cost,
        ...ourLine(then),
      }))
    : [];

/** The learner's turn `turn` as the rest of the reply's line: its answer, how it ends, the replies after. */
function ourLine(turn: OurTurn): Pick<GuideLine, 'answer' | 'end' | 'then'> {
  const end =
    'end' in turn && (turn.end.kind === 'mate' || turn.end.kind === 'won')
      ? turn.end.kind
      : undefined;
  return {
    answer: turn.uci,
    end,
    then: 'then' in turn ? theirLines(turn.then) : undefined,
  };
}

/**
 * The guide of the set-up `line` (moves from `start`, the learner's entering
 * move last) enters, from its `lines`; `before` is the share of the
 * opponent's move before the entering move, where known, and `sources` whose
 * the lines' shares are. The replies at each position go most played first,
 * then in the order given (`replyRows`).
 */
export function guideOf(
  start: string,
  line: readonly Uci[],
  lines: GuideLines,
  before?: CountedShare,
  sources: ShareSources = {},
): OpportunityGuide {
  const { pos, enteringAt, way } = wayIn(start, line, before);
  const rows = replyRows(lines, () => pos);
  const replies = rows.map((row) => replyOf(row, pos.clone(), line.length, [], sources));
  return {
    ...way,
    enteringAt,
    replies,
    ...readRows(rows, (at) => replies[at]),
  };
}

/**
 * `guideOf(start, line, lines, before)`'s outline, without its tree: of the
 * rows it reads (`replyRows`), it plays out only the likeliest mistake's
 * moves, and asks the board only how a line ends where nothing else decides
 * whether a row shows, and the position of each nested set-up.
 */
export function outlineOf(
  start: string,
  line: readonly Uci[],
  lines: GuideLines,
  before?: CountedShare,
): GuideOutline {
  const { pos, way } = wayIn(start, line, before);
  const rows = replyRows(lines, () => pos);
  return {
    ...way,
    ...readRows(rows, (at) => {
      const reply = rows[at].line;
      const { move, answer } = rowMoves(reply, pos.clone(), line.length);
      return { move, share: reply.share, ofGames: reply.ofGames, answer };
    }),
  };
}

/**
 * Whether every line of `lines`, a lesson's, that traps goes through one move
 * a person played once; `undefined` where none that is played traps. A line
 * traps where it ends in the learner's favor, as its Trapped share counts them:
 * not at a mistake whose line stays open. Example: they were there twice and
 * fell for it once, so only that game says they do.
 */
export function trapOnce(lines: GuideLines): boolean | undefined {
  let found: boolean | undefined;
  for (const line of lines) {
    if (!line.share) continue;
    const below = line.end ? false : line.then && trapOnce(line.then);
    if (below === undefined) continue;
    // Two ways into a trap are two games.
    if (found !== undefined) return false;
    found = below || playedOnce(line);
  }
  return found;
}

/** The way into the set-up `line` enters from `start`, the position the entering move is played in, and the set-up's (`pos`). */
function wayIn(start: string, line: readonly Uci[], before: CountedShare | undefined) {
  // The entering move is the learner's, so the move before it is the opponent's: only
  // those two show, so the moves before them are played unchecked.
  const shown = line.slice(-2);
  const played = line.length - shown.length;
  const pos = playUnchecked(parsePosition(start)!, ...line.slice(0, played));
  // The key before each shown move and the move's SAN; `pos` ends at the set-up.
  const steps = [...playLine(shown, pos)].map(({ key, move }) => ({ key, san: move?.san }));
  const moveAt = (n: number): GuideMove => ({
    uci: shown[n],
    san: steps[n + 1].san!,
    ply: played + n + 1,
  });
  return {
    pos,
    enteringAt: steps[shown.length - 1].key,
    way: {
      key: steps[shown.length].key,
      line,
      before:
        line.length >= 2
          ? { ...moveAt(0), share: before?.share, ofGames: before?.ofGames }
          : undefined,
      entering: moveAt(shown.length - 1),
    },
  };
}

/**
 * One of the opponent's replies on a set-up's lines, as both a guide and its
 * outline read it: which rows show and how lines end are decided here alone,
 * each the first time it is asked, so an outline asks the board little.
 */
interface ReplyRow {
  readonly line: GuideLine;
  /** The board after the reply and the learner's answer, if any. */
  readonly answered: () => Chess;
  /** How the line ends here, where it ends in the learner's favor or the game is over. */
  readonly end: () => GuideEnd | undefined;
  /** The replies after the learner's answer, most played first. */
  readonly replies: () => readonly ReplyRow[];
  /**
   * The replies the guide shows after the answer: all of them where one leads
   * to a trap, so the learner sees the alternatives on a trap's line; none
   * where none does, so the line ends there. Example: under the anti-London's
   * 4…Be4, 5.Bxe4 Nxe4 ends, since no reply after it leads to a mistake,
   * while after 5.Nf3 e6 every reply stays, since 6.c3 does.
   */
  readonly shown: () => readonly ReplyRow[];
  /** It is a mistake, its line ends in the learner's favor, or a reply after it shows. */
  readonly leadsToTrap: () => boolean;
}

/** `lines`, the opponent's replies at `at()`, most played first, then in the order given. */
function replyRows(lines: GuideLines, at: () => Chess): ReplyRow[] {
  return lines
    .map((line, order) => ({ order, line }))
    .sort((a, b) => (b.line.share ?? -1) - (a.line.share ?? -1) || a.order - b.order)
    .map(({ line }) => {
      const answered = once(() =>
        playUnchecked(at().clone(), line.uci, ...(line.answer === undefined ? [] : [line.answer])),
      );
      const end = once(() => {
        if (line.end) return line.end;
        const ended = boardEnd(answered());
        // The learner to move: a board that ended in mate ended against the learner, no end of the guide's.
        return line.answer === undefined && ended === 'mate' ? undefined : ended;
      });
      const replies = once(() =>
        line.answer !== undefined && line.then ? replyRows(line.then, answered) : [],
      );
      const shown = once(() => (replies().some((reply) => reply.leadsToTrap()) ? replies() : []));
      // Cheapest first, the board last: only the board's mate counts, a stored end being mate or won.
      const leadsToTrap = once(
        () =>
          line.cost !== undefined ||
          line.end !== undefined ||
          shown().length > 0 ||
          end() === 'mate',
      );
      return { line, answered, end, replies, shown, leadsToTrap };
    });
}

/**
 * A set-up's likeliest mistake among its `rows`, shown as `show` makes the
 * row at its index, and the set-ups further down: what a guide and its
 * outline share.
 */
function readRows(
  rows: readonly ReplyRow[],
  show: (at: number) => CauseReply,
): Pick<GuideOutline, 'cause' | 'nested'> {
  const mistakes = rows.flatMap((row, at) => (row.line.cost === undefined ? [] : [at]));
  const [likeliest] = mistakes;
  return {
    cause:
      likeliest === undefined
        ? undefined
        : {
            reply: show(likeliest),
            mates: matesAfter(rows[likeliest]),
            more: mistakes.length - 1,
          },
    nested: nestedSetups(rows),
  };
}

/** Whether the likeliest line after `row`, its most played shown reply each time, ends in mate. */
function matesAfter(row: ReplyRow): boolean {
  let at = row;
  for (let next = at.shown(); next.length; next = at.shown()) at = next[0];
  return at.end() === 'mate';
}

/**
 * The positions under `rows` whose answer sets up another trap, each once,
 * in the tree's order. Every row is walked, shown or not: a row that sets
 * up a trap always shows, since the mistake after it leads to a trap, so it
 * does too, and so does each row above it.
 */
function nestedSetups(rows: readonly ReplyRow[]): GuideOutline['nested'] {
  const found = new Set<PositionKey>();
  const visit = (under: readonly ReplyRow[]) => {
    for (const row of under) {
      if (setsUp(row.line)) found.add(positionKey(row.answered()));
      visit(row.replies());
    }
  };
  visit(rows);
  return [...found];
}

/** Whether the learner's answer in `line` sets up another trap: a reply after it is a mistake. */
const setsUp = ({ answer, then }: GuideLine) =>
  answer !== undefined && then !== undefined && holdsMistake(then);

/** `make()`, made the first time it is asked for. */
function once<T>(make: () => T): () => T {
  let made: { value: T } | undefined;
  return () => (made ??= { value: make() }).value;
}

/**
 * `line`'s reply played at `pos`, `ply` moves into the game, the key of the
 * position after it, and the learner's answer, if any. Plays on `pos`.
 */
function rowMoves(line: GuideLine, pos: Chess, ply: number) {
  const played = (uci: Uci, at: number): GuideMove => ({
    uci,
    san: playMove(pos, uci)!.san,
    ply: at,
  });
  const move = played(line.uci, ply + 1);
  const after = positionKey(pos);
  const answer = line.answer === undefined ? undefined : played(line.answer, ply + 2);
  return { move, after, answer };
}

/** `row`, a reply played at `pos` (`ply` moves into the game), as a row of the tree. Plays on `pos`. */
function replyOf(
  row: ReplyRow,
  pos: Chess,
  ply: number,
  path: readonly Uci[],
  sources: ShareSources,
): GuideReply {
  const { line } = row;
  const { move, after, answer } = rowMoves(line, pos, ply);
  const through = [...path, line.uci, ...(answer ? [answer.uci] : [])];
  return {
    id: [...path, line.uci].join(' '),
    path: through,
    move,
    share: line.share,
    ofGames: line.ofGames,
    sharedBy: line.estimated ? sources.estimated : sources.counted,
    cost: line.cost,
    best: !!line.best,
    after,
    ...(answer && { answer }),
    next: answer ? positionKey(pos) : after,
    end: row.end(),
    setsUp: setsUp(line),
    replies: row.shown().map((reply) => replyOf(reply, pos.clone(), ply + 2, through, sources)),
  };
}

/** How the game stands at `pos`, where it is over (`gameResult`, which sees the fifty-move rule). */
function boardEnd(pos: Chess): GuideEnd | undefined {
  const result = gameResult(pos, 1);
  return result && (result.reason === 'checkmate' ? 'mate' : 'over');
}

/** "Get there" (none), then every reply of `guide` at any depth: each row its tree shows. */
export function guideRows(guide: OpportunityGuide): (GuideReply | undefined)[] {
  const below = (replies: readonly GuideReply[]): GuideReply[] =>
    replies.flatMap((reply) => [reply, ...below(reply.replies)]);
  return [undefined, ...below(guide.replies)];
}

/** The rows of the likeliest line from `reply`: it, then each most played reply in turn, to the line's end. */
export function likeliestLine(reply: GuideReply): GuideReply[] {
  const rows = [reply];
  for (let at = reply; at.replies.length;) rows.push((at = at.replies[0]));
  return rows;
}

/**
 * What a move at the board's position does in an opportunity's trap, for
 * the candidate list: either side's move on the way to a set-up leads there
 * (`RouteStep`) and the learner's entering move sets it up, each with how
 * often the opponent then falls into a trap (`withOdds`); each of the
 * opponent's replies has its cost where it is a mistake, mates where the
 * learner's answer does, is the best defence, or none, and the learner's
 * answer after it; the learner's answer after a reply punishes it where it
 * was a mistake, and mates where it does.
 */
export type TrapStep =
  // With how often the opponent falls into a trap once the move is played (`withOdds`), where
  // the band counts it.
  | (RouteStep & { readonly odds?: TrapOdds })
  | {
      readonly kind: 'reply';
      /** Every reply its guide has at the position, this one too, their shares counted together. */
      readonly among: readonly SharedReply[];
      readonly cost?: number;
      readonly mates: boolean;
      readonly best: boolean;
      readonly answer?: GuideMove;
    }
  | { readonly kind: 'answer'; readonly punishes?: GuideMove; readonly mates: boolean };

/** One of the opponent's replies with its share, where counted. */
export type SharedReply = Pick<GuideReply, 'move' | 'share' | 'ofGames' | 'sharedBy'>;

/** Whether `step`'s move leads to a trap or sets one, so what follows can be counted (`withOdds`). */
export const isWayToTrap = (step: TrapStep): step is Extract<TrapStep, RouteStep> =>
  step.kind === 'leads' || step.kind === 'enters';

/** The opponent's reply, where the trap counts it as a mistake. */
export const isCountedMistake = (
  step: TrapStep | undefined,
): step is Extract<TrapStep, { kind: 'reply' }> & { readonly cost: number } =>
  step?.kind === 'reply' && step.cost !== undefined;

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
  readonly steps: ReadonlyMap<Uci, TrapStep>;
}

/**
 * Where the board is in `guide`, `keys` its line's positions from the start
 * to the one it shows. Playing on reveals the guide a step at a time, as the
 * book does. Example: under the Stafford's 5.d3 Bc5, after 6.Bg5 the 6.Bg5
 * row is being played, its branch still folded, and 6...Nxe4 punishes it;
 * after 6...Nxe4 the branch opens, and 7.Bxd8 is a mistake 7...Bxf2+ mates
 * after. Its lines end where they reach `cleared`, a set-up another guide
 * found no trap in, and an answer into it keeps none.
 */
export function guidePlace(
  guide: OpportunityGuide,
  keys: readonly PositionKey[],
  cleared?: PositionKey,
): GuidePlace {
  const here = keys.at(-1);
  const line = new Set(keys);
  const reached = new Set<string>();
  const playing = new Set<string>();
  const steps = new Map<Uci, TrapStep>();
  // Two branches can reach the board's position with different steps from it:
  // the first the walk meets wins (depth first, each row's replies likeliest first).
  const keepFirst = (uci: Uci, value: TrapStep) => {
    if (!steps.has(uci)) steps.set(uci, value);
  };
  const replyStep = (rows: readonly GuideReply[]) => {
    for (const { move, cost, end, best, answer } of rows) {
      const mates = end === 'mate';
      keepFirst(move.uci, { kind: 'reply', among: rows, cost, mates, best, answer });
    }
  };
  if (here === guide.enteringAt && guide.cause) {
    keepFirst(guide.entering.uci, { kind: 'enters', to: guide.key });
  }
  if (here === guide.key) replyStep(guide.replies);
  const visit = (rows: readonly GuideReply[]): boolean => {
    let any = false;
    for (const reply of rows) {
      const { after, next, answer } = reply;
      if (here === after || here === next) playing.add(reply.id);
      if (answer && here === after) {
        const punishes = reply.cost === undefined ? undefined : reply.move;
        // With no trap set, an answer has none to keep.
        if (punishes || (guide.cause && next !== cleared))
          keepFirst(answer.uci, { kind: 'answer', punishes, mates: reply.end === 'mate' });
      }
      const replies = next === cleared ? [] : reply.replies;
      if (answer && here === next) replyStep(replies);
      // Every row under it is visited, since two branches can reach one position.
      const under = visit(replies);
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

/** Where the candidate list's steps come from, besides an opened guide (`opportunitySteps`). */
export interface StepSources {
  /**
   * The lesson whose set-ups and marked mistakes are its own opportunities, as
   * the person played against plays it if there is one (`personLesson`).
   */
  readonly lesson: Lesson;
  /** The opponent's band in its counts, which its set-ups' trees are read in. */
  readonly band: number | undefined;
  /** The learner's saved set-ups' guides, then the set-up estimate's (`savedGuide`). */
  readonly guides: readonly OpportunityGuide[];
}

/**
 * `sources` while `opened` is open, which speaks for its set-up: another
 * guide of it is left out, since a measured one can differ from its
 * estimate's, and where `opened` found no trap (`cause`) the lesson has none there.
 */
export const sourcesBeside = (
  { lesson, band, guides }: StepSources,
  { key, cause }: OpportunityGuide,
): StepSources => ({
  lesson: cause ? lesson : withoutTrapAt(lesson, key),
  band,
  guides: guides.filter((guide) => guide.key !== key),
});

/**
 * What each move at the board's position, either side's, does for the
 * opportunities the board is on the way to or inside (`TrapStep`), `keys`
 * the line's positions from the start to the board's. A move with several
 * keeps the first of: its step in `first` (an opened guide's, the trap the
 * learner chose); the way into `opened` itself, whose set-up the sources
 * leave to it (`sourcesBeside`); a mistake or an answer in the tree of a
 * set-up the line went through, the lesson's own (`opportunityGuide`) before
 * the saved and found, each deepest first; the punishing reply at `cue`, the
 * lesson's marked mistake just played; a route of the lesson's
 * (`opportunityRoutes`); the way into a saved or found set-up, the nearest
 * first. Example: in the Stafford after 4.Nxc6, 4...dxc6
 * leads to "Pin that backfires"; after 5.d3, 5...Bc5 sets the trap;
 * there 6.Bg5 is the mistake, and after it 6...Nxe4 punishes it.
 */
export function opportunitySteps(
  { lesson, band, guides }: StepSources,
  keys: readonly PositionKey[],
  cue: Pick<ReachedCue, 'before' | 'key' | 'line' | 'ply'> | undefined,
  first: ReadonlyMap<Uci, TrapStep> = new Map(),
  opened?: OpportunityGuide,
): ReadonlyMap<Uci, TrapStep> {
  const here = keys.at(-1)!;
  const steps = new Map(first);
  const keep = (uci: Uci, step: TrapStep) => {
    if (!steps.has(uci)) steps.set(uci, step);
  };
  const deepest = (key: PositionKey) => keys.lastIndexOf(key);
  const passed = (from: readonly OpportunityGuide[]) =>
    from.filter(({ key }) => deepest(key) >= 0).sort((a, b) => deepest(b.key) - deepest(a.key));
  const lessonTrees = [...new Set(keys)]
    .filter((key) => lesson.positions[key]?.setup)
    .flatMap((key) => opportunityGuide(lesson, key, band) ?? []);
  // The move here on the way into each of `from`'s set-ups whose line passes
  // here, by its last pass where it repeats a position, the nearest set-up
  // first, so a move that enters one isn't named for a farther one.
  const keepWaysIn = (from: readonly OpportunityGuide[]) =>
    from
      .filter(({ cause }) => cause)
      .flatMap((guide) => {
        const at = routeKeys(guide).lastIndexOf(here);
        const left = guide.line.length - at;
        return at >= 0 && left > 0 ? [{ guide, at, left }] : [];
      })
      .sort((a, b) => a.left - b.left)
      .forEach(({ guide, at, left }) =>
        keep(
          guide.line[at],
          left === 1
            ? { kind: 'enters', to: guide.key }
            : // Two left: the opponent's move, then the learner's that enters.
              { kind: 'leads', to: guide.key, name: guide.name, ...(left === 2 && { next: true }) },
        ),
      );
  keepWaysIn(opened ? [opened] : []);
  const cleared = opened && !opened.cause ? opened.key : undefined;
  // An unopened set-up's tree names only its mistakes and their answers: its
  // other replies say no more than the guide's own rows.
  for (const guide of [...passed(lessonTrees), ...passed(guides)]) {
    for (const [uci, step] of guidePlace(guide, keys, cleared).steps)
      if (step.kind === 'answer' || isCountedMistake(step)) keep(uci, step);
  }
  if (cue?.key === here) {
    const [mistake, reply] = cue.line;
    keep(reply, {
      kind: 'answer',
      punishes: { uci: mistake, san: sanAt(cue.before, mistake), ply: cue.ply },
      mates: endsInMate(cue.before, cue.line),
    });
  }
  for (const [uci, step] of opportunityRoutes(lesson).get(here) ?? []) keep(uci, step);
  keepWaysIn(guides);
  return steps;
}

/**
 * `steps`, what each move at the board does in a trap (`opportunitySteps`),
 * with how often the opponent falls into any of the lesson's traps after each
 * that leads to or sets one, and by which moves (`trapOdds`). A way the lesson's guide doesn't walk (to a saved or
 * found set-up off it) gets none, and one told its odds in another lesson before keeps them.
 */
export function withOdds(
  steps: ReadonlyMap<Uci, TrapStep>,
  { traps, odds }: LessonOpportunities['ahead'],
): ReadonlyMap<Uci, TrapStep> {
  if (!odds.size) return steps;
  const told = new Map(steps);
  for (const [uci, step] of steps) {
    const after = isWayToTrap(step) && !step.odds && traps.has(step.to) && odds.get(uci);
    if (after) told.set(uci, { ...step, odds: after });
  }
  return told;
}

/** The key of each position on `guide`'s line from the start, worked out once per guide. */
export const routeKeys = (guide: GuideOutline): readonly PositionKey[] =>
  cached(guideLineKeys, guide, '', () => lineKeys(guide.line));
const guideLineKeys = new WeakMap<GuideOutline, Map<string, readonly PositionKey[]>>();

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
    // A reply to the set-up itself (the first move after `guide.line`) is drawn
    // just before the entering move, whose arrow shows its piece's way to the
    // set-up; a deeper row's board has moved on from the pieces the idea names.
    ...(row?.move.ply === guide.line.length + 1 &&
      guide.idea?.ideas && { ideas: guide.idea.ideas }),
  };
}

/**
 * `guide`'s set-up as the list measures it in `band`: from `board` (the
 * moves from the start) while the board is on the way there, by any order of
 * moves, else from just before the entering move, where the learner reaches
 * it, so its numbers stay once the board goes into its lines. None where the
 * list has no row for it.
 */
export function guideSetup(
  lesson: Lesson,
  band: number | undefined,
  board: readonly Uci[],
  { key, line }: OpportunityGuide,
): SetupOpportunity | undefined {
  const listFrom = (moves: readonly Uci[]) => lessonOpportunities(lesson, band, moves);
  // Not only at the set-up: its lines can lead back to it, by checks that repeat.
  const here = lineKeys(board).includes(key) ? undefined : listFrom(board);
  const list = here?.ahead.traps.has(key) ? here : listFrom(line.slice(0, -1));
  return list.setups.find((setup) => setup.key === key);
}
