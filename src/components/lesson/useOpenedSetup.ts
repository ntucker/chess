import { useController } from '@data-client/react';
import { INITIAL_FEN } from 'chessops/fen';
import { useEffect, useMemo } from 'react';

import type { IconAction } from '@/components/IconActions';
import { lastStep } from '@/game/replay';
import type { Lesson, PositionKey, Uci } from '@/lesson/lesson';
import {
  guideOf,
  guideSetup,
  type OpportunityGuide,
  opportunityGuide,
} from '@/lesson/opportunityGuide';
import {
  estimatedSetup,
  measuredSetup,
  type SavedSetup,
  savedKey,
  walkingSetup,
} from '@/opportunity/saved';
import { type SetupMeasureRun, useSetupMeasure } from '@/opportunity/useFinder';
import { keepMeasure, saveSetup, unsaveSetup } from '@/resources/savedSetups';

import { type MeterValues, setupMeters } from './OpportunityMeters';
import type { FinderProps } from './OpportunityList';

interface Input {
  /** The lesson's id, under which its set-ups are saved. */
  readonly id: string | undefined;
  /** The lesson as shipped: its own set-ups' guides read its counts. */
  readonly picked: Lesson | undefined;
  /** The set-up the address opened (`opportunityHref`), its position's key. */
  readonly opened: PositionKey | undefined;
  /** The opponent's band in the lesson's counts. */
  readonly band: number | undefined;
  /** The board's moves from the start, which a lesson set-up's meters count from (`guideSetup`). */
  readonly board: readonly Uci[];
  /** The learner's saved set-ups on this lesson. */
  readonly saved: readonly SavedSetup[];
  /** The set-up estimate's run on this lesson, whose set-ups open too. */
  readonly finder: FinderProps;
  /** The screen is in front: a set-up's measure may ask for answers. */
  readonly active: boolean;
}

/** An opened set-up's guide, what its header shows, and how its measure is going. */
export interface OpenedSetup {
  readonly guide: OpportunityGuide;
  readonly meters: MeterValues;
  /** Saves or forgets it; none for a lesson's own set-up the learner hasn't saved. */
  readonly bookmark?: IconAction;
  /** Its measure, while it runs or stopped short: a lesson's and a measured save's need none. */
  readonly measure?: Pick<SetupMeasureRun, 'running' | 'retry'>;
}

/**
 * The set-up the address opened (`opened`), as its guide: the lesson's own,
 * from its stored lines (`opportunityGuide`); else a saved one's, else one
 * the set-up estimate found, from that set-up's lines (`guideOf`). One saved
 * measured opens at once. Any other is measured (`useSetupMeasure`) while
 * the screen is in front, its lines filling in as Stockfish searches; a saved
 * one's measure, once whole, is kept on the device (`keepMeasure`), so it
 * is measured once. None where the key is none of these: the list shows.
 */
export function useOpenedSetup({
  id,
  picked,
  opened,
  band,
  board,
  saved,
  finder,
  active,
}: Input): OpenedSetup | undefined {
  const ctrl = useController();
  const lessonGuide = opened !== undefined && picked && opportunityGuide(picked, opened, band);
  const savedOne = opened === undefined ? undefined : saved.find((s) => savedKey(s) === opened);
  const { run, source } = finder;
  const found = useMemo(() => {
    const setup = run.setups.find((each) => lastStep([...run.line, ...each.line]).key === opened);
    return setup && estimatedSetup(run.line, setup, source);
  }, [run.line, run.setups, source, opened]);
  const seed = lessonGuide ? undefined : (savedOne ?? found);
  // As text, so a finder run sharpening its numbers doesn't start the measure again.
  const asked = seed && !seed.measured ? JSON.stringify([seed.line, seed.source]) : undefined;
  const side = picked?.side;
  const ask = useMemo(() => {
    if (!asked || !side || !active) return undefined;
    const [line, from] = JSON.parse(asked) as [Uci[], SavedSetup['source']];
    return { line, side, source: from, lesson: picked };
  }, [asked, side, active, picked]);
  const measure = useSetupMeasure(ask);
  const shown = useMemo(
    () =>
      seed &&
      (measure.setup ? measuredSetup(seed, measure.setup) : walkingSetup(seed, measure.walked)),
    [seed, measure.setup, measure.walked],
  );
  const guide = useMemo(() => shown && guideOf(INITIAL_FEN, shown.line, shown.lines), [shown]);

  // A saved set-up's whole measure is kept, in place of the unmeasured save.
  useEffect(() => {
    if (!id || !savedOne || savedOne.measured || !measure.setup) return;
    void ctrl.fetch(keepMeasure, { lesson: id, measured: measuredSetup(savedOne, measure.setup) });
  }, [ctrl, id, savedOne, measure.setup]);

  if (!id || opened === undefined) return undefined;
  const forget: IconAction = {
    icon: 'bookmark',
    tip: 'Remove from saved',
    onPress: () => void ctrl.fetch(unsaveSetup, { lesson: id, key: opened }),
  };
  if (lessonGuide) {
    return {
      guide: lessonGuide,
      meters: setupMeters(guideSetup(picked!, band, board, lessonGuide)),
      bookmark: savedOne && forget,
    };
  }
  if (!shown || !guide) return undefined;
  return {
    guide,
    meters: { reach: shown.reach, share: shown.trapped, gain: shown.gain },
    bookmark: savedOne
      ? forget
      : {
          icon: 'bookmark-outline',
          tip: 'Save',
          onPress: () => void ctrl.fetch(saveSetup, { lesson: id, setup: shown }),
        },
    measure: ask && { running: measure.running, retry: measure.retry },
  };
}
