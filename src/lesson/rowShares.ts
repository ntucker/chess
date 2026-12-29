/**
 * Which share of the games (how often a move is played) each row of a
 * candidate list shows, whose games it counts, and so whether to ask for more
 * (`asksShares`). A row can have a share of its own, the guide's count or one
 * asked for live, and an opened guide's reply the one its guide counts.
 */
import { chanceText, shareText } from '@/analysis/quality';
import { sourceShares } from '@/opportunity/saved';
import type { LiveShares } from '@/opportunity/walk';
import { type Guess, isTheirOwn, type SimilarPlay } from '@/profile/habits';
import { gameNoun } from '@/profile/person';
import { plural } from '@/words';

import { shownRows } from './guidance';
import type { ListProps } from './guideList';
import type { TrapStep } from './opportunityGuide';
import { type Candidate, type LevelShare, liveShare } from './select';
import { type CountedShare, gameCountText, theirGamesText } from './share';
import type { TheirGames, TheirGuesses } from './view';

/** What a guess of a person's habit rests on: positions like the one on the board, or a network trained on their games. */
export interface GuessBasis {
  readonly from: 'similar' | 'training';
  readonly tip: string;
}

/** A row as the list shows it, with its share: none where the row has none, or its own has no other to compare it with. */
interface SharedRow extends CountedShare {
  readonly candidate: Candidate;
  /**
   * Whose games it counts, on the first row of each source: on every row it would repeat to
   * screen readers. Against a person (`theirs`), every row's own numbers instead.
   */
  readonly shareTip: string | undefined;
  /** Beside a person's games, or a guess of their move, how often players at their level play it, from 0 to 1. */
  readonly level?: number;
  /** `share` is a guess of how likely the person is to play it. */
  readonly guessed?: true;
  /** Where the guess is much likelier than for their level, what tells so. */
  readonly guessedFrom?: GuessBasis;
}

/**
 * The rows a list shows (`shownRows`), each with its share, and the source
 * the list's heading names (`headingTip`): the first own share's, passing
 * over a trap reply's, whose row says its own; else the first share's.
 * `live` are the shares asked for, and `shareTip` says whose games a share
 * counts that names no other source (`sharedBy`). Where the person played
 * against has games from the position (`theirs`), every row says in how many of
 * them they played its move, a lone row's too, and how often players at their
 * level do; where they have none and their moves are guessed, how likely each is.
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
  if (theirs) {
    return 'guesses' in theirs ? guessedShares(rows, theirs) : theirShares(rows, theirs);
  }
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
  { name, speed, games: ofGames, rated, level }: TheirGames,
) {
  const noun = gameNoun({ speed });
  const shown = rows.map((candidate) => {
    // A row they are counted in holds their share, so its level's is only `atLevel`.
    const [share, atLevel] =
      candidate.theirGames === undefined
        ? [0, liveShare(candidate.move.uci, level)]
        : [candidate.share, candidate.atLevel];
    const played = gameCountText({ games: candidate.theirGames ?? 0, of: ofGames }, noun);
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
    headingTip: `How often ${name} played each move, in ${theirGamesText(ofGames, noun)} from here. The ticks: how often players at their level do.`,
  };
}

/** Each of `rows` with how likely the person is to play its move, which every legal move has once the guesses are in. */
function guessedShares(
  rows: readonly Candidate[],
  { name, speed, guesses, rated, trainedOn }: TheirGuesses,
) {
  const shown = rows.map((candidate) => {
    const guess = guesses.find(({ uci }) => uci === candidate.move.uci);
    if (!guess) return { candidate, shareTip: undefined };
    const { share, level } = guess;
    return {
      candidate,
      share,
      level,
      guessed: true as const,
      guessedFrom: isTheirOwn(guess) ? basisOf(name, guess, rated) : undefined,
      // Not "in 34% of their games", as none of those got here.
      shareTip: `A guess: ${name} plays this ${chanceText(share)} of the time, against ${chanceText(level)} for players rated ${rated}, as Maia estimates`,
    };
  });
  return {
    rows: shown,
    headingTip: `${name} has no ${gameNoun({ speed })} from here. The bars guess how likely each move is, ${
      trainedOn
        ? `by Maia, trained on ${plural(trainedOn, 'game')} of theirs`
        : `from what ${name} played in similar positions`
    }. The ticks: how often players at their level play it, as Maia estimates.`,
  };
}

const basisOf = (name: string, { similar }: Guess, rated: string): GuessBasis =>
  similar
    ? { from: 'similar', tip: habitText(name, similar, rated) }
    : {
        from: 'training',
        tip: `From their games Maia learned that ${name} plays this more often than players rated ${rated}`,
      };

/**
 * What a guess from a person's habits rests on: "In similar positions Ned played this about 5 times.
 * Players rated about 1800 would have about once." Where the rounded counts
 * would tell no difference, it says only that they play it more often.
 */
function habitText(name: string, { played, expected }: SimilarPlay, rated: string) {
  const [times, level] = [Math.round(played), Math.round(expected)];
  if (times <= level) return `${name} plays this more often than players rated ${rated}`;
  const others = level < 1 ? 'less than once' : `about ${timesText(level)}`;
  return `In similar positions ${name} played this about ${timesText(times)}. Players rated ${rated} would have ${others}.`;
}

const timesText = (times: number) => (times === 1 ? 'once' : plural(times, 'time'));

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
