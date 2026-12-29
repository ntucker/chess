/**
 * Which share of the games (how often a move is played) each row of a
 * candidate list shows, whose games it counts, and so whether to ask for more
 * (`asksShares`). A row can have a share of its own, the guide's count or one
 * asked for live, and an opened guide's reply the one its guide counts.
 */
import { shareText } from '@/analysis/quality';
import { sourceShares } from '@/opportunity/saved';
import type { LiveShares } from '@/opportunity/walk';

import { shownRows } from './guidance';
import type { ListProps } from './guideList';
import type { TrapStep } from './opportunityGuide';
import { type Candidate, type LevelShare, liveShare } from './select';
import { type CountedShare, gameCountText, theirGamesText } from './share';
import type { TheirGames } from './view';

/** A row as the list shows it, with its share: none where the row has none, or its own has no other to compare it with. */
interface SharedRow extends CountedShare {
  readonly candidate: Candidate;
  /**
   * Whose games it counts, on the first row of each source: on every row it would repeat to
   * screen readers. In a list that compares (`rated`), every row's own numbers instead.
   */
  readonly shareTip: string | undefined;
  /** Beside a person's games, how often players at their level play it, from 0 to 1. */
  readonly level?: number;
}

/**
 * The rows a list shows (`shownRows`), each with its share, and the source
 * the list's heading names (`headingTip`): the first own share's, passing
 * over a trap reply's, whose row says its own; else the first share's.
 * `live` are the shares asked for, and `shareTip` says whose games a share
 * counts that names no other source (`sharedBy`). Where the person played
 * against has games from the position (`theirs`), every row says in how many of
 * them they played its move, a lone row's too, and how often players at their
 * level do (`rated`).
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
  readonly rated?: string;
} {
  const rows = shownRows(list);
  if (theirs) return theirShares(rows, theirs);
  // The list's candidates, whose shares are of the games at the position.
  const guided = list.candidates.length + (list.rareShown ? list.rare.length : 0);
  const owned = rows.map((row) => ownShare(row, live));
  const showsOwn = offersChoice(owned.filter(({ share }) => share !== undefined).length, guided);
  const shown = rows.map(({ move }, n) => {
    const reply = replyShare(steps?.get(move.uci));
    const { asked, ...row } = owned[n];
    // A reply's share shows wherever it is listed (how likely the trap is), over a live one, as the guide says it.
    const own = showsOwn && row.share !== undefined && !(asked && reply);
    const shows: SourcedShare = own ? row : (reply ?? {});
    const { share, ofGames, sharedBy } = shows;
    const counted = sharedBy ? sourceShares(sharedBy) : shareTip;
    const tip = share === undefined ? undefined : counted;
    return { own, share, ofGames, tip };
  });
  const named = shown.find(({ own }) => own) ?? shown.find(({ share }) => share !== undefined);
  return {
    rows: shown.map(({ share, ofGames, tip }, n) => ({
      candidate: rows[n],
      share,
      ofGames,
      shareTip: shown.findIndex((row) => row.tip === tip) === n ? tip : undefined,
    })),
    headingTip: named?.tip,
  };
}

/** Each of `rows` with the games `theirs` have of its move: all they played are candidates, so any other row has none. */
function theirShares(
  rows: readonly Candidate[],
  { name, games: ofGames, rated, level }: TheirGames,
) {
  const tip = `How often ${name} played each move, in ${theirGamesText(ofGames)} from here.`;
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
  const compares = shown.some((row) => row.level !== undefined);
  return {
    rows: compares
      ? shown
      : shown.map((row, n) => ({ ...row, shareTip: n === 0 ? tip : undefined })),
    headingTip: compares ? `${tip} The ticks: how often players at their level do.` : tip,
    /** Whose games the ticks count, for the list's key. */
    rated: compares ? rated : undefined,
  };
}

/**
 * How a person's games of a move (`played`) compare with players' at their level: "Played
 * in 6 of their 9 games, and by 7% of lichess players rated 1800–1999". Only
 * theirs where nothing counts the level's yet.
 */
function comparedText(played: string, atLevel: LevelShare | undefined, rated: string) {
  const theirs = `Played in ${played}`;
  if (!atLevel) return theirs;
  const { share, sharedBy } = atLevel;
  return sharedBy?.from === 'maia'
    ? `${theirs}, and by about ${shareText(share)} of players rated ${sharedBy.rating}, as Maia estimates`
    : `${theirs}, and by ${shareText(share)} of lichess players rated ${rated}`;
}

/**
 * Whether to ask for live shares for `rows`, the list's: some has none to
 * show, and with them, which give every row one, the list would show them.
 * Example: a guide's lone, uncounted move beside Stockfish's best. Not where
 * a person's games are counted instead (`theirs`).
 */
export const asksShares = (
  rows: readonly Candidate[],
  { steps, theirs }: Partial<Pick<ListProps, 'steps' | 'theirs'>> = {},
) =>
  !theirs &&
  offersChoice(rows.length) &&
  rows.some(({ move, share }) => share === undefined && !replyShare(steps?.get(move.uci)));

/**
 * Rows' own shares show where they offer a choice: more than one row has
 * one, or one of the guide's several (`guided`) does.
 */
const offersChoice = (shared: number, guided = 0) => shared > 1 || (guided > 1 && shared > 0);

/** A share, and whose replies it counts or estimates where not the lesson's games. */
type SourcedShare = CountedShare & Pick<Candidate, 'sharedBy'>;

/**
 * `row`'s own share at its position: the guide's, or where the guide has
 * none, the one of `live`, the shares asked for there (`asked`). Where too few
 * games reach the position (`MIN_GAMES`), `live` is Maia's estimate and every
 * row takes it, the guide's own too, so one source ranks them. Example: past
 * the guide, Stockfish's rows take lichess's counts for the opponent's band.
 */
function ownShare(
  { move, share, sharedBy }: Candidate,
  live: LiveShares | undefined,
): SourcedShare & { readonly asked?: true } {
  if (!live || (share !== undefined && live.source.from === 'lichess')) return { share, sharedBy };
  return { ...liveShare(move.uci, live), asked: true };
}

/** The share a trap's reply shows, as its guide counts it (`TrapStep`); none for other steps. */
const replyShare = (step: TrapStep | undefined): SourcedShare | undefined =>
  step?.kind === 'reply' && step.share !== undefined ? step : undefined;
