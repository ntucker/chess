/**
 * What a candidate list says of the opportunities: the step each move takes
 * in a trap (`TrapStep`) and the rows of those moves nothing else lists. The
 * lesson's list and the review's guide list read them here, so a position
 * lists the same moves with the same captions in both.
 */
import { useDeferredValue, useMemo } from 'react';

import type { Opponent } from '@/opponent/opponent';
import { savedGuide, savedKey, type SavedSetup, type SetupsIn } from '@/opportunity/saved';
import { personLesson } from '@/profile/lesson';
import type { PersonGames } from '@/profile/person';

import {
  type LessonMode,
  listsOpportunities,
  listsOtherSteps,
  stepRows,
  withoutAnswersAt,
} from './guidance';
import { type GuidesPlayed, lessonsAt } from './guides';
import type { Lesson, PositionKey, Uci } from './lesson';
import { type CountedLesson, keptOpportunities, lessonOpportunities } from './opportunities';
import {
  guidePlace,
  isWayToTrap,
  type OpportunityGuide,
  opportunitySteps,
  sourcesBeside,
  type StepSources,
  type TrapStep,
  withOdds,
} from './opportunityGuide';
import { type Candidate, opponentBand } from './select';
import type { LessonView } from './view';

/** No moves that serve an opportunity, the same each render. */
const NO_STEPS: ReadonlyMap<Uci, TrapStep> = new Map();
/** No rows, the same each render. */
const NO_ROWS: readonly Candidate[] = [];

/**
 * The steps of the list at `view`'s position, which `line` reaches, each
 * that leads to a trap or sets one with its odds (`useOdds`), the rows of
 * those moves that neither the guide nor `top` (Stockfish's rows the list
 * shows) lists, and where the board is in the `opened` guide. None without a
 * `view`; `mode` and `picking` say which show (`listsOpportunities`,
 * `listsOtherSteps`), and none names a move that may answer one of the
 * `withheld` positions (`withoutAnswersAt`).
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
  /** Where the steps come from, besides `opened` (`useStepSources`); of a move's several, the first's shows. */
  readonly sources: readonly StepSources[] | undefined;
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
    () => (opened ? sources?.map((source) => sourcesBeside(source, opened)) : sources),
    [sources, opened],
  );
  const others = view && listsOtherSteps(mode, picking) ? beside : undefined;
  const cue = view?.cue;
  const all = useMemo(
    () =>
      others && keys
        ? others.reduce(
            (steps, source) => opportunitySteps(source, keys, cue, steps, opened),
            openedSteps,
          )
        : openedSteps,
    [others, keys, cue, openedSteps, opened],
  );
  const counted = useOdds(all, others, line);
  const steps = useMemo(
    () => (withheld && view ? withoutAnswersAt(view.key, counted, withheld) : counted),
    [counted, withheld, view],
  );
  const rows = useMemo(
    () => (view ? stepRows(view.key, steps, [...view.candidates, ...top]) : NO_ROWS),
    [view, steps, top],
  );
  return { place, steps, stepRows: rows };
}

/**
 * The lessons whose opportunities the page lists at the board's position after `ply` moves of
 * `guides`, `home` the one it names (`lessonsAt`), each as the `person` played against plays it, in
 * the `opponent`'s band.
 */
export function useCountedLessons({
  guides,
  ply,
  home,
  person,
  opponent,
}: {
  readonly guides: GuidesPlayed;
  readonly ply: number;
  readonly home: Lesson;
  readonly person: PersonGames | undefined;
  readonly opponent: Opponent;
}): readonly CountedLesson[] {
  const lessons = useMemo(() => lessonsAt(guides, ply, home), [guides, ply, home]);
  return useMemo(
    () =>
      lessons.map((shipped) => ({
        shipped,
        lesson: person ? personLesson(shipped, person.games) : shipped,
        band: opponentBand(shipped, opponent),
      })),
    [lessons, person, opponent],
  );
}

/**
 * Where the candidate list's steps come from besides an opened guide (`opportunitySteps`):
 * each of `lessons` (`useCountedLessons`), with the guides of the learner's `saved` set-ups in it
 * and of the set-up estimate's (`found`) they haven't saved. One saved in several lessons is in
 * each, as its lines there may get to it by other moves.
 * Undefined until after the screen shows, on its first render too, since a big lesson's routes
 * (`opportunityRoutes`) take a moment the first time.
 */
export function useStepSources(
  lessons: readonly CountedLesson[],
  saved: readonly SetupsIn[],
  found?: SetupsIn,
): readonly StepSources[] | undefined {
  const sources = useMemo(() => {
    const isSaved = new Set(saved.flatMap(({ setups }) => setups.map(savedKey)));
    const isUnsaved = (setup: SavedSetup) => !isSaved.has(savedKey(setup));
    const own = found ? [...saved, { ...found, setups: found.setups.filter(isUnsaved) }] : saved;
    return lessons.map(({ shipped: { id }, lesson, band }): StepSources => ({
      lesson,
      band,
      guides: own.flatMap((of) =>
        of.lesson.id === id ? of.setups.map((setup) => savedGuide(setup)) : [],
      ),
    }));
  }, [lessons, saved, found]);
  // From null: React doesn't defer to an undefined start.
  const deferred = useDeferredValue(sources, null);
  // Never the last lesson's or band's, whose shares the list would show, while the new one's are
  // worked out. A lesson listed before stays as another loads beside it.
  return useMemo(() => {
    const kept = deferred?.filter(({ lesson, band }) =>
      sources.some((source) => source.lesson === lesson && source.band === band),
    );
    if (!kept?.length) return undefined;
    return kept.length === deferred!.length ? deferred! : kept;
  }, [deferred, sources]);
}

/**
 * `steps`, the moves' at the board after `line`, with the odds of each that
 * leads to a trap or sets one (`withOdds`), from the opportunity lists of
 * `sources`: at once where they are already worked out (`keptOpportunities`),
 * else after the board shows, as the list is, since a big lesson's walk
 * takes a moment.
 */
function useOdds(
  steps: ReadonlyMap<Uci, TrapStep>,
  sources: readonly StepSources[] | undefined,
  line: readonly Uci[],
): ReadonlyMap<Uci, TrapStep> {
  // Only such a move gets any, so without one there is nothing to walk for.
  const ways = [...steps.values()].some(isWayToTrap);
  const asked = useMemo(
    () => (sources && ways ? { sources, line } : undefined),
    [sources, ways, line],
  );
  const shown = useDeferredValue(asked, undefined);
  const kept = !!asked?.sources.every(({ lesson, band }) =>
    keptOpportunities(lesson, band, asked.line),
  );
  // Walk only once the deferred value catches up with the board: until then it is another position's.
  const ready = kept || shown === asked ? asked : undefined;
  return useMemo(() => {
    let told = steps;
    for (const { lesson, band } of ready?.sources ?? []) {
      // A lesson's walk is long, so none for odds that all are told.
      if (![...told.values()].some((step) => isWayToTrap(step) && !step.odds)) break;
      told = withOdds(told, lessonOpportunities(lesson, band, ready!.line).ahead);
    }
    return told;
  }, [ready, steps]);
}
