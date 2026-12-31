import { useDLE, useFetch, useSuspense } from '@data-client/react';
import { Endpoint } from '@data-client/rest';
import { createContext, use, useMemo, useState } from 'react';

import INDEX from '@/assets/lessons/index.json';
import { explainLoadFailure } from '@/files/newVersion';
import { type Color, opposite } from '@/game/replay';
import { type Lesson, type PositionKey, readLesson, type Uci } from '@/lesson/lesson';
import { gameGuides, type GameGuides, isLesson, neededGuides, withLessons } from '@/lesson/guides';
import { facingIds, type FacingGuides } from '@/lesson/facing';
import type { FacingPart, FacingParts } from '@/lesson/facingPart';
import { type GuidePath, guidePath, type LessonIndex } from '@/lesson/openings';
import { bookLabel } from '@/lesson/select';
import type { SharedGuides } from '@/lesson/shared';
import { loadOnce } from '@/maia/loadOnce';

import { lessonData, LESSONS_DOWNLOAD } from './lessonData';

/**
 * Every lesson the app ships, by id: one static file each, loaded only when
 * asked for and read with `lessonData`. Metro needs a literal path in each
 * `import()`.
 */
export const LESSONS = {
  'caro-kann': () => import('@/assets/lessons/caro-kann.lesson'),
  slav: () => import('@/assets/lessons/slav.lesson'),
  'anti-london': () => import('@/assets/lessons/anti-london.lesson'),
  london: () => import('@/assets/lessons/london.lesson'),
  'ruy-lopez': () => import('@/assets/lessons/ruy-lopez.lesson'),
  sicilian: () => import('@/assets/lessons/sicilian.lesson'),
  'bc4-system': () => import('@/assets/lessons/bc4-system.lesson'),
  albin: () => import('@/assets/lessons/albin.lesson'),
  'open-game': () => import('@/assets/lessons/open-game.lesson'),
  'queens-gambit': () => import('@/assets/lessons/queens-gambit.lesson'),
  french: () => import('@/assets/lessons/french.lesson'),
  'anti-sicilian': () => import('@/assets/lessons/anti-sicilian.lesson'),
  italian: () => import('@/assets/lessons/italian.lesson'),
  'kings-indian': () => import('@/assets/lessons/kings-indian.lesson'),
  'boden-kieseritzky': () => import('@/assets/lessons/boden-kieseritzky.lesson'),
  stafford: () => import('@/assets/lessons/stafford.lesson'),
  lucchini: () => import('@/assets/lessons/lucchini.lesson'),
  berlin: () => import('@/assets/lessons/berlin.lesson'),
  'evans-gambit': () => import('@/assets/lessons/evans-gambit.lesson'),
  'vienna-gambit': () => import('@/assets/lessons/vienna-gambit.lesson'),
  'tennison-gambit': () => import('@/assets/lessons/tennison-gambit.lesson'),
  'leonhardt-gambit': () => import('@/assets/lessons/leonhardt-gambit.lesson'),
  'blackmar-diemer': () => import('@/assets/lessons/blackmar-diemer.lesson'),
  scandinavian: () => import('@/assets/lessons/scandinavian.lesson'),
};

export type LessonId = keyof typeof LESSONS;

/** Whether `id` names a lesson, as an address's `lesson=` may not. */
export const isLessonId = (id: string): id is LessonId => Object.hasOwn(LESSONS, id);

/**
 * What the start position shows of each lesson before it loads, in the order
 * it lists them (src/lesson/openings.ts). The importer writes it beside the
 * lesson files, and src/resources/lesson.test.ts holds it to them.
 */
export const LESSON_INDEX = INDEX as LessonIndex<LessonId>;

/**
 * The lesson index the openings page reads: `LESSON_INDEX`, unless a
 * provider gives another. Tests give a small fixture index
 * (src/lesson/openings.fixture.ts), so a new lesson changes none of them.
 * It stands in for the index alone: `getLesson` still loads shipped files.
 *
 * ```ts
 * const index = use(LessonIndexContext);
 * ```
 */
