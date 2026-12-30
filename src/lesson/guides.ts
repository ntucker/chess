/**
 * What the guides a game goes through (`guidePath` in ./openings.ts) say of
 * its positions and moves: the one place that reads several guides at once.
 * Example: 1.e4 e5 2.Nf3 Nf6 3.Bc4 Nc6 4.Ng5 plays 3.Bc4 in the
 * Boden-Kieseritzky, whose book move it is, and 4.Ng5 in the Italian.
 */
import type { BookLabel, BookLabels } from '@/analysis/quality';
import { keyPast, keyTurn, numberedMove, sanAt } from '@/game/replay';
import { groupBy } from '@/group';

import { cached } from './cache';
import { inCleanRun, lineGoesOn, linePlace } from './cleanRun';
import { uniqueSources } from './credits';
import { type Lesson, type LessonSource, type PositionKey, type Uci } from './lesson';
import {
  type GuidePath,
  homeAt,
  inGuideOrder,
  knownPath,
  type LessonIndex,
  type LoadedLessons,
  namedSince,
  nextPositions,
  openingAt,
  openingsLesson,
  pathAlone,
  type PathStep,
  pickedFrom,
  stepAfter,
} from './openings';
import { nextMoves } from './named';
import { bookLabel, entryWithMoves, guideMove } from './select';
import type { SharedGuide, SharedGuides } from './shared';

/** What one guide says of the positions a game gets to: its lesson, or its part of the shared file. */
export type GuideSource = Lesson | SharedGuide;

/** Whether `guide` is a whole lesson, whose lines can be followed past the position. */
export const isLesson = (guide: GuideSource): guide is Lesson => !('lineEnds' in guide);

/**
 * The guides a game goes through, with what is loaded of them. Its lessons are
 * in the form their reader takes: as shipped, or with the learner's saved
 * set-ups for the board (`playedGuides`).
 */
export interface GameGuides {
  readonly path: GuidePath;
  /** `openingsLesson` of the path's side, which speaks where the opening is picked. */
  readonly openings: Lesson;
  /** The lessons loaded, by id: at least those `neededGuides` names, unless a reader does without. */
  readonly lessons: LoadedLessons;
  /** The side's shared file, where `neededGuides` asks for it, with the learner's set-ups as in `lessons`. */
  readonly shared?: SharedGuides;
  /** The index `path` was found in, which says where a move off it leads. None where the game stays in one guide (`guideAlone`). */
  readonly index?: LessonIndex;
}

/** The guides `path` goes through, with the `lessons` and the `shared` file loaded of them. */
export const gameGuides = (
  index: LessonIndex,
  path: GuidePath,
  lessons: readonly Lesson[] = [],
  shared?: SharedGuides,
): GameGuides =>
  withLessons(
    { path, openings: openingsLesson(index, path.side), lessons: {}, shared, index },
    lessons,
  );

/** `guides` with `more` of their lessons loaded, and the openings those tell along the path (`knownPath`). */
export function withLessons(guides: GameGuides, more: readonly Lesson[]): GameGuides {
  const { index, path } = guides;
  const lessons = {
    ...guides.lessons,
    ...Object.fromEntries(more.map((lesson) => [lesson.id, lesson])),
  };
  return { ...guides, lessons, path: index ? knownPath(index, path, lessons) : path };
}

/**
 * What has to load before `path` can be shown: the lesson the page names, if one
 * is `named`, and at each position that of the opening the game is in. Where
 * several guides have moves, the side's shared file says what the others do;
 * where one has, its lesson loads too, though the game is in another that ends
 * there. A guide that only ends there loads nothing of its own: the shared file
 * says whether its line got there. A position where the opening is picked needs
 * nothing, and one the table of guides doesn't list only the lesson the game is in.
 */
export function neededGuides<Id extends string>({
  steps,
  named,
}: GuidePath<Id>): {
  readonly lessons: readonly Id[];
  readonly shared: boolean;
} {
  const lessons = new Set<Id>(
    steps.flatMap(({ opening, guides, ends, shared }) => [
      ...(opening === undefined ? [] : [opening]),
      // Unlisted, another guide has moves only where the game left them all and came back to it,
      // too rare to wait for.
      ...(shared || !ends ? [] : guides),
    ]),
  );
  if (named !== undefined) lessons.add(named);
  // The shared file is asked for the guides whose lessons aren't.
  const asked = steps.some(({ shared, guides, ends = [] }) =>
    [...(shared ? guides : []), ...ends].some((id) => !lessons.has(id)),
  );
  return { lessons: [...lessons], shared: asked };
}

/** `neededGuides` as text, to compare: what has loaded for one game shows another with the same. */
export function needsOf(path: GuidePath): string {
  const { lessons, shared } = neededGuides(path);
  return [...lessons, ...(shared ? [`shared ${path.side}`] : [])].join(' ');
}

