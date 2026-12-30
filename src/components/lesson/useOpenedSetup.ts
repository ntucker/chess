import { useController, useDLE } from '@data-client/react';
import { use, useEffect, useMemo, useState } from 'react';

import type { IconAction } from '@/components/IconActions';
import { keyTurn } from '@/game/replay';
import { type Doubt, metersDoubt } from '@/lesson/doubt';
import { guideWalk, sourceWalk, treeOf } from '@/lesson/guideWalk';
import type { Lesson, Uci } from '@/lesson/lesson';
import { type GuidePath, guidePath, leadsTo, openingsId, openingsLesson } from '@/lesson/openings';
import { type MeterValues, setupMeters } from '@/lesson/opportunities';
import { guideSetup, type OpportunityGuide, opportunityGuide } from '@/lesson/opportunityGuide';
import { lineKeys } from '@/lesson/select';
import {
  needsMeasure,
  type SavedSetup,
  savedGuide,
  savedKey,
  sourceId,
  withMeasure,
} from '@/opportunity/saved';
import { type SetupMeasureRun, useSetupMeasure } from '@/opportunity/useFinder';
import type { ReplySource } from '@/opportunity/walk';
import { getLesson, isLessonId, type LessonId, LessonIndexContext } from '@/resources/lesson';
import { keepMeasure, saveSetup, unsaveSetup, useSavedSetup } from '@/resources/savedSetups';
import { type OpportunityName, opportunityName, readOpportunity } from '@/review/address';

import { forgetAction, saveAction } from './bookmark';
import type { SavedProps } from './OpportunityList';

interface Input {
  /** The lesson's id, under which its set-ups are saved: none before one is picked. */
  readonly id: LessonId | undefined;
  /** The lesson as shipped, or the openings before one is picked: what Practice walks and a measure reads, by everyone's counts. */
  readonly shipped: Lesson;
  /** `shipped` as the person played against plays it (`personLesson`), or as shipped: its own set-ups' guides and numbers read its counts. */
  readonly counted: Lesson;
  /** The set-up the address opened, by name (`opportunityName`). */
  readonly opened: string | undefined;
  /** Names it anew in the address, once saved or forgotten. */
  readonly onRename: (opened: string) => void;
  /** The set-ups the learner saved in the guides at the board, and forgetting one. */
  readonly saved: SavedProps;
  /** The opponent's band in the lesson's counts. */
  readonly band: number | undefined;
  /** The guides the whole game goes through, whichever move is shown. */
  readonly path: GuidePath;
  /** The board's moves from the start, which a lesson set-up's meters count from (`guideSetup`). */
  readonly board: readonly Uci[];
  /** The learner is in Practice, whose run may be playing the opened set-up's walk. */
  readonly practicing: boolean;
  /** The set-up estimate's set-ups on this lesson, which open too. */
  readonly found: readonly SavedSetup[];
}

