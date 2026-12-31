/** Plays as a person does: their own moves, while their games have them, then those they would likely play. */
import type { GameOpponent } from '@/game/game';
import { type Color, keyPast, keyTurn } from '@/game/replay';
import type { PositionKey, Uci } from '@/lesson/lesson';
import { freshReply } from '@/lesson/opponent';
import { lineKeys } from '@/lesson/select';

import type { Guess } from './habits';
import { playedAt } from './moves';
import { choiceKey, type PersonChoice, type PersonGames, type PlayedPerson } from './person';
import { profileKey } from './profile';

/** A move of theirs, with the position it leads to. */
interface TheirReply {
  readonly uci: Uci;
  readonly next: PositionKey;
}

/**
 * Picks a person's reply from `replies`, the moves they played or would
 * likely play, the likeliest first, after `line`, whose positions are `keys`.
 */
type PickReply = (
  replies: readonly TheirReply[],
  keys: readonly PositionKey[],
  line: readonly string[],
) => TheirReply | undefined;

/** The moves a person would likely play after `line`, the likeliest first; none where nothing tells. */
type GuessMoves = (line: readonly string[]) => Promise<readonly Pick<Guess, 'uci'>[]>;

/**
 * `profile` as the opponent of a game: the move they played most in the
 * position (or `pick`'s), even one they played once. Where they have no game,
 * the one `guess` finds likeliest (or `pick`'s of those), and `beyond`'s where
 * it finds none. Like the guide, it passes over a move that comes back to
 * a position the game has been in while there is another (`freshReply`).
 *
 * ```ts
 * profileOpponent(profile, personGuesses(ctrl, profile.whole), gameOpponent(ctrl, opponent));
 * ```
 */
export const profileOpponent = (
  profile: PlayedPerson,
  guess: GuessMoves,
  beyond: GameOpponent,
  pick?: PickReply,
): GameOpponent => ({
  // Another at another pace, once their first games load, which guesses learn from, and the first
  // that count, or as Practice starts or ends, so a reply still on its way is asked for again;
  // more games don't ask again.
  id: [
    choiceKey(profile),
    !profile.whole.games.length && 'no games',
    !profile.games.length && 'none that count',
    pick && 'picked',
    beyond.id,
  ]
    .filter(Boolean)
    .join(':'),
  name: profile.name,
  reply: async (line) => {
    const keys = lineKeys(line);
    const key = keys.at(-1)!;
    const played = playedAt(profile.games, key);
    // Without a guess, as without Maia's files, the game goes on against the engine.
    const guessed = !played.length;
    const theirs = guessed ? await guess(line).catch(() => []) : played;
    const replies = theirs.map(({ uci }) => ({
      uci,
      next: keyPast(key, uci),
    }));
    const uci = (pick ?? freshReply)(replies, keys, line)?.uci;
    const person = profileKey(profile);
    if (!uci) {
      const reply = await beyond.reply(line);
      return { uci: typeof reply === 'string' ? reply : reply.uci, unguessed: person };
    }
    return guessed ? { uci, guessed: person } : uci;
  },
});

/**
 * Whether `profile`, playing `side`, has no game from the position they last
 * replied in, or reply in next, after `line`: a guess or the engine plays there.
 * With no game at all, that is so before their first turn too.
 */
export function pastTheirGames({ games }: PersonGames, side: Color, line: readonly string[]) {
  if (!games.length) return true;
  const key = lineKeys(line).findLast((at) => keyTurn(at) === side);
  return key !== undefined && !playedAt(games, key).length;
}

/**
 * A pick for practice, so the learner meets everything the person plays, or
 * would likely play: the likeliest of the moves met least so far. Example: they answer 1.e4 with
 * 1...c5 in 8 games and 1...e5 in 2. The first run meets 1...c5, the second
 * 1...e5, the third 1...c5 again. It remembers while the caller keeps it, each
 * person's moves apart, and those at each pace; the same `line` array asked
 * again (a retry) gives the same move, while it is still among theirs.
 */
export function leastMet(): (person: PersonChoice) => PickReply {
  const picks = new Map<string, PickReply>();
  return (person) => {
    const key = choiceKey(person);
    const pick = picks.get(key) ?? leastMetOf();
    picks.set(key, pick);
    return pick;
  };
}

/** `leastMet`'s pick for one person. */
function leastMetOf(): PickReply {
  // By the position a move is played from: another order of moves can lead to the same one.
  const met = new Map<string, number>();
  const answered = new WeakMap<readonly string[], TheirReply>();
  return (replies, keys, line) => {
    const answer = answered.get(line);
    if (answer && replies.some(({ uci }) => uci === answer.uci)) return answer;
    const moveKey = ({ uci }: TheirReply) => `${keys.at(-1)} ${uci}`;
    const timesMet = (reply: TheirReply) => met.get(moveKey(reply)) ?? 0;
    // A stable sort, so of two met as often the likeliest comes first.
    const pick = freshReply(
      [...replies].sort((a, b) => timesMet(a) - timesMet(b)),
      keys,
    );
    if (pick) {
      met.set(moveKey(pick), timesMet(pick) + 1);
      answered.set(line, pick);
    }
    return pick;
  };
}
