/**
 * Which share of the games (how often a move is played) each row of a
 * candidate list shows, whose games it counts, and so whether to ask for more
 * (`asksShares`). A row can have a share of its own, the guide's count or one
 * asked for live, and an opened guide's reply the one its guide counts.
 */
import { sourceShares } from '@/opportunity/saved';
import type { LiveShares, ReplySource } from '@/opportunity/walk';

import { shownRows } from './guidance';
import type { ListProps } from './guideList';
import type { Uci } from './lesson';
import type { TrapStep } from './opportunityGuide';
import type { Candidate } from './select';

/** A row as the list shows it, with its share. */
interface SharedRow {
  readonly candidate: Candidate;
  /** None where the row has none, or its own has no other to compare it with. */
  readonly share: number | undefined;
  /** Whose games it counts, on the first row of each source: on every row it would repeat to screen readers. */
  readonly shareTip: string | undefined;
}

/**
 * The rows a list shows (`shownRows`), each with its share, and the source
 * the list's heading names (`headingTip`): the first own share's, passing
 * over a trap reply's, whose row says its own; else the first share's.
 * `live` are the shares asked for, `shareTip` says whose games the guide
 * counts, and `replyShareTip` whose an opened guide's replies do where not
 * the lesson's.
 */
export function rowShares({
  live,
  steps,
  shareTip,
  replyShareTip = shareTip,
  ...list
}: Parameters<typeof shownRows>[0] &
  Pick<ListProps, 'steps' | 'shareTip'> & {
    readonly live?: LiveShares;
    readonly replyShareTip?: string;
  }): { readonly rows: readonly SharedRow[]; readonly headingTip: string | undefined } {
  const rows = shownRows(list);
  // The list's candidates, whose shares are of the games at the position.
  const guided = list.candidates.length + (list.rareShown ? list.rare.length : 0);
  const owned = rows.map((row) => ownShare(row, live));
  const showsOwn = offersChoice(owned.filter(({ share }) => share !== undefined).length, guided);
  const shown = rows.map(({ move }, n) => {
    const { share, from } = owned[n];
    const reply = replyShare(steps?.get(move.uci));
    // A reply's share shows wherever it is listed (how likely the trap is), over a live one, as the guide says it.
    const own = showsOwn && share !== undefined && !(from && reply !== undefined);
    if (own) return { own, share, tip: from ? sourceShares(from) : shareTip };
    return { own, share: reply, tip: reply === undefined ? undefined : replyShareTip };
  });
  const named = shown.find(({ own }) => own) ?? shown.find(({ share }) => share !== undefined);
  return {
    rows: shown.map(({ share, tip }, n) => ({
      candidate: rows[n],
      share,
      shareTip: shown.findIndex((row) => row.tip === tip) === n ? tip : undefined,
    })),
    headingTip: named?.tip,
  };
}

/**
 * Whether to ask for live shares for `rows`, the list's: some has none to
 * show, and with them, which give every row one, the list would show them.
 * Example: a guide's lone, uncounted move beside Stockfish's best.
 */
export const asksShares = (rows: readonly Candidate[], steps?: ReadonlyMap<Uci, TrapStep>) =>
  offersChoice(rows.length) &&
  rows.some(
    ({ move, share }) => share === undefined && replyShare(steps?.get(move.uci)) === undefined,
  );

/**
 * Rows' own shares show where they offer a choice: more than one row has
 * one, or one of the guide's several (`guided`) does.
 */
const offersChoice = (shared: number, guided = 0) => shared > 1 || (guided > 1 && shared > 0);

/**
 * `row`'s own share at its position, and whose games it counts where not the
 * guide's: where the guide counts none, `live`'s, the shares asked for there
 * (a move missing wasn't played: 0). Where too few games reach the position
 * (`MIN_GAMES`), `live` is Maia's estimate and every row takes it, the
 * guide's counted ones too, so one source ranks them. Example: past the
 * guide, Stockfish's rows take lichess's counts for the opponent's band.
 */
function ownShare(
  { move, share }: Candidate,
  live: LiveShares | undefined,
): { readonly share?: number; readonly from?: ReplySource } {
  if (!live || (share !== undefined && live.source.from === 'lichess')) return { share };
  return { share: live.shares[move.uci] ?? 0, from: live.source };
}

/** The share a trap's reply shows, as its guide counts it (`TrapStep`); undefined for other steps. */
const replyShare = (step: TrapStep | undefined) =>
  step?.kind === 'reply' ? step.share : undefined;