/** An opened set-up's guide, what its header shows, and how its measure is going. */
export interface OpenedSetup {
  readonly guide: OpportunityGuide;
  readonly meters: MeterValues;
  /** What its meters rest on, where it is a single game of the person played against. */
  readonly doubt?: Doubt;
  /** Saves or forgets it; none for a lesson's own set-up the learner hasn't saved, or a found one before a lesson is picked. */
  readonly bookmark?: IconAction;
  /** Its measure, while it runs or stopped short: a lesson's and a save's of the current revision need none. */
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
 * so it is measured once. One whose measure is outdated opens at once too, and
 * is measured again outside Practice, the new measure taking its place once
 * whole, unless its lesson fails to load. One saved against a person the learner has removed since isn't
 * measured: it stays as saved. Practice plays its walk once its lines are
 * whole. None where the name is none of these: the list shows.
 */
export function useOpenedSetup({
  id,
  shipped,
  counted,
  opened,
  onRename,
  saved,
  band,
  path,
  board,
  practicing,
  found,
}: Input): OpenedSetup | undefined {
  const ctrl = useController();
  const at = opened === undefined ? undefined : readOpportunity(opened);
  const seed = useLearnersSetup({ id, shipped, at, path, board, practicing, found });
  const { home, loading } = useHome(shipped, seed && at);
  // An old measure stays in Practice, where new lines would start the run again, no longer clean.
  // It stays in Explore too where its lesson fails to load: a new one couldn't be kept, so Practice
  // would show the old one again.
  const stays = !!seed?.measured && (practicing || !(home || loading));
  const measuring = !!seed && needsMeasure(seed) && !stays;
  const { setup, walked, whole, running, retry } = useSetupMeasure(
    measuring && !loading
      ? {
          line: seed.line,
          side: shipped.side,
          source: seed.source,
          lesson: home ?? shipped,
        }
      : undefined,
  );
  const shown = useMemo(
    () => seed && withMeasure(seed, { setup, walked, whole }),
    [seed, setup, walked, whole],
  );

  // A saved set-up's whole measure is kept, in place of the save that needed it, where it read
  // its lesson's guide.
  const keepIn = at?.from === 'saved' && measuring && home ? at.lesson : undefined;
  useEffect(() => {
    if (keepIn && shown && !needsMeasure(shown)) {
      void ctrl.fetch(keepMeasure, { lesson: keepIn, measured: shown });
    }
  }, [ctrl, keepIn, shown]);

  // Its walk keeps the book moves of the lesson it opened with until it closes, though saving it
  // changes `home`: others would restart the run, and end at other lines.
  const lines = shown?.measured ? treeOf(savedGuide(shown)) : undefined;
  const [held, setHeld] = useState<{ readonly lines: string; readonly home?: Lesson }>();
  const holds = lines !== undefined && held?.lines === lines;
  const walkHome = holds ? held.home : home;
  const walkable = lines !== undefined && (holds || !loading);
  if (walkable && !holds) setHeld({ lines, home });
  else if (!shown && held) setHeld(undefined);

  if (!at) return undefined;
  const { key } = at;
  if (!at.from) {
    const guide = opportunityGuide(counted, key, band);
    const everyones = opportunityGuide(shipped, key, band);
    const setup = guide && guideSetup(counted, band, board, guide);
    return (
      guide &&
      everyones && {
        guide,
        meters: setupMeters(setup),
        doubt: setup && metersDoubt(setup, guide, guide.cause?.reply),
        bookmark: saved.setups.some(({ setups }) => setups.some((save) => savedKey(save) === key))
          ? forgetAction(() => saved.onUnsave(key))
          : undefined,
        // By everyone's counts: a run meets each of the trap's lines, whoever is played against.
        walk: guideWalk(shipped, everyones),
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
    void ctrl.fetch(unsaveSetup, { key });
  };
  return {
    guide,
    meters: setupMeters(shown),
    doubt: metersDoubt(shown, guide, guide.cause?.reply),
    bookmark: at.from === 'saved' ? forgetAction(unsave) : saveAction(save, shown),
    measure: measuring ? { running: running || loading, retry } : undefined,
    // A walk filling in would restart the run at each new line.
    walk: walkable ? sourceWalk(shipped, guide, walkHome) : undefined,
    source: shown.source,
  };
}

/**
 * The lesson the opportunity `at` was saved or found in, whose guide its
 * measure reads and whose book moves its walk keeps, wherever its guide is
 * open: `shipped`, the openings, or else a lesson that loads. None where its
 * file fails to, or the app no longer has it.
 */
function useHome(shipped: Lesson, at: OpportunityName | undefined) {
  const index = use(LessonIndexContext);
  const name = at?.from && at.lesson;
  const other = name && name !== shipped.id && isLessonId(name) ? name : null;
  const { data, loading } = useDLE(getLesson, other);
  const here = name === shipped.id ? shipped : undefined;
  const openings =
    name === openingsId(shipped.side) ? openingsLesson(index, shipped.side) : undefined;
  return { home: data ?? here ?? openings, loading: !!other && loading };
}

/**
 * The learner's own set-up that the opportunity `at` names, saved or
 * found, while the game is where its line leads: in the lesson it names, in
 * another its line picks, goes through (`guidePath`) or still leads to, or at
 * the start, which leads to every lesson of its side. A saved one, which the list has from every
 * guide at the board, also where the game goes through its lesson's guide. A found one could be
 * saved, in a lesson its line doesn't lead to, as that lesson's. A saved one's measure
 * stays the same through Practice while it is open, though another tab puts a
 * new one in its place: new lines would start the run again.
 */
function useLearnersSetup({
  id,
  shipped,
  at,
  path,
  board,
  practicing,
  found,
}: Pick<Input, 'id' | 'shipped' | 'path' | 'board' | 'practicing' | 'found'> & {
  readonly at: OpportunityName | undefined;
}): SavedSetup | undefined {
  const index = use(LessonIndexContext);
  const save = useSavedSetup(at?.from === 'saved' ? at : undefined);
  // What the game had here before it left that lesson, or the finder's run stopped listing it.
  const [last, setLast] = useState<{ readonly opened: string; readonly setup: SavedSetup }>();
  /** Shows none, and forgets a measured one, which is a saved one: next time it opens as saved then. */
  const close = () => {
    if (last?.setup.measured) setLast(undefined);
    return undefined;
  };
  // The learner's move enters it: the other side is to move there.
  if (!at?.from || keyTurn(at.key) === shipped.side) return close();
  const opened = opportunityName(at);
  const before = last?.opened === opened ? last : undefined;
  const inIts = at.lesson === shipped.id;
  const had = before?.setup;
  const current =
    at.from === 'saved'
      ? save
      : ((inIts ? found.find((each) => savedKey(each) === at.key) : undefined) ?? had);
  const keeps =
    practicing &&
    current?.measured &&
    had?.measured &&
    sourceId(had.source) === sourceId(current.source);
  const setup = keeps ? had : current;
  if (!setup) return close();
  // Past the set-up, by whichever order, the game's own moves say which lessons it got to:
  // 1.d4 c6, then 2.e4.
  const lines = lineKeys(board).includes(at.key) ? [setup.line, board] : [setup.line];
  const leadsHere =
    inIts ||
    id === undefined ||
    (at.from === 'saved' && path.steps.some(({ guides }) => guides.includes(at.lesson))) ||
    lines.some((line) => leadsTo(index, guidePath(index, shipped.side, line), id));
  if (!leadsHere) return close();
  if (setup !== had) setLast({ opened, setup });
  return setup;
}
