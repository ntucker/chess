import { useController } from '@data-client/react';
import { use, useEffect, useMemo, useState } from 'react';

import type { IconAction } from '@/components/IconActions';
import { guideWalk, sourceWalk } from '@/lesson/guideWalk';
import type { Lesson, Uci } from '@/lesson/lesson';
import { lessonsAfter } from '@/lesson/openings';
import { guideSetup, type OpportunityGuide, opportunityGuide } from '@/lesson/opportunityGuide';
import { type SavedSetup, savedGuide, savedKey, sourceId, withMeasure } from '@/opportunity/saved';
import { type SetupMeasureRun, useSetupMeasure } from '@/opportunity/useFinder';
import type { ReplySource } from '@/opportunity/walk';
import { type LessonId, LessonIndexContext } from '@/resources/lesson';
import { keepMeasure, saveSetup, unsaveSetup, useSavedSetups } from '@/resources/savedSetups';
import { opportunityName, readOpportunity } from '@/review/address';

import { type MeterValues, setupMeters } from './OpportunityMeters';
import { forgetAction, saveAction } from './bookmark';
import type { FinderProps } from './OpportunityList';

interface Input {
  /** The lesson's id, under which its set-ups are saved: none before one is picked. */
  readonly id: LessonId | undefined;
  /** The lesson as shipped, or the openings before one is picked: its own set-ups' guides read its counts. */
  readonly shipped: Lesson;
  /** The set-up the address opened, by name (`opportunityName`). */
  readonly opened: string | undefined;
  /** Names it anew in the address, once saved or forgotten. */
  readonly onRename: (opened: string) => void;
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
 * from its stored lines (`opportunityGuide`), or a saved one's or one the
 * set-up estimate found, from that set-up's lines (`savedGuide`). One
 * saved measured opens at once. Any other is measured (`useSetupMeasure`)
 * while the screen is in front, its lines filling in as Stockfish searches;
 * a saved one's measure, once whole, is kept on the device (`keepMeasure`),
 * so it is measured once. Practice plays its walk once its lines are whole.
 * None where the name is none of these: the list shows.
 */
export function useOpenedSetup({
  id,
  shipped,
  opened,
  onRename,
  band,
  board,
  found,
}: Input): OpenedSetup | undefined {
  const ctrl = useController();
  const learners = useLearnersSetup({ id, shipped, opened, found });
  const savedHere = useSavedSetups(id);
  const seed = learners?.setup;
  const measuring = !!seed && !seed.measured;
  const { setup, walked, running, retry } = useSetupMeasure(
    measuring
      ? {
          line: seed.line,
          side: shipped.side,
          source: seed.source,
          lesson: learners?.lesson ?? shipped,
        }
      : undefined,
  );
  const shown = useMemo(() => seed && withMeasure(seed, { setup, walked }), [seed, setup, walked]);
  const at = opened === undefined ? undefined : readOpportunity(opened);

  // A saved set-up's whole measure is kept, in place of the unmeasured save, where it read its
  // lesson's guide: one a reload opened at the start is measured again in the lesson.
  const keepIn = at?.from === 'saved' && measuring && learners?.lesson ? at.lesson : undefined;
  useEffect(() => {
    if (keepIn && shown?.measured) {
      void ctrl.fetch(keepMeasure, { lesson: keepIn, measured: shown });
    }
  }, [ctrl, keepIn, shown]);

  if (!at) return undefined;
  const { key } = at;
  const forget = (lesson: string) => void ctrl.fetch(unsaveSetup, { lesson, key });
  if (!at.from) {
    const guide = opportunityGuide(shipped, key, band);
    return (
      guide && {
        guide,
        meters: setupMeters(guideSetup(shipped, band, board, guide)),
        bookmark:
          id && savedHere.some((save) => savedKey(save) === key)
            ? forgetAction(() => forget(id))
            : undefined,
        walk: guideWalk(shipped, guide),
      }
    );
  }
  if (!shown) return undefined;
  const guide = savedGuide(shown);
  const save =
    id &&
    (async (setup: SavedSetup) => {
      await ctrl.fetch(saveSetup, { lesson: id, setup });
      onRename(opportunityName({ key, from: 'saved', lesson: id }));
    });
  const unsave = () => {
    // One the finder still lists stays open as found, to save again.
    const listed = found.some(
      (each) => savedKey(each) === key && sourceId(each.source) === sourceId(shown.source),
    );
    if (listed) onRename(opportunityName({ key, from: 'found', lesson: shipped.id }));
    forget(at.lesson);
  };
  return {
    guide,
    meters: { reach: shown.reach, share: shown.trapped, gain: shown.gain },
    bookmark: at.from === 'saved' ? forgetAction(unsave) : saveAction(save, shown),
    measure: measuring ? { running, retry } : undefined,
    // A walk filling in would restart the run at each new line.
    walk: shown.measured ? sourceWalk(shipped, guide) : undefined,
    source: shown.source,
  };
}

/** A set-up saved or found, which the address opened. */
interface LearnersSetup {
  readonly setup: SavedSetup;
  /** The lesson it was saved or found in, whose guide its measure reads: unknown where a reload at the start opened a saved one. */
  readonly lesson?: Lesson;
}

/**
 * The learner's own set-up that `opened` names (`opportunityName`), saved or
 * found, while the game is where its line leads: in the lesson it names, in
 * another its line picks or still leads to, or at the start, which leads to
 * every lesson of its side. In a lesson its line doesn't lead to, it could be
 * saved as that lesson's.
 */
function useLearnersSetup({
  id,
  shipped,
  opened,
  found,
}: Pick<Input, 'id' | 'shipped' | 'opened' | 'found'>): LearnersSetup | undefined {
  const index = use(LessonIndexContext);
  const at = opened === undefined ? undefined : readOpportunity(opened);
  const saves = useSavedSetups(at?.from === 'saved' ? at.lesson : undefined);
  // What the game had here before it left that lesson, or the finder's run stopped listing it.
  const [last, setLast] = useState<LearnersSetup & { readonly opened: string }>();
  if (opened === undefined || !at?.from) return undefined;
  const before = last?.opened === opened ? last : undefined;
  const inIts = at.lesson === shipped.id;
  const isIt = (setup: SavedSetup) => savedKey(setup) === at.key;
  const setup =
    at.from === 'saved'
      ? saves.find(isIt)
      : ((inIts ? found.find(isIt) : undefined) ?? before?.setup);
  if (!setup) return undefined;
  const { line } = setup;
  // The learner's move enters it, its line's last.
  const side = line.length % 2 ? 'white' : 'black';
  if (side !== shipped.side) return undefined;
  if (!inIts && id !== undefined && !lessonsAfter(index, side, line).includes(id)) return undefined;
  const lesson = inIts ? shipped : before?.lesson;
  if (setup !== before?.setup || lesson !== before?.lesson) setLast({ opened, setup, lesson });
  return { setup, lesson };
}
