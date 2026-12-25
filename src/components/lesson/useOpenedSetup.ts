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
import { keepMeasure, saveSetup, unsaveSetup, useEverySavedSetup } from '@/resources/savedSetups';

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
  /** The set-up estimate's set-ups on this lesson, which open too. */
  readonly found: FinderProps['found'];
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
  found,
}: Input): OpenedSetup | undefined {
  const ctrl = useController();
  const lessonGuide = opened !== undefined ? opportunityGuide(shipped, opened, band) : undefined;
  const { learners, onSaved } = useLearnersSetup({ id, shipped, opened, found });
  const seed = lessonGuide ? undefined : learners?.setup;
  const savedIn = learners?.savedIn;
  const measuring = !!learners && !!seed && !seed.measured;
  const { setup, walked, running, retry } = useSetupMeasure(
    measuring
      ? {
          line: seed.line,
          side: shipped.side,
          source: seed.source,
          lesson: learners.measuredIn,
        }
      : undefined,
  );
  const shown = useMemo(() => seed && withMeasure(seed, { setup, walked }), [seed, setup, walked]);

  // A saved set-up's whole measure is kept, in place of the unmeasured save, where it read that
  // lesson's guide: opened by a reload at the start, it is measured again in the lesson.
  const keepIn = measuring && learners.measuredIn.id === savedIn ? savedIn : undefined;
  useEffect(() => {
    if (keepIn && shown?.measured)
      void ctrl.fetch(keepMeasure, { lesson: keepIn, measured: shown });
  }, [ctrl, keepIn, shown]);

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
  const save =
    id &&
    (async (setup: SavedSetup) => {
      await ctrl.fetch(saveSetup, { lesson: id, setup });
      onSaved(id);
    });
  return {
    guide,
    meters: { reach: shown.reach, share: shown.trapped, gain: shown.gain },
    bookmark: forget ?? saveAction(save, shown),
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
  /** The lesson whose guide its measure reads: where it was found or saved, so a game that leaves that lesson doesn't start it again. */
  readonly measuredIn: Lesson;
}

/**
 * The learner's own set-up at `opened`, and `onSaved`, which says that they
 * saved it under a lesson. The address names its position alone, where a
 * lesson's save, another's and the finder's `found` can each be, so a row
 * opens this lesson's save, else the one found, else another lesson's save.
 *
 * Then it stays that one until closed, wherever the game goes that its line
 * picks or still leads to: a reply may pick a lesson with a save of its own
 * there, and starting over from a set-up on moves several lessons share
 * leaves its lesson for the start.
 */
function useLearnersSetup({
  id,
  shipped,
  opened,
  found,
}: Pick<Input, 'id' | 'shipped' | 'opened' | 'found'>): {
  readonly learners?: LearnersSetup;
  readonly onSaved: (lesson: string) => void;
} {
  const index = use(LessonIndexContext);
  const everySaved = useEverySavedSetup();
  const [last, setLast] = useState<{
    readonly key: PositionKey;
    /** Not closed since. What was found stays past that, for Forward. */
    readonly open: boolean;
    readonly savedIn?: string;
    /** The lesson that save is of, once the game was in it with this open. */
    readonly owner?: Lesson;
    readonly find?: LearnersSetup;
  }>();
  // Unless another was opened while the device saved it.
  const onSaved = (lesson: string) =>
    setLast((at) => (at && at.key === opened ? { ...at, savedIn: lesson } : at));
  if (opened === undefined) {
    if (last?.open) setLast({ ...last, open: false });
    return { onSaved };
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
  const saveOf = (save: (typeof saves)[number] | undefined): LearnersSetup | undefined =>
    save && {
      setup: save.setup,
      savedIn: save.lesson,
      measuredIn: before?.owner?.id === save.lesson ? before.owner : shipped,
    };
  const saveIn = (lesson: string | undefined) =>
    saveOf(saves.find((save) => save.lesson === lesson));
  const isOpen = !!before?.open;
  const past =
    before?.find &&
    (before.find.measuredIn === shipped ||
      leadsHere(before.find.measuredIn.side, before.find.setup))
      ? before.find
      : undefined;
  const listed = found.find((setup) => savedKey(setup) === opened);
  // It follows its own run as that sharpens, not another lesson's, and stays once no run lists it.
  const find =
    listed && !(isOpen && past && past.measuredIn !== shipped)
      ? { setup: listed, measuredIn: shipped }
      : past;
  const savedIn = isOpen ? before.savedIn : undefined;
  const learners =
    (isOpen ? (saveIn(savedIn) ?? find) : undefined) ??
    saveIn(id) ??
    find ??
    // Not in place of a save just forgotten.
    (isOpen ? undefined : saveOf(saves.at(0)));
  const next = {
    key: opened,
    open: true,
    // Kept until the device has it: `onSaved` can come first.
    savedIn: learners?.savedIn ?? savedIn,
    owner: learners?.savedIn === shipped.id ? shipped : before?.owner,
    find: find ?? before?.find,
  };
  if (
    learners &&
    (!isOpen ||
      next.savedIn !== savedIn ||
      next.owner !== before.owner ||
      next.find?.setup !== before.find?.setup)
  ) {
    setLast(next);
  }
  return { learners, onSaved };
}
