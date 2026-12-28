import { type Color, lineSans, numberedMove, opposite } from '@/game/replay';
import type { Lesson, Uci } from '@/lesson/lesson';
import { lineKeys, lineLeft, personPlaysFrom } from '@/lesson/select';
import { gameCountText } from '@/lesson/share';
import { describeOpponent, type Opponent } from '@/opponent/opponent';
import { gamesOf, playedAt } from '@/profile/moves';
import { pastTheirGames } from '@/profile/opponent';
import type { ProfileGames } from '@/profile/profile';

/** What the opponent's strength is for with a person chosen: they play their own moves first. */
export const BEYOND_THEIR_GAMES = 'Where they have no game';

/**
 * Whose moves `profile`, playing `side`, makes after `line`, in the words the
 * bar puts before how the engine plays: their own, no longer, or not yet.
 */
function theirMoves(profile: ProfileGames, side: Color, line: readonly string[]) {
  if (!profile.games.length && !profile.complete) return 'Until their games load,';
  return pastTheirGames(profile, side, line) ? 'Past their games,' : 'Their moves, then';
}

/**
 * How `profile` plays `side` after `line`, as `describeOpponent` words
 * it: their own moves, then `opponent`'s where they have no game.
 */
export function describePerson(
  profile: ProfileGames,
  side: Color,
  line: readonly string[],
  opponent: Opponent,
) {
  const whose = theirMoves(profile, side, line);
  const { lead, style } = describeOpponent(opponent);
  return { name: profile.name, lead: `${whose} ${lead.toLowerCase()}`, style: `${whose} ${style}` };
}

/**
 * Why none of `person`'s games counts in `lesson`, as they play it
 * (`personLesson`), after `line`, where none does, and that `players` count
 * instead: "Ned plays 2.Nf3 in none of their 92 games. These count Lichess
 * players rated 1800–1999."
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
  const unlisted = lineLeft(lesson, line);
  // A move the lesson doesn't list counts for none there, though they may play it.
  const left =
    unlisted && !gamesOf(playedAt(person.games, keys[unlisted.ply]), line[unlisted.ply])
      ? unlisted
      : undefined;
  const past = person.games.length && pastTheirGames(person, opposite(lesson.side), line);
  if (!left && !past) return undefined;
  const why = left
    ? `${person.name} plays ${numberedMove(lineSans(line)[left.ply], left.ply + 1)} in ${gameCountText({ games: 0, of: left.games })}.`
    : `None of ${person.name}'s games gets here.`;
  return players ? `${why} These count ${players}.` : why;
}