export const LessonIndexContext = createContext(LESSON_INDEX);

/**
 * The lesson for one opening (see src/lesson/lesson.ts). It ships with the
 * app and never changes, so its file loads when asked for and is then kept
 * for as long as the app runs. On the web that fails with a NewVersionError
 * once a newer deploy has removed the file.
 *
 * ```ts
 * const lesson = useSuspense(getLesson, 'caro-kann');
 * ```
 */
export const getLesson = new Endpoint((id: LessonId) => loadLesson(id), {
  name: 'getLesson',
  dataExpiryLength: Infinity,
});

/**
 * Several lessons, those a game needs (`neededGuides`), each the same object
 * `getLesson` gives.
 *
 * ```ts
 * const lessons = useSuspense(getLessons, ['boden-kieseritzky', 'italian']);
 * ```
 */
export const getLessons = new Endpoint(
  (ids: readonly LessonId[]) => Promise.all(ids.map((id) => loadLesson(id))),
  { name: 'getLessons', dataExpiryLength: Infinity },
);

/** Each lesson's file, read once, so both endpoints answer with one object. */
const loadLesson = loadOnce(readLessonFile);

/**
 * `id`'s lesson, for a page that asks many: `getLesson` keeps what it reads.
 * Android reads the file anew each time. On the web it is a module, so the
 * browser keeps it and gives the same object again.
 */
export async function readLessonFile(id: LessonId): Promise<Lesson> {
  return readLesson(await fileData(LESSONS[id]));
}

/** Each side's shared file, loaded as a lesson is. */
export const SHARED: Record<Color, FileImport> = {
  white: () => import('@/assets/lessons/shared/white.lesson'),
  black: () => import('@/assets/lessons/shared/black.lesson'),
};

/**
 * What `side`'s guides say of the positions several of them have moves for
 * (src/lesson/shared.ts): there, every guide's moves without loading their
 * lessons. Ships and loads as a lesson does.
 *
 * ```ts
 * const shared = useSuspense(getShared, 'white');
 * ```
 */
export const getShared = new Endpoint(
  // Trusted: src/resources/lesson.test.ts holds each file to the lesson files.
  async (side: Color) => (await fileData(SHARED[side])) as SharedGuides,
  { name: 'getShared', dataExpiryLength: Infinity },
);

/** What each lesson says to the other side, loaded as a lesson is. */
export const FACING: Record<LessonId, FileImport> = {
  'caro-kann': () => import('@/assets/lessons/facing/caro-kann.lesson'),
  slav: () => import('@/assets/lessons/facing/slav.lesson'),
  'anti-london': () => import('@/assets/lessons/facing/anti-london.lesson'),
  london: () => import('@/assets/lessons/facing/london.lesson'),
  'ruy-lopez': () => import('@/assets/lessons/facing/ruy-lopez.lesson'),
  sicilian: () => import('@/assets/lessons/facing/sicilian.lesson'),
  'bc4-system': () => import('@/assets/lessons/facing/bc4-system.lesson'),
  albin: () => import('@/assets/lessons/facing/albin.lesson'),
  'open-game': () => import('@/assets/lessons/facing/open-game.lesson'),
  'queens-gambit': () => import('@/assets/lessons/facing/queens-gambit.lesson'),
  french: () => import('@/assets/lessons/facing/french.lesson'),
  'anti-sicilian': () => import('@/assets/lessons/facing/anti-sicilian.lesson'),
  italian: () => import('@/assets/lessons/facing/italian.lesson'),
  'kings-indian': () => import('@/assets/lessons/facing/kings-indian.lesson'),
  'boden-kieseritzky': () => import('@/assets/lessons/facing/boden-kieseritzky.lesson'),
  stafford: () => import('@/assets/lessons/facing/stafford.lesson'),
  lucchini: () => import('@/assets/lessons/facing/lucchini.lesson'),
  berlin: () => import('@/assets/lessons/facing/berlin.lesson'),
  'evans-gambit': () => import('@/assets/lessons/facing/evans-gambit.lesson'),
  'vienna-gambit': () => import('@/assets/lessons/facing/vienna-gambit.lesson'),
  'tennison-gambit': () => import('@/assets/lessons/facing/tennison-gambit.lesson'),
  'leonhardt-gambit': () => import('@/assets/lessons/facing/leonhardt-gambit.lesson'),
  'blackmar-diemer': () => import('@/assets/lessons/facing/blackmar-diemer.lesson'),
  scandinavian: () => import('@/assets/lessons/facing/scandinavian.lesson'),
};

