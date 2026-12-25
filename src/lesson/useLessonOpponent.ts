/** Who replies to the learner in a lesson. */
import { useController } from '@data-client/react';
import { useMemo } from 'react';

import type { GameOpponent, GameState } from '@/game/game';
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
 * payoff (`acts`) it plays the line's moves.
 */
export function useLessonOpponent({
  lesson,
  walk,
  game,
  mode,
  picking,
  marks,
  acts,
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
  /** Whether anybody may reply: not from the end of an imported game. */
  readonly replies: boolean;
}): GameOpponent | undefined {
  const ctrl = useController();
  const { opponent, auto } = useSettings();
  // Warm once a line picks the opening, so it's ready before the guide runs
  // out, even with auto play off for now. Not while the openings are picked,
  // where nobody replies: the start page doesn't download Maia's network
  // (1 MB). So a first move that leaves every lesson starts that load, and
  // the opponent's first reply waits on it.
  useWarmOpponent(picking ? undefined : opponent);
  const payoffCue = acts?.payoff === 'playing' ? acts.cue : undefined;
  const payoff = useMemo(() => payoffCue && payoffReplies(payoffCue), [payoffCue]);
  if (!replies || !opponentPlays(mode.mode, auto, game, picking)) return undefined;
  const traps = walk && (() => walkTraps(walk));
  return lessonOpponent(
    lesson,
    opponent,
    gameOpponent(ctrl, opponent),
    steering(lesson, marks, mode, traps) ?? payoff,
  );
}
