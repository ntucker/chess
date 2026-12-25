/** An idea playing back on the board, and its controls. */
import { useEffect, useMemo } from 'react';

import { parsePositionKey } from '@/game/replay';

import { ideaPlayback } from './drawings';
import { type Guidance, notePlayback, type PlayedBack } from './guidance';
import type { PositionKey } from './lesson';
import type { BoardNote } from './mistakes';
import type { Peek } from './peek';
import type { ScreenStore } from './screen';
import type { NotePlace } from './view';

/** How long each board of a playback shows before the next. */
export const PLAYBACK_STEP_MS = 1100;

/** An idea playing back on the board: its note on the idea card, and the board it is on. */
export interface Playing {
  readonly note: BoardNote;
  /** The idea of `note` the boards play. */
  readonly idea: PlayedBack;
  /** Which board: 0 is where the idea starts. */
  readonly step: number;
  /** How many boards it steps through. */
  readonly steps: number;
}

/** The idea card's play-through controls (see `ideaPlayback`). */
export interface Playback {
  readonly playing?: Playing;
  /** Which kind of idea of `note` can play back now, if any. */
  readonly playable: (note: NotePlace) => PlayedBack['type'] | undefined;
  /** Plays `note`'s idea from its start, one board after another; nothing unless `playable`. */
  readonly play: (note: NotePlace) => void;
  /** Shows the playing idea's board `step`, and stops stepping by itself. */
  readonly goto: (step: number) => void;
  readonly stop: () => void;
}

/**
 * Plays back `peek`, the idea the learner started at `key`, as far as
 * `shown`, the guidance, still shows it: the board it is on (`frame`), one
 * after another by itself until the learner steps it, and its controls. None
 * starts while the position is about to change (`leaving`), which would end it at once.
 */
export function usePlayback(
  peek: Extract<Peek, { kind: 'play' }> | undefined,
  dispatch: ScreenStore[1],
  {
    key,
    shown,
    leaving,
  }: {
    readonly key: PositionKey;
    readonly shown: Pick<Guidance, 'playable' | 'playing'>;
    readonly leaving: boolean;
  },
) {
  const { playing } = shown;
  const frames = useMemo(
    () => (playing ? ideaPlayback(playing.idea, parsePositionKey(playing.at)!) : []),
    [playing],
  );
  // An idea the guidance no longer shows (the mode or a switch changed) stops,
  // or its peek would hold the board with no controls to end it.
  if (peek && !playing) dispatch({ type: 'stop' });
  const frame = peek && frames[peek.step];
  const stepping = peek?.auto && peek.step < frames.length - 1;
  useEffect(() => {
    if (!stepping) return;
    const timer = setTimeout(() => dispatch({ type: 'step' }), PLAYBACK_STEP_MS);
    return () => clearTimeout(timer);
  }, [dispatch, stepping, peek?.step, peek?.played]);

  const playable = (note: NotePlace) =>
    leaving ? undefined : notePlayback(shown.playable, note.note)?.idea.type;
  const playback: Playback = {
    playing: playing &&
      peek &&
      frame && { note: peek.played, idea: playing.idea, step: peek.step, steps: frames.length },
    playable,
    // From the preview on screen, which stays while the idea plays.
    play: (note) => {
      if (playable(note)) dispatch({ type: 'play', key, note: note.note });
    },
    goto: (step) => dispatch({ type: 'goto', step }),
    stop: () => dispatch({ type: 'stop' }),
  };
  return { frame, playback };
}