/** All of a game of `line` in `lesson`'s guide alone, which its moves never leave: an opened opportunity's walk. */
export const guideAlone = (lesson: Lesson, line: readonly Uci[]): GameGuides => ({
  path: pathAlone(lesson.id, lesson.side, line),
  openings: lesson,
  lessons: { [lesson.id]: lesson },
});

/** The lesson `homeAt` names after `ply` moves; none before an opening is picked. */
export const homeLesson = (guides: GameGuides, ply: number) =>
  lessonOfId(guides, homeAt(guides.path, ply));

const lessonOfId = ({ lessons }: GameGuides, id: string | undefined): Lesson | undefined =>
  id === undefined ? undefined : lessons[id];

/**
 * The lesson whose rows, notes and name the page shows after `ply` moves: that of
 * the opening it names there, or the openings where it names none. Undefined
 * only for a reader that does without what `neededGuides` names, until it loads.
 */
export function shownLesson({ path, openings, lessons }: GameGuides, ply: number) {
  const id = openingAt(path, ply);
  return id === undefined ? openings : lessons[id];
}

/**
 * What each guide at the position after `ply` moves says there and of the moves from it, the first
 * guide's first: the one lookup of what the guides say. The openings' alone where one is picked,
 * or before the game gets to a guide.
 */
export const guidesAt = (guides: GameGuides, ply: number): readonly GuideSource[] =>
  guidesIn(guides, guides.path.steps[ply]);

function guidesIn(guides: GameGuides, step: PathStep): readonly GuideSource[] {
  if (step.picking || !step.guides.length) return [guides.openings];
  return step.guides.flatMap((id) => sourceOf(guides, id) ?? []);
}

/** What guide `id` says: its lesson where that is loaded, else what the shared file has of it. */
const sourceOf = ({ lessons, shared }: GameGuides, id: string): GuideSource | undefined =>
  lessons[id] ?? shared?.[id];

/** What the guides say at each position of the game with the board after `ply` moves (`movedFrom`). */
export const guidesAlong = (guides: GameGuides, ply: number): readonly (readonly GuideSource[])[] =>
  guides.path.steps.map((_, n) => movedFrom(guides, ply, n));

/**
 * What the guides say at the position after `n` moves, and of the move played there, with the board
 * after `ply`: `guidesAt`, or where an opening was picked on the way to the board, the guides the
 * game then got to, which have the moves that led to them. For the move that got there, also those
 * whose line it ends.
 */
function movedFrom(guides: GameGuides, ply: number, n: number): readonly GuideSource[] {
  const { path } = guides;
  const picked = path.steps[ply].picking ? undefined : pickedFrom(path, n);
  if (picked === undefined) return guidesAt(guides, n);
  const into = guidesAt(guides, picked);
  return picked === n + 1 ? [...into, ...endingWith(guides, picked)] : into;
}

/**
 * What each guide says whose line ends with the move into the position after `ply` moves, where
 * others go on. Example: 1.d4 d5 2.Nf3 Nf6 ends the Albin's, and goes on in the Anti-London's.
 */
function endingWith(guides: GameGuides, ply: number): readonly GuideSource[] {
  const { key, ends = [], guides: here } = guides.path.steps[ply];
  const from = guides.path.steps[ply - 1].key;
  return ends
    .filter((id) => !here.includes(id))
    .flatMap((id) => sourceOf(guides, id) ?? [])
    .filter((guide) => movesInto(guide, from, key).length);
}

/** The moves `guide` lists at `from` that lead to `key`. */
const movesInto = (guide: GuideSource, from: PositionKey, key: PositionKey) =>
  (guide.positions[from]?.moves ?? []).filter(({ uci }) => keyPast(from, uci) === key);

/** `guidesAt` for `key`, reached by a move from the position after `ply` moves, whether the game plays it or not. */
export const guidesAfter = (
  guides: GameGuides,
  ply: number,
  key: PositionKey,
): readonly GuideSource[] => {
  const { index, path, lessons } = guides;
  // While one is picked, the openings speak for each move too.
  return !index || path.steps[ply].picking
    ? guidesAt(guides, ply)
    : guidesIn(guides, stepAfter(index, path, ply, key, lessons));
};

/**
 * The title of the opening a game would go on in after a move to `key` from the position after
 * `ply` moves; undefined where it leaves every guide. Of a move of guide `from`, only where that
 * guide's line ends with it. Example: 3...Nc6 in the Boden-Kieseritzky ends its line, and goes on
 * in the Italian Game.
 */
