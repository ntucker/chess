/**
 * What the guides a game goes through (`guidePath` in ./openings.ts) say of
 * its positions and moves: the one place that reads several guides at once.
 * Example: 1.e4 e5 2.Nf3 Nf6 3.Bc4 Nc6 4.Ng5 plays 3.Bc4 in the
 * Boden-Kieseritzky, whose book move it is, and 4.Ng5 in the Italian.
 */
import type { BookLabel, BookLabels } from '@/analysis/quality';
import { keyTurn } from '@/game/replay';

import { inCleanRun, linePlace } from './cleanRun';
import { uniqueSources } from './credits';
import type { Lesson, LessonMove, LessonSource, PositionKey, Uci } from './lesson';
import {
  type GuidePath,
  homeAt,
  type LessonIndex,
  namedSince,
  openingAt,
  openingFrom,
  openingsLesson,
  pathAlone,
} from './openings';
import { bookLabel, guideMove } from './select';
import type { SharedGuides } from './shared';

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
  readonly lessons: Readonly<Partial<Record<string, Lesson>>>;
  /** The side's shared file, where `neededGuides` asks for it. */
  readonly shared?: SharedGuides;
}

/** The guides `path` goes through, with the `lessons` and the `shared` file loaded of them. */
export const gameGuides = (
  index: LessonIndex,
  path: GuidePath,
  lessons: readonly Lesson[] = [],
  shared?: SharedGuides,
): GameGuides => ({
  path,
  openings: openingsLesson(index, path.side),
  lessons: Object.fromEntries(lessons.map((lesson) => [lesson.id, lesson])),
  shared,
});

/**
 * What has to load before `path` can be shown: the lesson the page names, if one
 * is `named`, and at each position that of the opening the game is in. Where
 * several guides have moves, the side's shared file says what the others do;
 * where one has, its lesson loads too, though the game is in another that ends
 * there. A guide that only ends there loads nothing of its own. Where the
 * opening is picked needs nothing, and a position the table of guides doesn't
 * list only the lesson the game is in.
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
  const asked = steps.some((step) => step.shared && step.guides.some((id) => !lessons.has(id)));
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
 * The lesson that speaks for each position of `line`, and for the move played
 * there, with `shown` on the board after `ply` moves: `shown` itself where its
 * guide has that move, else the one the game was in. So what the page says of the
 * moves that led here (the note on the last one, a trap they fell into) goes on
 * past a change of guide.
 */
export const lessonsAlong = (
  guides: GameGuides,
  shown: Lesson,
  line: readonly Uci[],
  ply: number,
): readonly Lesson[] =>
  guides.path.steps
    .slice(0, line.length + 1)
    .map(({ key }, n) =>
      n === ply || guideMove(shown, key, line[n])
        ? shown
        : (lessonOfId(guides, openingFrom(guides.path, n)) ?? guides.openings),
    );

/**
 * The moves the guides at the position after `ply` moves list there, the first
 * guide's first (`movesOf`). The openings' alone where one is picked, whose
 * book moves are every guide's.
 */
function movesAt({ path, openings, lessons, shared }: GameGuides, ply: number) {
  const { key, picking, guides } = path.steps[ply];
  if (picking) return openings.positions[key].moves;
  return guides.flatMap((id) => movesOf({ lessons, shared }, id, key));
}

/** What guide `id` lists at `key`: from its lesson where that is loaded, else from the shared file. */
const movesOf = (
  { lessons, shared }: Pick<GameGuides, 'lessons' | 'shared'>,
  id: string,
  key: PositionKey,
): readonly LessonMove[] => (lessons[id] ?? shared?.[id])?.positions[key]?.moves ?? [];

/**
 * The moves a guide recommends at the position after `ply` moves, each with its
 * `bookLabel`: a book move of any guide's is one, whatever another calls it.
 */
export function bookMovesAt(guides: GameGuides, ply: number): ReadonlyMap<Uci, BookLabel> {
  const book = new Map<Uci, BookLabel>();
  for (const move of movesAt(guides, ply)) {
    const label = bookLabel(move);
    if (label && book.get(move.uci) !== 'book') book.set(move.uci, label);
  }
  return book;
}

/** Each move of `line`'s label where a guide recommends it (`bookMovesAt`), undefined where none does. */
export const bookMoves = (guides: GameGuides, line: readonly Uci[]): BookLabels =>
  line.map((uci, n) => bookMovesAt(guides, n).get(uci));

/**
 * The guides, by id, whose line the last of the first `ply` moves of `line` played
 * to its end: a clean Practice run of each plays that move (`inCleanRun`), and
 * it ends where it led, though another guide may go on from there. So the Italian's isn't after
 * 1.e4 e5 2.Nf3 Nc6 3.Bc4 Bc5 4.b4, a move it only names as the Evans Gambit's.
 */
export function endedAt(guides: GameGuides, line: readonly Uci[], ply: number): readonly string[] {
  if (ply === 0) return [];
  const { steps } = guides.path;
  const { key, ends, guides: here } = steps[ply];
  const lesson = shownLesson(guides, ply);
  const shownEnds = lesson !== undefined && linePlace(lesson, key) === 'end';
  // The lesson shown says so itself, as a set-up of the learner's own may end it there or carry it
  // on. The table says it of the others; at a position it doesn't list, they end where that one does.
  const others = (ends ?? (shownEnds ? here : [])).filter((id) => id !== lesson?.id);
  const ending = shownEnds ? [lesson.id, ...others] : others;
  const from = steps[ply - 1].key;
  const learner = keyTurn(from) === guides.path.side;
  return ending.filter((id) =>
    movesOf(guides, id, from).some(
      (move) => move.uci === line[ply - 1] && inCleanRun(move, learner),
    ),
  );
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
 * Every source the page credits after `ply` moves: those of the lesson shown, of
 * the one whose opportunities it lists, and of the openings the game came through.
 */
export function creditsAt(guides: GameGuides, ply: number): readonly LessonSource[] {
  const through = guides.path.steps
    .slice(0, ply)
    .flatMap(({ opening }) => (opening && guides.lessons[opening]?.sources) || []);
  const shown = [shownLesson(guides, ply), homeLesson(guides, ply)];
  return uniqueSources([...shown.flatMap((lesson) => lesson?.sources ?? []), ...through]);
}
