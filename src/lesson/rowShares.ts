/**
 * Which share of the games (how often a move is played) each row of a
 * candidate list shows, whose games it counts, and so whether to ask for more
 * (`asksShares`). One source has every share a list shows, so its rows compare
 * and add up to about all the games at most. Lesson counts are one source,
 * though two guides' may be of different days.
 */
import { chanceText, shareText } from '@/analysis/quality';
import { mistakesMade } from '@/maia/ratings';
import { sourceShares } from '@/opportunity/saved';
import type { LiveShares } from '@/opportunity/walk';
import { type Guess, isTheirOwn, type SimilarPlay } from '@/profile/habits';
import { gameNoun } from '@/profile/person';
import { plural } from '@/words';

import { thousandths } from './finds';
import { shownRows } from './guidance';
import type { ListProps } from './guideList';
import { isCountedMistake, type SharedReply, type TrapStep } from './opportunityGuide';
import { type Candidate, isLessonCount, type LevelShare, liveShare, ownShare } from './select';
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
   * Whose games it counts, on the first row with a share: on every row it would repeat to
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
 * The rows a list shows (`shownRows`), each with its share, and the one source
 * of them all, which the list's heading names (`headingTip`): `live`, the
 * shares asked for, once they are in; until then the guide's (`guideShares`);
 * a mistake's share corrected as its trap's is (`mistakeShare`).
 * `shareTip` says whose games a share counts that names no other source
 * (`sharedBy`). Where the person played against has games from the position
 * (`theirs`), every row says in how many of them they played its move, a lone
 * row's too, and how often players at their level do; where they have none and
 * their moves are guessed, how likely each is.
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
  const asked: Shares = live
    ? rows.map(({ move }) => liveShare(move.uci, live))
    : guideShares(rows, steps, guided);
  const shares = asked.map((shown, n) =>
    mistakeShare(rows[n], steps?.get(rows[n].move.uci), shown),
  );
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
 * The shares the guides have for `rows`. The counts of the lesson's games come
 * first: those of one guide, the rows' own or a trap's for its reply there
 * (`TrapStep`), where it counts every row, else each row's from the first that
 * counts it. Without counts, the shares of whichever guide `coversMore`. The
 * rows' own alone show only where they offer a choice (`offersChoice`, of the
 * guide's `guided` rows). Never some of two guides' estimates, which can put
 * the same move at different shares, each right only beside its own. Example:
 * in the Vienna Gambit after 4...Bb4, the lesson's Ne7 is 13% and the trap's
 * 6%, both of them Maia's.
 */
function guideShares(rows: readonly Candidate[], steps: ListProps['steps'], guided = 0): Shares {
  const own: Shares = rows.map(ownShare);
  const traps: readonly Shares[] = [...(steps?.values() ?? [])].flatMap((step) =>
    step.kind === 'reply' ? [rows.map((row) => replyShare(row, step.among))] : [],
  );
  const offered = (shares: Shares) => offersChoice(countOf(shares), guided);
  const guides = [own, ...traps];
  const counts =
    guides.find((shares) => shares.every(isLessonCount)) ??
    rows.map((_, n) => guides.map((shares) => shares[n]).find(isLessonCount));
  if (offered(counts) || traps.some((shares) => shares.some(isLessonCount))) return counts;
  return traps.reduce(
    (most, shares) => (coversMore(shares, most) ? shares : most),
    offered(own) ? own : rows.map(() => undefined),
  );
}

/**
 * `row`'s share as `shown`, or only the part of it that counts for a mistake,
 * where it is Maia's and the row's trap (`step`) corrects the same source's
 * (`GuideReply.corrected`), so both say how often the mistake is made. It
 * corrects the share shown and never copies the trap's, which can be of older
 * games, or of another move order, and so not add up with the other rows'.
 */
function mistakeShare(
  row: Candidate,
  step: TrapStep | undefined,
  shown: Shares[number],
): Shares[number] {
  if (shown?.sharedBy?.from !== 'maia' || shown.corrected || !isCountedMistake(step)) return shown;
  const { rating } = shown.sharedBy;
  const trap = replyShare(row, step.among);
  const alike =
    trap?.corrected && trap.sharedBy?.from === 'maia' && trap.sharedBy.rating === rating;
  // Rounded as the trap's is, so both read the same percentage.
  return alike ? { ...shown, share: thousandths(shown.share * mistakesMade(rating)) } : shown;
}

/** Whether `shares` give more rows one than `most`, or as many that make up more of the games. */
function coversMore(shares: Shares, most: Shares) {
  const more = countOf(shares) - countOf(most);
  return more > 0 || (more === 0 && totalOf(shares) > totalOf(most));
}
const countOf = (shares: Shares) => shares.filter(Boolean).length;
const totalOf = (shares: Shares) => shares.reduce((sum, shown) => sum + (shown?.share ?? 0), 0);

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
 * Whether to ask for live shares for `rows`, the list's: they give every row
 * one, and the lesson's games don't count them all (`guideShares`). Example: a
 * guide's lone, uncounted move beside Stockfish's best. A list of estimates
 * asks too, so its shares don't switch between them and lichess's counts as
 * Stockfish's rows come and go. How many of `rows` are the guide's doesn't
 * change the answer. Not where a person's games are counted instead (`theirs`).
 */
export const asksShares = (
  rows: readonly Candidate[],
  { steps, theirs }: Partial<Pick<ListProps, 'steps' | 'theirs'>> = {},
) => !theirs && offersChoice(rows.length) && !guideShares(rows, steps).every(isLessonCount);

/**
 * Rows' own shares show where they offer a choice: more than one row has
 * one, or one of the guide's several (`guided`) does.
 */
const offersChoice = (shared: number, guided = 0) => shared > 1 || (guided > 1 && shared > 0);

/** A share, and whose replies it counts or estimates where not the lesson's games. */
interface SourcedShare extends Pick<SharedReply, 'ofGames' | 'sharedBy' | 'corrected'> {
  readonly share: number;
}
/** Each listed row's share, where it has one. */
type Shares = readonly (SourcedShare | undefined)[];

/** The share `row`'s move has among a trap's `replies`. */
export function replyShare({ move }: Candidate, replies: readonly SharedReply[]) {
  const reply = replies.find((listed) => listed.move.uci === move.uci);
  return reply?.share === undefined ? undefined : { ...reply, share: reply.share };
}