export function goesOnIn(
  game: GameGuides,
  ply: number,
  key: PositionKey,
  from?: string,
): string | undefined {
  const { index, path, lessons } = game;
  if (!index) return undefined;
  const { picking, guides, ends, opening } = stepAfter(index, path, ply, key, lessons);
  // At a position the table doesn't list, no guide takes over from another, though the game may be
  // back in one it came through.
  if (picking || !ends || opening === undefined) return undefined;
  if (from !== undefined && (guides.includes(from) || !endsLineAt(game, from, key, ends)))
    return undefined;
  return index[opening].title;
}

/**
 * The moves a guide recommends at the position after `ply` moves, each with its
 * `bookLabel`: a book move of any guide's is one, whatever another calls it.
 */
export function bookMovesAt(guides: GameGuides, ply: number): ReadonlyMap<Uci, BookLabel> {
  const book = new Map<Uci, BookLabel>();
  const { key } = guides.path.steps[ply];
  for (const move of guidesAt(guides, ply).flatMap((guide) => guide.positions[key]?.moves ?? [])) {
    const label = bookLabel(move);
    if (label && book.get(move.uci) !== 'book') book.set(move.uci, label);
  }
  return book;
}

/** Each move of `line`'s label where a guide recommends it (`bookMovesAt`), undefined where none does. */
export const bookMoves = (guides: GameGuides, line: readonly Uci[]): BookLabels =>
  line.map((uci, n) => bookMovesAt(guides, n).get(uci));

/** The guides of a game in both forms its readers take, along the path the learner's set-ups give it. */
export interface GuidesPlayed {
  /** Its lessons as they ship, along `played`'s path. */
  readonly shipped: GameGuides;
  /** Its lessons with the learner's set-ups in them (`playedGuides`). */
  readonly played: GameGuides;
}

/**
 * The lessons, as shipped, whose opportunities the page lists after `ply` moves: `home`, the one the
 * page names, then the others loaded that go on from the position, by a set-up saved in them too, in
 * the index's order (`inGuideOrder`) whichever way the game came: the first speaks for a set-up that
 * several have. While an opening is picked, `home` alone.
 */
export function lessonsAt(
  { shipped, played }: GuidesPlayed,
  ply: number,
  home: Lesson,
): readonly Lesson[] {
  const { key, guides } = played.path.steps[ply];
  const { index } = played;
  const beside = (index ? inGuideOrder(index, new Set(guides)) : guides).flatMap((id) => {
    const own = played.lessons[id];
    return id !== home.id && own && entryWithMoves(own, key) ? (shipped.lessons[id] ?? []) : [];
  });
  // The same list from move to move, so what is worked out from it stays.
  return beside.length ? [home, ...beside] : cached(alone, home, '', () => [home]);
}
const alone = new WeakMap<Lesson, Map<string, readonly Lesson[]>>();

/** Which of the guides at the board the opportunity list is of: all, whichever the page names, or one, by id. */
export type GuideFilter = 'all' | 'home' | { readonly id: string };

/** Those of `lessons` that `filter` keeps, `home` the one the page names: all where the one chosen isn't among them. */
export function filterGuides<L extends { readonly shipped: Lesson }>(
  lessons: readonly L[],
  home: Lesson,
  filter: GuideFilter,
): readonly L[] {
  if (filter === 'all') return lessons;
  const id = filter === 'home' ? home.id : filter.id;
  const kept = lessons.filter(({ shipped }) => shipped.id === id);
  return kept.length ? kept : lessons;
}

/**
 * The guides, by id, whose line the last of the first `ply` moves of `line` played
 * to its end: a clean Practice run of each plays that move (`inCleanRun`), and
 * it ends where it led, though another guide may go on from there. So the Italian's isn't after
 * 1.e4 e5 2.Nf3 Nc6 3.Bc4 Bc5 4.b4, a move it only names as the Evans Gambit's.
 */
export function endedAt(guides: GameGuides, line: readonly Uci[], ply: number): readonly string[] {
  if (ply === 0) return [];
  const { steps, side } = guides.path;
  const { key, ends = [], guides: here } = steps[ply];
  const from = steps[ply - 1].key;
  const learner = keyTurn(from) === side;
  return [...new Set([...here, ...ends])].filter((id) => {
    const source = sourceOf(guides, id);
    const move = source && guideMove(source, from, line[ply - 1]);
    return !!move && inCleanRun(move, learner) && endsLineAt(guides, id, key, ends);
  });
}

/**
 * Whether a line of the guide `id` ends at `key`, where the table has one of each of `ends`. What
 * is loaded of the guide says so first, as a set-up of the learner's own may end its line there or
 * carry it on.
 */
