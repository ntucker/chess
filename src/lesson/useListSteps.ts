/**
 * What a candidate list says of the opportunities: the step each move takes
 * in a trap (`TrapStep`) and the rows of those moves nothing else lists. The
 * lesson's list and the review's guide list read them here, so a position
 * lists the same moves with the same captions in both.
 */
import { useDeferredValue, useMemo } from 'react';

import { type SavedSetup, savedGuide, savedKey } from '@/opportunity/saved';

import { type LessonMode, listsOpportunities, listsOtherSteps, stepRows } from './guidance';
import type { Lesson, PositionKey, Uci } from './lesson';
import { keptOpportunities, lessonOpportunities } from './opportunities';
import {
  guidePlace,
  type OpportunityGuide,
  opportunitySteps,
  sourcesBeside,
  type StepSources,
  type TrapStep,
  withChances,
} from './opportunityGuide';
import { type Candidate, moveCandidates } from './select';
import type { LessonView } from './view';

/** No moves that serve an opportunity, the same each render. */
const NO_STEPS: ReadonlyMap<Uci, TrapStep> = new Map();
/** No rows, the same each render. */
const NO_ROWS: readonly Candidate[] = [];
/** No set-ups found, the same each render. */
const NO_SETUPS: readonly SavedSetup[] = [];

/**
 * The steps of the list at `view`'s position, which `line` reaches, each
 * that leads to an opportunity with its chance (`useChances`), the rows of
 * those moves that neither the guide nor `top` (Stockfish's rows the list
 * shows) lists, and where the board is in the `opened` guide. None without a
 * `view`; `mode` and `picking` say which show (`listsOpportunities`,
 * `listsOtherSteps`), and a move that leads to one of the `withheld`
 * positions says nothing yet, since its step can name the answer there
 * ("Then Nxe4!").
 */
export function useListSteps({
  view,
  line,
  mode,
  picking,
  sources,
  opened,
  top = NO_ROWS,
  withheld,
}: {
  readonly view: LessonView | undefined;
  readonly line: readonly Uci[];
  readonly mode: LessonMode;
  readonly picking: boolean;
  /** Where the steps come from, besides `opened` (`useStepSources`). */
  readonly sources: StepSources | undefined;
  /** The opened opportunity's guide. */
  readonly opened?: OpportunityGuide;
  readonly top?: readonly Candidate[];
  readonly withheld?: ReadonlySet<PositionKey>;
}) {
  const keys = useMemo(() => view?.keys.slice(0, view.ply + 1), [view]);
  const place = useMemo(() => opened && keys && guidePlace(opened, keys), [opened, keys]);
  // The opened guide's steps come first: it is the trap the learner chose.
  const openedSteps = (listsOpportunities(mode) && place?.steps) || NO_STEPS;
  const beside = useMemo(
    () => (sources && opened ? sourcesBeside(sources, opened) : sources),
    [sources, opened],
  );
  const others = view && listsOtherSteps(mode, picking) ? beside : undefined;
  const cue = view?.cue;
  const all = useMemo(
    () => (others && keys ? opportunitySteps(others, keys, cue, openedSteps, opened) : openedSteps),
    [others, keys, cue, openedSteps, opened],
  );
  const steps = useMemo(() => {
    if (!withheld || !view) return all;
    const silent = moveCandidates(view.key, [...all.keys()]).filter(({ next }) =>
      withheld.has(next),
    );
    // The same steps while none is withheld, so nothing built from them is built again.
    if (!silent.length) return all;
    const told = new Map(all);
    for (const { move } of silent) told.delete(move.uci);
    return told;
  }, [all, withheld, view]);
  const rows = useMemo(
    () => (view ? stepRows(view.key, steps, [...view.candidates, ...top]) : NO_ROWS),
    [view, steps, top],
  );
  return { place, steps: useChances(steps, others, line), stepRows: rows };
}

/**
 * Where the candidate list's steps come from besides an opened guide
 * (`opportunitySteps`): the lesson as `shipped`, in the opponent's `band`, and
 * the guides of the learner's `saved` set-ups, then of the set-up estimate's
 * (`found`) not saved, as the opportunity list lists each set-up once.
 * Undefined until after the screen shows, on its first render too, since a big
 * lesson's routes (`opportunityRoutes`) take a moment the first time.
 */
export function useStepSources(
  shipped: Lesson | undefined,
  band: number | undefined,
  saved: readonly SavedSetup[],
  found: readonly SavedSetup[] = NO_SETUPS,
): StepSources | undefined {
  const sources = useMemo(() => {
    if (!shipped) return undefined;
    const savedKeys = new Set(saved.map(savedKey));
    const unsaved = found.filter((setup) => !savedKeys.has(savedKey(setup)));
    return { lesson: shipped, band, guides: [...saved, ...unsaved].map(savedGuide) };
  }, [shipped, band, saved, found]);
  // From null: React doesn't defer to an undefined start.
  const deferred = useDeferredValue(sources, null);
  // Never the last lesson's while the new one's are worked out.
  return deferred && deferred.lesson === shipped ? deferred : undefined;
}

/**
 * `steps`, the moves' at the board after `line`, with the chance on each that
 * leads to an opportunity (`withChances`), from the opportunity list in
 * `sources`' band: at once where the list is already worked out (`keptOpportunities`),
 * else after the board shows, as the list is, since a big lesson's walk
 * takes a moment.
 */
function useChances(
  steps: ReadonlyMap<Uci, TrapStep>,
  sources: StepSources | undefined,
  line: readonly Uci[],
): ReadonlyMap<Uci, TrapStep> {
  const lesson = sources?.lesson;
  const band = sources?.band;
  // Only a move that leads to an opportunity gets one, so without any there is nothing to walk for.
  const leads = [...steps.values()].some(({ kind }) => kind === 'leads');
  const asked = useMemo(
    () => (lesson && leads ? { lesson, band, line } : undefined),
    [lesson, leads, band, line],
  );
  const shown = useDeferredValue(asked, undefined);
  const kept = asked && keptOpportunities(asked.lesson, asked.band, asked.line);
  // Walk only once the deferred value catches up with the board: until then it is another position's.
  const walked = useMemo(
    () =>
      shown && shown === asked && kept === undefined
        ? lessonOpportunities(shown.lesson, shown.band, shown.line)
        : undefined,
    [shown, asked, kept],
  );
  const reachAfter = (kept ?? walked)?.reachAfter;
  return useMemo(() => (reachAfter ? withChances(steps, reachAfter) : steps), [reachAfter, steps]);
}
