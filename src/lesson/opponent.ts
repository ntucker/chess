/**
 * Who answers the learner in a lesson: the guide while it has moves, then
 * the opponent engine. The one place that rule lives.
 */
import type { GameOpponent } from '@/game/game';
import { colorName, opposite } from '@/game/replay';
import type { Opponent } from '@/opponent/opponent';

import { type GameGuides, guidesAt, type GuideSource } from './guides';
import type { PositionKey } from './lesson';
import { latestOpening } from './openings';
import { type Candidate, candidates, guidesBand, lineKeys } from './select';

/**
 * Picks the guides' reply from their moves, most played first, at the last of
 * `keys`, the game's positions, which `guides` have; undefined hands over to the engine.
 */
export type ReplyChoice = (
  replies: readonly Candidate[],
  keys: readonly PositionKey[],
  guides: readonly GuideSource[],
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
 * The opponent of a game through `guides` against `opponent`. Inside a guide it plays the
 * guides' most common move in `opponent`'s rating band: the first candidate,
 * since candidates list the most played first, with ties and moves without
 * counts in the file's order (the main line first), even a marked mistake
 * at a line's end, passing over one that comes back to a position the game
 * has been in (`freshReply`). From the first position beyond the guides, or
 * where they have no move, `beyond` plays. `choose`, when given, picks
 * among the guides' moves instead, and `beyond` plays where it picks none (a clean
 * Practice run steers to lines not yet passed: `steering` in `marks.ts`).
 *
 * ```ts
 * useGame(store, lessonOpponent(guides, opponent, gameOpponent(ctrl, opponent)), {
 *   side: guides.path.side,
 *   judge: 'stockfish',
 * });
 * ```
 */
export function lessonOpponent(
  guides: GameGuides,
  opponent: Opponent,
  beyond: GameOpponent,
  choose?: ReplyChoice,
): GameOpponent {
  const { path } = guides;
  return {
    // A new choice asks again: a reply chosen the other way no longer fits.
    id: `${latestOpening(path)}:${choose ? 'chosen:' : ''}${beyond.id}`,
    // A lesson names the opponent by its side: the guide plays its moves as much as the engine.
    name: colorName(opposite(path.side)),
    reply: async (line) => {
      const keys = lineKeys(line);
      const here = guidesAt(guides, line.length);
      const replies = candidates(here, keys.at(-1)!, guidesBand(here, opponent));
      const guide = choose ? choose(replies, keys, here) : freshReply(replies, keys);
      return guide?.move.uci ?? beyond.reply(line);
    },
  };
}
