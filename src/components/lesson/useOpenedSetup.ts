import { useController } from '@data-client/react';
import { use, useEffect, useMemo, useState } from 'react';

import type { IconAction } from '@/components/IconActions';
import type { Color } from '@/game/replay';
import { guideWalk, sourceWalk } from '@/lesson/guideWalk';
import type { Lesson, PositionKey, Uci } from '@/lesson/lesson';
import { lessonsAfter } from '@/lesson/openings';
import { guideSetup, type OpportunityGuide, opportunityGuide } from '@/lesson/opportunityGuide';
import { savedAt, type SavedSetup, savedGuide, savedKey, withMeasure } from '@/opportunity/saved';
import { type SetupMeasureRun, useSetupMeasure } from '@/opportunity/useFinder';
import type { ReplySource } from '@/opportunity/walk';
import { type LessonId, LessonIndexContext } from '@/resources/lesson';
import { keepMeasure, unsaveSetup, useEverySavedSetup } from '@/resources/savedSetups';

import { type MeterValues, setupMeters } from './OpportunityMeters';
import { forgetAction, saveAction } from './bookmark';
import type { FinderProps } from './OpportunityList';

interface Input {
  /** The lesson's id, under which its set-ups are saved: none before one is picked. */
  readonly id: LessonId | undefined;
  /** The lesson as shipped, or the openings before one is picked: its own set-ups' guides read its counts. */
  readonly shipped: Lesson;
  /** The set-up the address opened (`opportunityHref`), its position's key. */
  readonly opened: PositionKey | undefined;
  /** The opponent's band in the lesson's counts. */
  readonly band: number | undefined;
  /** The board's moves from the start, which a lesson set-up's meters count from (`guideSetup`). */
  readonly board: readonly Uci[];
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
  finder,
}: Input): OpenedSetup | undefined {
  const ctrl = useController();
  const lessonGuide = opened !== undefined ? opportunityGuide(shipped, opened, band) : undefined;
  const learners = useLearnersSetup({ id, shipped, opened, found: finder.found });
  const seed = lessonGuide ? undefined : learners?.setup;
  const savedIn = learners?.savedIn;
  const measuring = !!learners && !!seed && !seed.measured;
  const { setup, walked, running, retry } = useSetupMeasure(
    measuring
      ? {
          line: seed.line,
          side: shipped.side,
          source: seed.source,
          lesson: learners.lesson,
        }
      : undefined,
  );
  const shown = useMemo(() => seed && withMeasure(seed, { setup, walked }), [seed, setup, walked]);

  // A saved set-up's whole measure is kept, in place of the unmeasured save.
  useEffect(() => {
    if (!savedIn || !measuring || !shown?.measured) return;
    void ctrl.fetch(keepMeasure, { lesson: savedIn, measured: shown });
  }, [ctrl, savedIn, measuring, shown]);

  if (opened === undefined) return undefined;
  const forget =
    savedIn === undefined
      ? undefined
      : forgetAction(() => void ctrl.fetch(unsaveSetup, { lesson: savedIn, key: opened }));
  if (lessonGuide) {
    return {
      guide: lessonGuide,
      meters: setupMeters(guideSetup(shipped, band, board, lessonGuide)),
      bookmark: savedIn === id ? forget : undefined,
      walk: guideWalk(shipped, lessonGuide),
    };
  }
  if (!shown) return undefined;
  const guide = savedGuide(shown);
  return {
    guide,
    meters: { reach: shown.reach, share: shown.trapped, gain: shown.gain },
    bookmark: forget ?? saveAction(finder.onSave, shown),
    measure: measuring ? { running, retry } : undefined,
    // A walk filling in would restart the run at each new line.
    walk: shown.measured ? sourceWalk(shipped, guide) : undefined,
    source: shown.source,
  };
}

/** A set-up saved or found, which the address opened. */
interface LearnersSetup {
  readonly setup: SavedSetup;
  /** The lesson it is saved under, if saved. */
  readonly savedIn?: string;
  /** The lesson it is measured against: where it was found, so a reply that picks another doesn't measure it again. */
  readonly lesson: Lesson;
}

/**
 * The learner's own set-up at `opened`: a save, else one the finder `found`.
 * It stays the same one while open, wherever the game goes that its line picks
 * or still leads to: starting over from a set-up on moves several lessons
 * share leaves the lesson it is saved under for the start. The address names
 * its position alone, which another lesson's save may share.
 */
function useLearnersSetup({
  id,
  shipped,
  opened,
  found,
}: Pick<Input, 'id' | 'shipped' | 'opened'> & Pick<FinderProps, 'found'>):
  LearnersSetup | undefined {
  const index = use(LessonIndexContext);
  const everySaved = useEverySavedSetup();
  const [last, setLast] = useState<{
    readonly key: PositionKey;
    readonly savedIn?: string;
    readonly find?: LearnersSetup;
  }>();
  if (opened === undefined) {
    // Closed: the row opened next says which save it is. What was found stays for Forward.
    if (last?.savedIn) setLast({ ...last, savedIn: undefined });
    return undefined;
  }
  // The start leads to every lesson of its side. In a lesson its line doesn't lead to, it
  // could be saved as that lesson's.
  const leadsHere = (side: Color | undefined, { line }: SavedSetup) =>
    side === shipped.side &&
    (id === undefined || lessonsAfter(index, shipped.side, line).includes(id));
  const saves = savedAt(everySaved, opened).filter(
    ({ lesson, setup }) => lesson === id || leadsHere(index[lesson as LessonId]?.side, setup),
  );
  const before = last?.key === opened ? last : undefined;
  const listed = found.find((setup) => savedKey(setup) === opened);
  const past = before?.find;
  // It stays open while its run sharpens, even once the run no longer lists it.
  const find = listed
    ? { setup: listed, lesson: shipped }
    : past && (past.lesson === shipped || leadsHere(past.lesson.side, past.setup))
      ? past
      : undefined;
  const save =
    saves.find(({ lesson }) => lesson === before?.savedIn) ??
    saves.find(({ lesson }) => lesson === id) ??
    // Another lesson's only where nothing else opens, and not in place of one just forgotten.
    (find || before?.savedIn ? undefined : saves.at(0));
  if ((save && save.lesson !== before?.savedIn) || (listed && listed !== past?.setup)) {
    setLast({ key: opened, savedIn: save?.lesson ?? before?.savedIn, find: find ?? past });
  }
  return save ? { setup: save.setup, savedIn: save.lesson, lesson: shipped } : find;
}
