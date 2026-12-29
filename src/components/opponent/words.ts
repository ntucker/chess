import { type Color, keyTurn, lineSans, numberedMove, opposite } from '@/game/replay';
import type { Lesson, Uci } from '@/lesson/lesson';
import { lineKeys, personPlaysFrom } from '@/lesson/select';
import { gameCountText } from '@/lesson/share';
import { describeOpponent, type Opponent } from '@/opponent/opponent';
import { gamesIn, gamesOf, playedAt } from '@/profile/moves';
import { pastTheirGames } from '@/profile/opponent';
import type { ProfileGames } from '@/profile/profile';

/** What the opponent's strength is for with a person chosen: they play their own moves first. */
export const BEYOND_THEIR_GAMES = "Where their games don't say";

/**
 * Whose moves `profile`, playing `side`, makes after `line`, in the words the
 * bar puts before how the engine plays: their own, no longer, or not yet; or
 * a guess at theirs, where the last one was (`guessed`).
 */
function theirMoves(profile: ProfileGames, side: Color, line: readonly string[], guessed: boolean) {
  if (!profile.games.length && !profile.complete) return 'Until their games load,';
  if (!pastTheirGames(profile, side, line)) return 'Their moves, then';
  return guessed ? 'Guessed moves, then' : 'Past their games,';
}

/**
 * How `profile` plays `side` after `line`, as `describeOpponent` words
 * it: their own moves, then guesses at them, then `opponent`'s where their
 * games don't say. `guessed` as the game tells it (`useGame`).
 */
export function describePerson(
  profile: ProfileGames,
  side: Color,
  line: readonly string[],
  opponent: Opponent,
  guessed: boolean,
) {
  const whose = theirMoves(profile, side, line, guessed);
  const { lead, style } = describeOpponent(opponent);
  return { name: profile.name, lead: `${whose} ${lead.toLowerCase()}`, style: `${whose} ${style}` };
}

/**
 * Why the board after `line` is in none of `person`'s games, where `lesson`
 * counts none there, as they play it (`personLesson`), and that `players`
 * count instead: "Ned plays 2.Nf3 in none of their 92 games. These count
 * Lichess players rated 1800–1999." Their games can still count further on
 * (`personAhead`).
 */
export function noneCounted(
  person: ProfileGames,
  lesson: Lesson,
  line: readonly Uci[],
  players: string | undefined,
): string | undefined {
  // Another order of moves can come back to their games.
  const keys = lineKeys(line);
  if (personPlaysFrom(lesson, keys.at(-1)!)) return undefined;
  const side = opposite(lesson.side);
  // From their games, not the lesson's counts, which leave out a move it doesn't list.
  const theirs = keys.map((key) => (keyTurn(key) === side ? playedAt(person.games, key) : []));
  // The last of their turns the line shares with their games, as it can leave them, come back and leave again.
  const last = theirs.slice(0, -1).findLastIndex((played) => played.length > 0);
  const leaves = last !== -1 && !theirs.at(-1)!.length && !gamesOf(theirs[last], line[last]);
  if (!leaves && !(person.games.length && pastTheirGames(person, side, line))) return undefined;
  const why = leaves
    ? `${person.name} plays ${numberedMove(lineSans(line)[last], last + 1)} in ${gameCountText({ games: 0, of: gamesIn(theirs[last]) })}.`
    : `None of ${person.name}'s games gets here.`;
  return players ? `${why} These count ${players}.` : why;
}
