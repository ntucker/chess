/**
 * What the guides a game goes through (`guidePath` in ./openings.ts) say of
 * its positions and moves: the one place that reads several guides at once.
 * Example: 1.e4 e5 2.Nf3 Nf6 3.Bc4 Nc6 4.Ng5 plays 3.Bc4 in the
 * Boden-Kieseritzky, whose book move it is, and 4.Ng5 in the Italian.
 */
import type { BookLabel, BookLabels } from '@/analysis/quality';

import { linePlace } from './cleanRun';
import { uniqueSources } from './credits';
import type { Lesson, LessonMove, LessonSource, Uci } from './lesson';
import { type GuidePath, homeAt, openingAt } from './openings';
import { bookLabel, guideMove, lineKeys } from './select';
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

/**
 * What has to load before `path` can be shown: the lesson of each opening the
 * page names along it and of each guide that has moves played in it, but at a
 * position several guides have, where the side's shared file has what the others
 * say. Where the opening is picked needs nothing.
 */
export function neededGuides<Id extends string>({
  at,
  named,
}: GuidePath<Id>): {
  readonly lessons: readonly Id[];
  readonly shared: boolean;
} {
  const lessons = new Set<Id>(
    at.flatMap(({ opening, guides, shared }) => [
      ...(opening === undefined ? [] : [opening]),
      ...(shared ? [] : guides),
    ]),
  );
  if (named !== undefined) lessons.add(named);
  const shared = at.some(({ shared, guides }) => shared && guides.some((id) => !lessons.has(id)));
  return { lessons: [...lessons], shared };
}

/** `neededGuides` as text, to compare: what has loaded for one game shows another with the same. */
export function needsOf(path: GuidePath): string {
  const { lessons, shared } = neededGuides(path);
  return [...lessons, ...(shared ? [`shared ${path.side}`] : [])].join(' ');
}

/** All of a game of `line` in `lesson`'s guide alone, which its moves never leave: an opened opportunity's walk. */
export const guideAlone = (lesson: Lesson, line: readonly Uci[]): GameGuides => ({
  path: {
    side: lesson.side,
    at: lineKeys(line).map((key) => ({
      key,
      picking: false,
      guides: [lesson.id],
      shared: false,
      opening: lesson.id,
    })),
  },
  openings: lesson,
  lessons: { [lesson.id]: lesson },
});

/** The lesson `homeAt` names after `ply` moves; none before an opening is picked. */
export const homeLesson = ({ path, lessons }: GameGuides, ply: number): Lesson | undefined => {
  const id = homeAt(path, ply);
  return id === undefined ? undefined : lessons[id];
};

/**
 * The lesson whose rows, notes and name the page shows after `ply` moves: that of
 * the opening it names there, or the openings where it names none.
 */
export function shownLesson({ path, openings, lessons }: GameGuides, ply: number): Lesson {
  const id = openingAt(path, ply);
  return (id === undefined ? undefined : lessons[id]) ?? openings;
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
  guides.path.at.map(({ key }, n) =>
    n === ply || guideMove(shown, key, line[n])
      ? shown
      : (homeLesson(guides, n) ?? guides.openings),
  );

/**
 * What each guide at the position after `ply` moves lists there, first guide
 * first: from its lesson where that is loaded, else from the shared file. The
 * openings alone where one is picked, whose book moves are every guide's.
 */
function movesAt(
  { path, openings, lessons, shared }: GameGuides,
  ply: number,
): readonly { readonly id: string; readonly moves: readonly LessonMove[] }[] {
  const { key, picking, guides } = path.at[ply];
  if (picking) return [{ id: openings.id, moves: openings.positions[key].moves }];
  const { named } = path;
  // One named all along is asked too, wherever the game goes.
  const ids = named === undefined || guides.includes(named) ? guides : [...guides, named];
  return ids.map((id) => ({
    id,
    moves: (lessons[id] ?? shared?.[id])?.positions[key]?.moves ?? [],
  }));
}

/**
 * The moves a guide recommends at the position after `ply` moves, each with its
 * `bookLabel`: a book move of any guide's is one, whatever another calls it.
 */
export function bookMovesAt(guides: GameGuides, ply: number): ReadonlyMap<Uci, BookLabel> {
  const book = new Map<Uci, BookLabel>();
  for (const move of movesAt(guides, ply).flatMap(({ moves }) => moves)) {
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
 * to its end: each lists that move, and ends where it led, though another
 * guide may go on from there.
 */
export function endedAt(guides: GameGuides, line: readonly Uci[], ply: number): readonly string[] {
  if (ply === 0) return [];
  const { key, ends, guides: here } = guides.path.at[ply];
  const listing = movesAt(guides, ply - 1).filter(({ moves }) =>
    moves.some(({ uci }) => uci === line[ply - 1]),
  );
  // Off the table the position's guides are those of the ply before, and end there together.
  const ending = ends ?? (linePlace(shownLesson(guides, ply), key) === 'end' ? here : []);
  return listing.flatMap(({ id }) => (ending.includes(id) ? [id] : []));
}

/** Every source the page credits after `ply` moves: those of the lesson shown, and of the openings the game came through. */
export function creditsAt(guides: GameGuides, ply: number): readonly LessonSource[] {
  const through = guides.path.at
    .slice(0, ply)
    .flatMap(({ opening }) => (opening && guides.lessons[opening]?.sources) || []);
  return uniqueSources([...shownLesson(guides, ply).sources, ...through]);
}
