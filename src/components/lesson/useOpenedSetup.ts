import { useController } from '@data-client/react';
import { use, useEffect, useMemo, useState } from 'react';

import type { IconAction } from '@/components/IconActions';
import { guideWalk, sourceWalk } from '@/lesson/guideWalk';
import type { Lesson, PositionKey, Uci } from '@/lesson/lesson';
import { lessonOf } from '@/lesson/openings';
import { guideSetup, type OpportunityGuide, opportunityGuide } from '@/lesson/opportunityGuide';
import { type SavedSetup, savedGuide, savedKey, withMeasure } from '@/opportunity/saved';
import { type SetupMeasureRun, useSetupMeasure } from '@/opportunity/useFinder';
import type { ReplySource } from '@/opportunity/walk';
import { LessonIndexContext } from '@/resources/lesson';
import { keepMeasure } from '@/resources/savedSetups';

import { type MeterValues, setupMeters } from './OpportunityMeters';
import { forgetAction, saveAction } from './bookmark';
import type { FinderProps, SavedProps } from './OpportunityList';

interface Input {
  /** The lesson's id, under which its set-ups are saved: none before one is picked. */
  readonly id: string | undefined;
  /** The lesson as shipped, or the openings before one is picked: its own set-ups' guides read its counts. */
  readonly shipped: Lesson;
  /** The set-up the address opened (`opportunityHref`), its position's key. */
  readonly opened: PositionKey | undefined;
  /** The opponent's band in the lesson's counts. */
  readonly band: number | undefined;
  /** The board's moves from the start, which a lesson set-up's meters count from (`guideSetup`). */
  readonly board: readonly Uci[];
  /** The learner's saved set-ups on this lesson, and forgetting one. */
  readonly saved: SavedProps;
  /** The set-up estimate's set-ups on this lesson, which open too, and saving one. */
  readonly finder: Pick<FinderProps, 'found' | 'onSave'>;
}

/** An opened set-up's guide, what its header shows, and how its measure is going. */
export interface OpenedSetup {
  readonly guide: OpportunityGuide;
  readonly meters: MeterValues;
  /** Saves or forgets it; none for a lesson's own set-up the learner hasn't saved, or a found one before a lesson is picked. */
  readonly bookmark?: IconAction;
  /** Its measure, while it runs or stopped short: a lesson's and a measured save's need none. */
  readonly measure?: Pick<SetupMeasureRun, 'running' | 'retry'>;
  /** What a Practice run inside it plays (`guideWalk`, `sourceWalk`): none until its lines are measured. */
  readonly walk?: Lesson;
  /** Whose replies measured a saved or found one: a lesson's own counts the lesson's games. */
  readonly source?: ReplySource;
}

/**
 * The set-up the address opened (`opened`), as its guide: the lesson's own,
 * from its stored lines (`opportunityGuide`); else a saved one's, else one
 * the set-up estimate found, from that set-up's lines (`savedGuide`). One
 * saved measured opens at once. Any other is measured (`useSetupMeasure`)
 * while the screen is in front, its lines filling in as Stockfish searches;
 * a saved one's measure, once whole, is kept on the device (`keepMeasure`),
 * so it is measured once. Practice plays its walk once its lines are whole.
 * None where the key is none of these: the list shows.
 */
export function useOpenedSetup({
  id,
  shipped,
  opened,
  band,
  board,
  saved,
  finder,
}: Input): OpenedSetup | undefined {
  const ctrl = useController();
  const index = use(LessonIndexContext);
  const lessonGuide = opened !== undefined ? opportunityGuide(shipped, opened, band) : undefined;
  const at = (setups: readonly SavedSetup[]) =>
    opened === undefined ? undefined : setups.find((setup) => savedKey(setup) === opened);
  const savedOne = at(saved.setups);
  // A finder's set-up stays open while its run sharpens, even once the run no longer lists it,
  // and from the start into the lesson its line picks, or where it picks none, any its moves go on
  // to pick: another would save it as its own.
  const finderOne = at(finder.found);
  const [lastFound, setLastFound] = useState<{
    readonly lesson: Lesson;
    readonly setup: SavedSetup;
  }>();
  if (finderOne && finderOne !== lastFound?.setup)
    setLastFound({ lesson: shipped, setup: finderOne });
  const goesOnIn = ({ lesson, setup: { line } }: NonNullable<typeof lastFound>) =>
    lesson === shipped ||
    (lesson.side === shipped.side && [undefined, id].includes(lessonOf(index, lesson.side, line)));
  const remembered = lastFound && goesOnIn(lastFound) ? at([lastFound.setup]) : undefined;
  const seed = lessonGuide ? undefined : (savedOne ?? finderOne ?? remembered);
  const measuring = !!seed && !seed.measured;
  const { setup, walked, running, retry } = useSetupMeasure(
    measuring
      ? { line: seed.line, side: shipped.side, source: seed.source, lesson: shipped }
      : undefined,
  );
  const shown = useMemo(() => seed && withMeasure(seed, { setup, walked }), [seed, setup, walked]);

  // A saved set-up's whole measure is kept, in place of the unmeasured save.
  useEffect(() => {
    if (!id || !savedOne || savedOne.measured || !shown?.measured) return;
    void ctrl.fetch(keepMeasure, { lesson: id, measured: shown });
  }, [ctrl, id, savedOne, shown]);

  if (opened === undefined) return undefined;
  const onUnsave = () => saved.onUnsave(opened);
  if (lessonGuide) {
    return {
      guide: lessonGuide,
      meters: setupMeters(guideSetup(shipped, band, board, lessonGuide)),
      bookmark: savedOne ? forgetAction(onUnsave) : undefined,
      walk: guideWalk(shipped, lessonGuide),
    };
  }
  if (!shown) return undefined;
  const guide = savedGuide(shown);
  return {
    guide,
    meters: { reach: shown.reach, share: shown.trapped, gain: shown.gain },
    bookmark: savedOne ? forgetAction(onUnsave) : saveAction(finder.onSave, shown),
    measure: measuring ? { running, retry } : undefined,
    // A walk filling in would restart the run at each new line.
    walk: shown.measured ? sourceWalk(shipped, guide) : undefined,
    source: shown.source,
  };
}
