/** Who replies to the learner in a lesson. */
import { useController } from '@data-client/react';
import { useMemo, useState } from 'react';

import type { GameOpponent, GameState } from '@/game/game';
import { useOpponent } from '@/opponent/useOpponent';
import { leastMet, profileOpponent } from '@/profile/opponent';
import type { ProfileGames } from '@/profile/profile';
import type { MarkedPositions } from '@/progress/progress';
import { gameOpponent, useWarmOpponent } from '@/resources/opponent';
import { useSettings } from '@/settings/SettingsProvider';

import { type Acts, payoffReplies } from './cue';
import { walkTraps } from './guideWalk';
import type { Lesson } from './lesson';
import { steering } from './marks';
import { lessonOpponent } from './opponent';
import { type ModeState, opponentPlays } from './practice';

/**
 * Who replies on the board of `lesson` at `game`'s position: the guide first,
 * then the engine the learner chose (`lessonOpponent`); nobody where the
 * learner picks the reply (`opponentPlays`, `replies`). In a clean Practice
 * run it steers to lines not yet passed (`marks`), so runs with auto play on
 * can pass every row, not only its most played replies. Through a cue's
 * payoff (`acts`) it plays the line's moves. Against a person (`profile`)
 * their own moves come in the guide's place: in Practice each of them in turn
 * (`leastMet`).
 */
export function useLessonOpponent({
  lesson,
  walk,
  game,
  mode,
  picking,
  marks,
  acts,
  profile,
  replies,
}: {
  readonly lesson: Lesson;
  /** The opened guide's walk where the game plays it, whose traps a run takes board after board. */
  readonly walk: Lesson | undefined;
  readonly game: GameState;
  readonly mode: ModeState;
  readonly picking: boolean;
  readonly marks: MarkedPositions;
  readonly acts: Acts | undefined;
  /** The person who plays, unless the game follows an opened guide. */
  readonly profile: ProfileGames | undefined;
  /** Whether anybody may reply: not from the end of an imported game. */
  readonly replies: boolean;
}): GameOpponent | undefined {
  const ctrl = useController();
  const { auto } = useSettings();
  const { opponent } = useOpponent();
  // Warm once a line picks the opening, so it's ready before the guide runs
  // out, even with auto play off for now. Not while the openings are picked,
  // where nobody replies: the start page doesn't download Maia's network
  // (1 MB). So a first move that leaves every lesson starts that load, and
  // the opponent's first reply waits on it.
  useWarmOpponent(picking ? undefined : opponent);
  const payoffCue = acts?.payoff === 'playing' ? acts.cue : undefined;
  const payoff = useMemo(() => payoffCue && payoffReplies(payoffCue), [payoffCue]);
  // For as long as the lesson is open, so its runs meet more of their moves.
  const [pickLeastMet] = useState(leastMet);
  if (!replies || !opponentPlays(mode.mode, auto, game, picking)) return undefined;
  const engine = gameOpponent(ctrl, opponent);
  if (profile && !payoff) {
    return profileOpponent(profile, engine, mode.mode === 'practice' ? pickLeastMet : undefined);
  }
  const traps = walk && (() => walkTraps(walk));
  return lessonOpponent(lesson, opponent, engine, steering(lesson, marks, mode, traps) ?? payoff);
}
