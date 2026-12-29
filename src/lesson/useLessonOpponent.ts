/** Who replies to the learner in a lesson. */
import { useController } from '@data-client/react';
import { useMemo, useState } from 'react';

import type { GameOpponent, GameState } from '@/game/game';
import { leastMet, profileOpponent } from '@/profile/opponent';
import type { PlayedPerson } from '@/profile/person';
import type { MarkedPositions } from '@/progress/progress';
import { personGuesses } from '@/resources/guesses';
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
 * payoff (`acts`) it plays the line's moves. Where a person replies (`replier`)
 * their own moves come in the guide's place, then the moves they would likely
 * play: in Practice each of them in turn (`leastMet`).
 */
export function useLessonOpponent({
  lesson,
  walk,
  game,
  mode,
  picking,
  marks,
  acts,
  replier,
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
  /** The person who replies, where the guide's own moves aren't what the board is for. */
  readonly replier: PlayedPerson | undefined;
  /** Whether anybody may reply: not from the end of an imported game. */
  readonly replies: boolean;
}): GameOpponent | undefined {
  const ctrl = useController();
  const { auto, opponent } = useSettings();
  // Warm once a line picks the opening, so it's ready before the guide runs
  // out, even with auto play off for now. Not while the openings are picked,
  // where nobody replies: the start page doesn't download Maia's network
  // (1 MB). So a first move that leaves every lesson starts that load, and
  // the opponent's first reply waits on it.
  useWarmOpponent(picking ? undefined : opponent);
  const payoffCue = acts?.payoff === 'playing' ? acts.cue : undefined;
  const payoff = useMemo(() => payoffCue && payoffReplies(payoffCue), [payoffCue]);
  // For as long as the lesson is open, so its runs meet more of their moves.
  const [pickFor] = useState(leastMet);
  if (!replies || !opponentPlays(mode.mode, auto, game, picking)) return undefined;
  const engine = gameOpponent(ctrl, opponent);
  if (replier) {
    const pick = mode.mode === 'practice' ? pickFor(replier) : undefined;
    return profileOpponent(replier, personGuesses(ctrl, replier.whole), engine, pick);
  }
  const traps = walk && (() => walkTraps(walk));
  return lessonOpponent(lesson, opponent, engine, steering(lesson, marks, mode, traps) ?? payoff);
}
