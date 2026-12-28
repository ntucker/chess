/**
 * Who answers the learner in a lesson: the guide while it has moves, then
 * the opponent engine. The one place that rule lives.
 */
import type { GameOpponent } from '@/game/game';
import { colorName, opposite } from '@/game/replay';
import type { Opponent } from '@/opponent/opponent';

import type { Lesson, PositionKey } from './lesson';
import { type Candidate, candidates, lineKeys, opponentBand } from './select';

/**
 * Picks the guide's reply from its moves, most played first, at the last of
 * `keys`, the game's positions; undefined hands over to the engine.
 */
export type ReplyChoice = (
  replies: readonly Candidate[],
  keys: readonly PositionKey[],
) => Candidate | undefined;

/**
 * The first of `replies` that doesn't come back to a position of `keys`, the
 * game's so far, else the first: a guide's moves can go round in a circle,
 * and a game that follows it repeats until it ends in a draw.
 */
export const freshReply = <Reply extends { readonly next: PositionKey }>(
  replies: readonly Reply[],
  keys: readonly PositionKey[],
): Reply | undefined => replies.find(({ next }) => !keys.includes(next)) ?? replies[0];

/**
 * The opponent in a lesson against `opponent`. Inside the guide it plays the
 * guide's most common move in `opponent`'s rating band: the first candidate,
 * since candidates list the most played first, with ties and moves without
 * counts in the file's order (the main line first), even a marked mistake
 * at a line's end, passing over one that comes back to a position the game
 * has been in (`freshReply`). From the first position beyond the guide, or
 * where the guide has no move, `beyond` plays. `choose`, when given, picks
 * among the guide's moves instead, and `beyond` plays where it picks none (a clean
 * Practice run steers to lines not yet passed: `steering` in `marks.ts`).
 *
 * ```ts
 * useGame(store, lessonOpponent(lesson, opponent, gameOpponent(ctrl, opponent)), {
 *   side: lesson.side,
 *   judge: 'stockfish',
 * });
 * ```
 */
export function lessonOpponent(
  lesson: Lesson,
  opponent: Opponent,
  beyond: GameOpponent,
  choose?: ReplyChoice,
): GameOpponent {
  const band = opponentBand(lesson, opponent);
  return {
    // A new choice asks again: a reply chosen the other way no longer fits.
    id: `${lesson.id}:${choose ? 'chosen:' : ''}${beyond.id}`,
    // A lesson names the opponent by its side: the guide plays its moves as much as the engine.
    name: colorName(opposite(lesson.side)),
    reply: async (line) => {
      const keys = lineKeys(line);
      const replies = candidates(lesson, keys.at(-1)!, band);
      const guide = choose ? choose(replies, keys) : freshReply(replies, keys);
      return guide?.move.uci ?? beyond.reply(line);
    },
  };
}