/**
 * What each of the lessons `ids` says to the other side (src/lesson/facingPart.ts), by id. Ships
 * and loads as a lesson does, each a small part of one.
 */
export const getFacing = new Endpoint(
  async (ids: readonly LessonId[]): Promise<FacingParts> => {
    const parts = await Promise.all(ids.map((id) => loadFacing(id)));
    return Object.fromEntries(parts.map((part) => [part.id, part]));
  },
  { name: 'getFacing', dataExpiryLength: Infinity },
);

/** Each part's file, read once. Trusted, as the shared files are. */
const loadFacing = loadOnce(async (id: LessonId) => (await fileData(FACING[id])) as FacingPart);

/** What imports a file of assets/lessons, as Metro makes it a module (src/types/lesson.d.ts). */
type FileImport = () => Promise<{ readonly default: unknown }>;

/** The data in the file `load` imports; on the web a NewVersionError once a newer deploy has removed it. */
async function fileData(load: FileImport): Promise<unknown> {
  const file = await load().catch(async (error: unknown) => {
    throw await explainLoadFailure(error);
  });
  return lessonData(file.default);
}

/**
 * The guides `path` goes through (`guidePath`), once what it needs of them has
 * loaded (`neededGuides`; it suspends meanwhile): the same object while `path`
 * stays.
 *
 * ```ts
 * const guides = useLoadedGuides(guidePath(index, side, moves));
 * ```
 */
export function useLoadedGuides(path: GuidePath<LessonId>): GameGuides {
  const index = use(LessonIndexContext);
  const [ids, side] = argsOf(path);
  // Asked for beside the lessons, rather than once they have loaded.
  useFetch(getShared, side);
  const lessons = useSuspense(getLessons, ids);
  const shared = useSuspense(getShared, side);
  return useMemo(() => gameGuides(index, path, lessons, shared), [index, path, lessons, shared]);
}

/**
 * `useLoadedGuides` without waiting, for a `path` beside a game whose guides are
 * `loaded`: with those alone until its own have loaded, or where one can't. None
 * without a `path`.
 */
export function useGuidesOnceLoaded(
  path: GuidePath<LessonId> | undefined,
  loaded: GameGuides,
): GameGuides | undefined {
  const index = use(LessonIndexContext);
  const [ids, side] = argsOf(path);
  const { data: lessons } = useDLE(getLessons, ids);
  const { data: shared } = useDLE(getShared, side);
  return useMemo(() => {
    if (!path) return undefined;
    const known = Object.values(loaded.lessons).flatMap((lesson) => lesson ?? []);
    return gameGuides(index, path, [...known, ...(lessons ?? [])], shared ?? loaded.shared);
  }, [index, path, lessons, shared, loaded]);
}

/**
 * `guides` with the lesson of every guide at a position of the game that the learner has `saved` a
 * set-up in, once they have loaded: only a lesson tells of the learner's own moves what follows
 * them, such as whether every line past one is passed.
 *
 * ```ts
 * const own = useSavedGuides(guides, (id) => savedIn(id).length > 0);
 * ```
 */
export const useSavedGuides = (guides: GameGuides, saved: (id: string) => boolean): GameGuides =>
  useLessonsToo(
    guides,
    guides.path.steps.flatMap((step) => [...step.guides, ...(step.ends ?? [])].filter(saved)),
  );

