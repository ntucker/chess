import { Endpoint, Values } from '@data-client/rest';

import { readStorage, storageKey, writeStorage } from '@/context/storage';
import { COLORS } from '@/game/replay';
import type { PositionKey } from '@/lesson/lesson';
import { openingsId } from '@/lesson/openings';
import {
  type Mark,
  parseProgress,
  type SavedProgress,
  UNTOUCHED,
  withMark,
} from '@/progress/progress';

import { KeptEntity } from './keptEntity';
import { LESSONS } from './lesson';
import { StorageSync } from './storageSync';

/** Where the progress is saved, as JSON (`SavedProgress`). */
const KEY = storageKey('progress');

/** One lesson's progress (src/progress/progress.ts): the positions with each mark. */
export class LessonProgress extends KeptEntity {
  readonly lesson: string = '';
  readonly seen: readonly string[] = [];
  readonly passed: readonly string[] = [];

  pk() {
    return this.lesson;
  }

  static key = 'LessonProgress';
}

const saved = (): SavedProgress => parseProgress(readStorage(KEY) ?? '{}');

const progressOf = (progress: SavedProgress, lesson: string) => ({
  lesson,
  ...(progress[lesson] ?? UNTOUCHED),
});

/** Every shipped lesson, and each side's openings before one is picked, where a found set-up's guide earns marks. */
const EVERY_LESSON = [...Object.keys(LESSONS), ...COLORS.map(openingsId)];

/**
 * The progress of each of `EVERY_LESSON` in `progress`, by lesson id, untouched ones
 * too. `addMark` answers with one lesson's progress, and the store can update
 * it only where `getProgress` already lists that lesson, so without the
 * untouched ones a lesson's first mark would not show.
 */
const everyLesson = (progress: SavedProgress) =>
  Object.fromEntries(EVERY_LESSON.map((lesson) => [lesson, progressOf(progress, lesson)]));

/**
 * The learner's progress in every lesson, by lesson id, read from the
 * device: one read serves the lesson played and the start position, whose
 * rows show those of every opening they lead to. It changes only by `addMark`,
 * or by another tab saving (`ProgressSync`).
 *
 * ```ts
 * const { seen, passed } = useSuspense(getProgress)['caro-kann'];
 * ```
 */
export const getProgress = new Endpoint(async () => everyLesson(saved()), {
  schema: new Values(LessonProgress),
  name: 'getProgress',
  dataExpiryLength: Infinity,
});

/**
 * Marks `key` in the lesson `lesson`: Explore showed it (`seen`), or a clean
 * run reached it as a line's end (`passed`). It adds the mark to what the
 * device has saved at that moment, so marks another tab saved are kept.
 *
 * ```ts
 * ctrl.fetch(addMark, { lesson: 'caro-kann', mark: 'seen', key });
 * ```
 */
export const addMark = new Endpoint(
  async ({ lesson, mark, key }: { lesson: string; mark: Mark; key: PositionKey }) => {
    const before = saved();
    const after = withMark(before, lesson, mark, key);
    if (after !== before) writeStorage(KEY, JSON.stringify(after));
    return progressOf(after, lesson);
  },
  { schema: LessonProgress, sideEffect: true, name: 'addMark' },
);

/**
 * Takes in the progress another tab saves, so each tab shows the marks
 * earned in all of them (`StorageSync`). It sets getProgress's answer, not
 * only its entities: a tab that hasn't read the progress yet then has it,
 * rather than reading it again.
 */
export class ProgressSync extends StorageSync {
  constructor() {
    super(KEY, (controller) => controller.setResponse(getProgress, everyLesson(saved())));
  }
}
