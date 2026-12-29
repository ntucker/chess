/**
 * Which share of the games (how often a move is played) each row of a
 * candidate list shows, whose games it counts, and so whether to ask for more
 * (`asksShares`). One source counts every share a list shows, so its rows
 * compare and never add up to more than all the games.
 */
import { shareText } from '@/analysis/quality';
import { sourceId, sourceShares } from '@/opportunity/saved';
import type { LiveShares } from '@/opportunity/walk';

import { shownRows } from './guidance';
import type { ListProps } from './guideList';
import { type Candidate, type LevelShare, liveShare } from './select';
import { type CountedShare, gameCountText, theirGamesText } from './share';
import type { TheirGames } from './view';

/** A row as the list shows it, with its share: none where the row has none, or its own has no other to compare it with. */
interface SharedRow extends CountedShare {
  readonly candidate: Candidate;
  /**
   * Whose games it counts, on the first row with a share: on every row it would repeat to
   * screen readers. Against a person (`theirs`), every row's own numbers instead.
   */
  readonly shareTip: string | undefined;
  /** Beside a person's games, how often players at their level play it, from 0 to 1. */
  readonly level?: number;
}

/**
 * The rows a list shows (`shownRows`), each with its share, and the one source
 * of them all, which the list's heading names (`headingTip`): `live`, the
 * shares asked for, once they are in; until then the guide's (`guideShares`).
 * `shareTip` says whose games a share counts that names no other source
 * (`sharedBy`). Where the person played against has games from the position
 * (`theirs`), every row says in how many of them they played its move, a lone
 * row's too, and how often players at their level do.
 */
export function rowShares({
  live,
  steps,
  shareTip,
  theirs,
  ...list
}: Parameters<typeof shownRows>[0] &
  Pick<ListProps, 'steps' | 'shareTip' | 'theirs'> & {
    readonly live?: LiveShares;
  }): {
  readonly rows: readonly SharedRow[];
  readonly headingTip: string | undefined;
} {
  const rows = shownRows(list);
  if (theirs) return theirShares(rows, theirs);
  // The list's candidates, whose shares are of the games at the position.
  const guided = list.candidates.length + (list.rareShown ? list.rare.length : 0);
  const shares: readonly (SourcedShare | undefined)[] = live
    ? rows.map(({ move }) => liveShare(move.uci, live))
    : guideShares(rows, guided, steps);
  const first = shares.findIndex((shown) => shown !== undefined);
  const source = shares[first]?.sharedBy;
  const headingTip = first < 0 ? undefined : source ? sourceShares(source) : shareTip;
  return {
    rows: rows.map((candidate, n) => ({
      candidate,
      share: shares[n]?.share,
      ofGames: shares[n]?.ofGames,
      shareTip: n === first ? headingTip : undefined,
    })),
    headingTip,
  };
}

/**
 * The shares the guides count for `rows`: each row's own where they offer a
 * choice (`offersChoice`, of the guide's `guided` rows), else the one a trap's
 * reply has in its guide (`TrapStep`), a lone reply's too. All are from one
 * source, the own shares' if any: a share from another is left out. Example: a
 * saved set-up's reply that Maia estimates, beside moves the lesson counts.
 */
function guideShares(
  rows: readonly Candidate[],
  guided: number,
  steps: ListProps['steps'],
): readonly (SourcedShare | undefined)[] {
  const own = rows.map(ownShare);
  const showsOwn = offersChoice(own.filter(Boolean).length, guided);
  const shares = rows.map((row, n) => (showsOwn && own[n]) || replyShare(row, steps));
  const named = (showsOwn && own.find(Boolean)) || shares.find(Boolean);
  return shares.map((share) => (share && named && sameSource(share, named) ? share : undefined));
}

/** Each of `rows` with the games `theirs` have of its move: all they played are candidates, so any other row has none. */
function theirShares(
  rows: readonly Candidate[],
  { name, games: ofGames, rated, level }: TheirGames,
) {
  const shown = rows.map((candidate) => {
    // A row they are counted in holds their share, so its level's is only `atLevel`.
    const [share, atLevel] =
      candidate.theirGames === undefined
        ? [0, liveShare(candidate.move.uci, level)]
        : [candidate.share, candidate.atLevel];
    const played = gameCountText({ games: candidate.theirGames ?? 0, of: ofGames });
    return {
      candidate,
      share,
      ofGames,
      level: atLevel?.share,
      shareTip: comparedText(played, atLevel, rated),
    };
  });
  return {
    rows: shown,
    headingTip: `How often ${name} played each move, in ${theirGamesText(ofGames)} from here. The ticks: how often players at their level do.`,
  };
}

/**
 * How a person's games of a move (`played`) compare with players' at their level: "Played
 * in 6 of their 9 games, and in 7% of lichess games at 1800–1999". Only
 * theirs where nothing counts the level's yet.
 */
function comparedText(played: string, atLevel: LevelShare | undefined, rated: string) {
  const theirs = `Played in ${played}`;
  if (!atLevel) return theirs;
  const { share, sharedBy } = atLevel;
  return sharedBy?.from === 'maia'
    ? `${theirs}, and in about ${shareText(share)} of games at ${sharedBy.rating}, as Maia estimates`
    : `${theirs}, and in ${shareText(share)} of lichess games at ${rated}`;
}

/**
 * Whether to ask for live shares for `rows`, the list's, which give every row
 * one from one source: some row has none to show, or two have theirs from
 * different sources. Example: a guide's lone, uncounted move beside
 * Stockfish's best. Not where a person's games are counted instead (`theirs`).
 */
export function asksShares(
  rows: readonly Candidate[],
  { steps, theirs }: Partial<Pick<ListProps, 'steps' | 'theirs'>> = {},
) {
  if (theirs || !offersChoice(rows.length)) return false;
  const [first, ...rest] = rows.map((row) => ownShare(row) ?? replyShare(row, steps));
  return !first || rest.some((share) => !share || !sameSource(share, first));
}

/**
 * Rows' own shares show where they offer a choice: more than one row has
 * one, or one of the guide's several (`guided`) does.
 */
const offersChoice = (shared: number, guided = 0) => shared > 1 || (guided > 1 && shared > 0);

/** A share, and whose replies it counts or estimates where not the lesson's games. */
type SourcedShare = CountedShare & Pick<Candidate, 'sharedBy'>;

/** The share the guide gives `row`'s move at the position. */
const ownShare = ({ share, sharedBy }: Candidate): SourcedShare | undefined =>
  share === undefined ? undefined : { share, sharedBy };

/** The share `row`'s move has as a trap's reply, as its guide counts it (`TrapStep`). */
function replyShare({ move }: Candidate, steps: ListProps['steps']): SourcedShare | undefined {
  const step = steps?.get(move.uci);
  return step?.kind === 'reply' && step.share !== undefined ? step : undefined;
}

/** Whether `a` and `b` count or estimate the same players' replies. */
const sameSource = (a: SourcedShare, b: SourcedShare) => sourceOf(a) === sourceOf(b);
const sourceOf = ({ sharedBy }: SourcedShare) => sharedBy && sourceId(sharedBy);