/**
 * `guides` with the lessons of the others at the position after `ply` moves too, once they have
 * loaded: their rows then say what only a lesson tells, like how often the opponent falls into a
 * trap past them. Only where lessons download (`LESSONS_DOWNLOAD`): elsewhere loading one holds up
 * the app, so `guides` stays as it is, as it does with no `ply`.
 *
 * ```ts
 * const beside = useGuidesBeside(guides, ply);
 * ```
 */
export const useGuidesBeside = (guides: GameGuides, ply?: number): GameGuides =>
  useLessonsToo(guides, LESSONS_DOWNLOAD && ply !== undefined ? guides.path.steps[ply].guides : []);

/**
 * What the other side's guides say of the game of `line`, `own` being the path of the learner's,
 * once their parts have loaded (`getFacing`): nothing waits for them, and where they can't
 * load the page shows the learner's guides alone. Undefined until then, and with nothing asked unless `shown`.
 *
 * ```ts
 * const facing = useFacingGuides(guides.path, moves, showsFacing(mode));
 * ```
 */
export function useFacingGuides(
  own: GuidePath,
  line: readonly Uci[],
  shown: boolean,
): FacingGuides | undefined {
  const index = use(LessonIndexContext);
  const path = shown ? guidePath(index, opposite(own.side), line) : undefined;
  // `GameGuides` holds the index's ids as text.
  const ids = path ? facingIds(path, own as GuidePath<LessonId>) : [];
  const { data } = useDLE(getFacing, ids.length ? ids : null);
  // Those loaded last stay while a move to one more guide loads it (react.dev, "storing information
  // from previous renders").
  const [loaded, setLoaded] = useState(data);
  if (data && data !== loaded) setLoaded(data);
  const parts = ids.length ? (data ?? loaded) : undefined;
  return useMemo(() => path && parts && { index, path, parts }, [index, path, parts]);
}

/** `guides` with the lessons `ids` too, once they have loaded. Nothing waits for them. */
function useLessonsToo(guides: GameGuides, ids: readonly string[]): GameGuides {
  const others = [...new Set(ids)].filter((id) => !guides.lessons[id]);
  // The ids of the index, which `GameGuides` holds as text.
  const { data } = useDLE(getLessons, others.length ? (others as LessonId[]) : null);
  return useMemo(() => (data ? withLessons(guides, data) : guides), [guides, data]);
}

/** What `getLessons` and `getShared` ask for of `path`; null asks nothing. */
function argsOf(path?: GuidePath<LessonId>) {
  if (!path) return [null, null] as const;
  const { lessons, shared } = neededGuides(path);
  return [lessons.length ? lessons : null, shared ? path.side : null] as const;
}

/** What teaches moves: a lesson, or a side's guides at the positions they share (`getShared`). */
export type TaughtBy = LessonId | Color;

/** The moves taught in a position, the main one first, each with the lessons that teach it. */
export type TaughtMoves = Readonly<Record<Uci, readonly LessonId[]>>;

/**
 * The moves `from` teaches, by position. It reads the file past the store and
 * `loadLesson`, which would keep it: on Android a page that asks several lessons
 * would hold megabytes of each, more than a phone has room for.
 */
export const getTaughtMoves = new Endpoint(
  async (from: TaughtBy): Promise<Readonly<Record<PositionKey, TaughtMoves>>> => {
    const guides = isSide(from) ? await getShared(from) : { [from]: await readLessonFile(from) };
    const taught: Record<PositionKey, Record<Uci, LessonId[]>> = {};
    for (const [id, guide] of Object.entries(guides)) {
      // Of the positions around the shared ones, the shared file may leave out moves.
      for (const key of Object.keys(isLesson(guide) ? guide.positions : guide.lineEnds)) {
        for (const move of guide.positions[key].moves)
          if (bookLabel(move)) ((taught[key] ??= {})[move.uci] ??= []).push(id as LessonId);
      }
    }
    return taught;
  },
  { name: 'getTaughtMoves', dataExpiryLength: Infinity },
);

const isSide = (from: TaughtBy): from is Color => from === 'white' || from === 'black';