function endsLineAt(
  guides: GameGuides,
  id: string,
  key: PositionKey,
  ends: readonly string[],
): boolean {
  const source = sourceOf(guides, id);
  if (!source) return ends.includes(id);
  if (isLesson(source)) return linePlace(source, key) === 'end';
  return !lineGoesOn(source, key) && (key in source.positions || ends.includes(id));
}

/** What the guides recommend where the learner played another move, and the opening the game goes on in. */
export interface LeftGuides {
  /**
   * The moves recommended there, numbered ("3.f4"), with the titles of the guides that recommend
   * them. None while one of them is a move the learner has still to find, as Practice holds a note
   * that names it (`nextMoves`): after 1.e4 e6 2.Nf3 c5, the French's 2...d5 may come next.
   */
  readonly recommended: readonly {
    readonly titles: readonly string[];
    readonly moves: readonly string[];
  }[];
  /** The title of the opening the move led to. */
  readonly goesOnIn: string;
}

/**
 * Where the last of the first `ply` moves of `line`, the learner's, is none the guides there
 * recommend, and goes on in another opening but in none of those; undefined for any other move.
 * Example: after 1.e4 e5 2.Nc3 Nf6, where the Vienna Gambit plays 3.f4, 3.Bc4 goes on in the
 * Bishop's System.
 */
export function leftGuidesAt(
  guides: GameGuides,
  line: readonly Uci[],
  ply: number,
): LeftGuides | undefined {
  const { steps, side } = guides.path;
  const from = steps[ply - 1];
  if (!from || from.picking || keyTurn(from.key) !== side) return undefined;
  const into = goesOnIn(guides, ply - 1, steps[ply].key);
  if (!into || bookMovesAt(guides, ply - 1).has(line[ply - 1])) return undefined;
  const plays = guidesAt(guides, ply - 1)
    .map((guide) => ({
      id: guide.id,
      title: guide.title,
      ucis: [...nextMoves(guide, from.key).moves],
    }))
    .filter(({ ucis }) => ucis.length);
  if (!plays.length || plays.some(({ id }) => steps[ply].guides.includes(id))) return undefined;
  // After any reply, listed or not, so that the answer stays the same once the opponent has played one.
  const recommendedUcis = plays.flatMap(({ ucis }) => ucis);
  const held = nextPositions(steps[ply].key).some((key) =>
    guidesAfter(guides, ply, key).some((guide) => {
      const { moves } = nextMoves(guide, key);
      return recommendedUcis.some((uci) => moves.has(uci));
    }),
  );
  const titles = (alike: typeof plays) => alike.map(({ title }) => title);
  if (held) return { recommended: [{ titles: titles(plays), moves: [] }], goesOnIn: into };
  const recommended = [...groupBy(plays, ({ ucis }) => ucis.join()).values()].map((alike) => ({
    titles: titles(alike),
    moves: alike[0].ucis.map((uci) => numberedMove(sanAt(from.key, uci), ply)),
  }));
  return { recommended, goesOnIn: into };
}

/**
 * The lesson whose line the game played to its end as the next guide, which the
 * page names after `ply` moves, went on; undefined where it came into that one
 * another way. Example: 3...Nc6 ends the Boden-Kieseritzky's 1.e4 e5 2.Nf3 Nf6
 * 3.Bc4 Nc6, which goes on as the Italian.
 */
export function wentOnFrom(
  guides: GameGuides,
  line: readonly Uci[],
  ply: number,
): { readonly lesson: Lesson; readonly ply: number } | undefined {
  const since = namedSince(guides.path, ply);
  const before = since > 0 ? openingAt(guides.path, since - 1) : undefined;
  const lesson = lessonOfId(guides, before);
  return lesson && endedAt(guides, line, since).includes(lesson.id)
    ? { lesson, ply: since }
    : undefined;
}

/**
 * Every source the page credits after `ply` moves: those of each guide whose rows and notes
 * it shows, of the one whose opportunities it lists, and of the openings the game came through.
 */
export function creditsAt(guides: GameGuides, ply: number): readonly LessonSource[] {
  const { openings, lessons, index, path } = guides;
  const { key, picking, guides: here } = path.steps[ply];
  const from = path.steps[ply - 1];
  // Those with a note on the last move, though their own line ends here.
  const noting = (from ? movedFrom(guides, ply, ply - 1) : []).filter((guide) =>
    movesInto(guide, from.key, key).some(({ notes }) => notes?.length),
  );
  const through = path.steps.slice(0, ply).flatMap(({ opening }) => opening ?? []);
  const ids = [
    openingAt(path, ply),
    ...here,
    homeAt(path, ply),
    ...noting.map(({ id }) => id),
    ...through,
  ];
  return uniqueSources([
    ...(picking || !here.length ? openings.sources : []),
    ...ids.flatMap((id) => (id && (lessons[id] ?? index?.[id])?.sources) || []),
  ]);
}
