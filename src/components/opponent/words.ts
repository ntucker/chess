import type { InPlaceOf } from '@/game/game';
import { type Color, keyTurn, lineSans, moverAt, numberedMove, opposite } from '@/game/replay';
import type { Lesson, Uci } from '@/lesson/lesson';
import { lineKeys, personPlaysFrom } from '@/lesson/select';
import { gameCountText } from '@/lesson/share';
import { describeOpponent, type Opponent } from '@/opponent/opponent';
import { GUESSED_PLIES } from '@/profile/habits';
import { gamesIn, gamesOf, playedAt } from '@/profile/moves';
import { pastTheirGames } from '@/profile/opponent';
import { gameNoun, type PlayedPerson } from '@/profile/person';
import { profileKey } from '@/profile/profile';
import type { Trained } from '@/profile/training';
import { plural } from '@/words';

/** What the opponent's strength is for with a person chosen: they play their own moves first. */
export const BEYOND_THEIR_GAMES = "Where their games don't say";
/** The same, beside the strength. */
export const PAST_THEIR_GAMES = 'past their games';

/**
 * Whose moves `profile`, playing `side`, makes after `line`, in the words the
 * bar puts before how the engine plays: their own, no longer, or not yet.
 */
function theirMoves(profile: PlayedPerson, side: Color, line: readonly string[]) {
  if (!profile.whole.games.length && !profile.complete) return 'Until their games load,';
  return pastTheirGames(profile, side, line) ? 'Past their games,' : 'Their moves, then';
}

/**
 * How `profile` plays `side` after `line`, as `describeOpponent` words
 * it: their own moves, then guesses at them, then `opponent`'s where their
 * games don't say. `last` is whose place the game says the last move was
 * played in (`useGame`): `marker` says a guess where there is room for little
 * else. `trained` is what a network trained on them learned from, if one is:
 * `opponent` plays in its place from `GUESSED_PLIES` on, and where the last move
 * couldn't be guessed. `rated` is whether the lead ends before the person's own rating, not
 * before a level that plays (`OpponentPicker`).
 */
export function describePerson(
  profile: PlayedPerson,
  side: Color,
  line: readonly string[],
  opponent: Opponent,
  last: InPlaceOf | undefined,
  trained?: Pick<Trained, 'games'>,
) {
  // Someone else's guess stays on the board when another person is chosen.
  const person = profileKey(profile);
  const guessed = last?.guessed === person;
  const whose = guessed ? 'Guessed moves, then' : theirMoves(profile, side, line);
  const { lead, style } = describeOpponent(opponent);
  const isTheirTurn = moverAt(line.length) === side;
  const theirNextPly = isTheirTurn ? line.length : line.length + 1;
  // Of the move that led here: on their next turn a guess is tried again.
  const failed = !isTheirTurn && last?.unguessed === person;
  const learned =
    trained && theirNextPly < GUESSED_PLIES && !failed
      ? {
          lead: `${guessed ? 'Guessed moves' : `${whose} guesses`} · rated`,
          style: `${whose} Maia plays like them, trained on ${plural(trained.games, 'game')}.`,
        }
      : undefined;
  return {
    name: profile.name,
    lead: learned?.lead ?? `${whose} ${lead.toLowerCase()}`,
    style: learned?.style ?? `${whose} ${style}`,
    marker: guessed ? 'Guessed ·' : '',
    rated: !!learned,
  };
}

/**
 * Why the board after `line` is in none of `person`'s games, where `lesson`
 * counts none there, as they play it (`personLesson`), and that `players`
 * count instead: "Ned plays 2.Nf3 in none of their 92 games. These count
 * Lichess players rated 1800–1999." Their games can still count further on
 * (`personAhead`).
 */
export function noneCounted(
  person: PlayedPerson,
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
  if (!leaves && !(person.whole.games.length && pastTheirGames(person, side, line)))
    return undefined;
  const why = leaves
    ? `${person.name} plays ${numberedMove(lineSans(line)[last], last + 1)} in ${gameCountText({ games: 0, of: gamesIn(theirs[last]) }, gameNoun(person))}.`
    : `None of ${person.name}'s ${gameNoun(person)}s gets here.`;
  return players ? `${why} These count ${players}.` : why;
}
