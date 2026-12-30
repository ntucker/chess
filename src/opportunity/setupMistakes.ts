/**
 * The likely mistakes at a position where the erring side moves: what makes a
 * position one of the punishing side's moves enters a set-up. A run judges
 * them one way throughout: by sketches alone (`sketchedMistakes`), or
 * confirmed by full searches (`confirmedMistakes`).
 */
import { listedLoss, MISTAKE_LOSS, moveLoss } from '@/analysis/quality';
import type { Analysis } from '@/evaluation/evaluation';
import type { Color } from '@/game/replay';
import type { Uci } from '@/lesson/lesson';
import type { CountedShare } from '@/lesson/share';

import { fullAnalysis } from './payoff';
import type { SetupContext } from './setupSearches';
import { legalChild, type Node, punishingLoss, repliesAt, resultAt } from './walk';

/**
 * A likely mistake at a set-up: the erring side's reply, its share of the
 * band's games, or a person's (`ofGames`), or the part of Maia's estimate that
 * counts for a mistake (`Replies.mistakesMade`), and what it gives away.
 */
export interface SetupMistake extends CountedShare {
  readonly uci: Uci;
  readonly share: number;
  /** `share` is an estimate standing in for the source's counts (`Replies.estimated`). */
  readonly estimated?: true;
  readonly cost: number;
}

/**
 * The likely mistakes at `node`, most played first: the replies over the
 * share floor that give away `MISTAKE_LOSS` or more. Undefined while an
 * answer is missing, which it asks for. `games` bounds the games reaching the
 * position: the walk's (`Walk.gamesAt`), or a payoff line's own along the
 * line, so a line past a thin position asks only Maia (`repliesAt`). What a
 * reply gives away is worked out once a run for each position; its share is
 * read each time, since Maia's depends on the moves that led to `node`.
 */
export type MistakesAt = (
  node: Node,
  games: number | undefined,
) => readonly SetupMistake[] | undefined;

/**
 * The loss by sketches that sends a reply on to a full search to confirm a
 * mistake: under `MISTAKE_LOSS`, since a sketch misjudges by a few points
 * (6.Qa4 Bd6 7.Bg3 Ne4 8.Ba6 O-O: under 10 by the sketch, 16.6 by the full search).
 */
const SCREEN_LOSS = 0.7 * MISTAKE_LOSS;

/**
 * The mistakes by the sketches' word. It keeps the loss it reads, so a reply
 * the position's own lines don't list is read from a sketch after it.
 */
export const sketchedMistakes = (context: SetupContext): MistakesAt =>
  likelyMistakes(
    context,
    ({ uci, next, before, mover }) =>
      listedLoss(before, uci, mover)?.loss ??
      lossAfter(before, context.sketch(next), uci, mover) ??
      'pending',
  );

/**
 * The mistakes screened with sketches and confirmed with full searches. A
 * search's own lines settle a reply they list, so only the replies they
 * don't list need a search of their own; and one ranked below a listed
 * mistake is a mistake too (`leastLoss`).
 */
export const confirmedMistakes = (context: SetupContext): MistakesAt =>
  likelyMistakes(context, ({ node, uci, next, before, mover }) => {
    const screened =
      leastLoss(before, uci, mover) ?? lossAfter(before, context.sketch(next), uci, mover);
    if (screened === undefined) return 'pending';
    if (screened < SCREEN_LOSS) return undefined;
    const final = fullAnalysis(node, context);
    if (!final) return 'pending';
    const confirmed = punishingLoss(node, final, uci, { ...context, side: mover });
    return confirmed === 'pending' ? confirmed : confirmed?.loss;
  });

/** A reply to judge: the erring side's (`mover`) `uci` at `node`, sketched as `before`, and the position after it. */
interface Judged {
  readonly node: Node;
  readonly uci: Uci;
  readonly next: Node;
  readonly before: Analysis;
  readonly mover: Color;
}

/**
 * `MistakesAt` by what `lossOf` says each reply gives away: undefined where
 * it is no mistake, `'pending'` while an answer is missing. Each reply is
 * judged to its end before the next, which sets the order of the requests.
 */
function likelyMistakes(
  context: SetupContext,
  lossOf: (reply: Judged) => number | 'pending' | undefined,
): MistakesAt {
  const known = new Map<string, ReturnType<typeof lossOf>>();
  const costOf = (node: Node, uci: Uci, before: Analysis) => {
    const id = `${node.key} ${uci}`;
    if (!known.has(id)) {
      const next = legalChild(node, uci, 0);
      known.set(
        id,
        resultAt(next) ? undefined : lossOf({ node, uci, next, before, mover: node.pos.turn }),
      );
    }
    return known.get(id);
  };
  return (node, games) => {
    const replies = repliesAt(node, games, context);
    const before = context.sketch(node);
    if (!replies || !before) return undefined;
    const { ofGames, estimated, mistakesMade = 1 } = replies;
    const found: SetupMistake[] = [];
    let pending = false;
    for (const [uci, share] of Object.entries(replies.shares)) {
      if (share < context.limits.shareFloor) continue;
      const cost = costOf(node, uci, before);
      if (cost === 'pending') pending = true;
      else if (cost !== undefined && cost >= MISTAKE_LOSS)
        found.push({
          uci,
          share: share * mistakesMade,
          ofGames,
          ...(estimated && { estimated }),
          cost,
        });
    }
    return pending ? undefined : found.sort((a, b) => b.share - a.share);
  };
}

/**
 * What `uci` gives away at the least by `before`'s lines alone, where they
 * settle it: the line's own loss where they list it, else the last listed
 * move's loss when that already passes the screen, since Stockfish ranks an
 * unlisted move lower.
 */
function leastLoss(before: Analysis, uci: Uci, mover: Color): number | undefined {
  const own = listedLoss(before, uci, mover);
  if (own) return own.loss;
  const last = before.lines.at(-1)?.uci;
  const lowest = last && listedLoss(before, last, mover);
  return lowest && lowest.loss >= SCREEN_LOSS ? lowest.loss : undefined;
}

const lossAfter = (before: Analysis, after: Analysis | undefined, uci: Uci, mover: Color) =>
  after && moveLoss(before, after, uci, mover)?.loss;
