/**
 * What the guides of a side say of the positions they share
 * (`sharedPositions`; assets/lessons/shared/<side>.lesson,
 * docs/plans/shared-guides.md): one small file a side, so a position can show
 * every guide's moves without loading their lessons. Derived from the lesson
 * files, which stay what the importer writes and checks.
 */
import { type Color, keyPast, keyTurn } from '@/game/replay';

import { cleanEndHashes, inCleanRun } from './cleanRun';
import type {
  GuidePages,
  Lesson,
  LessonMove,
  LessonPosition,
  Note,
  PositionKey,
  Uci,
} from './lesson';
import { noteParts } from './mentions';
import { boardNote, mistakeLine } from './mistakes';
import { type LessonIndex, lessonsHaving, pickingPositions, sharedPositions } from './openings';
import { isDrawn } from './otherOrder';
import type { NotePlace } from './view';

/** A side's shared file: what each of its lessons says of the shared positions, by lesson id. */
export type SharedGuides = Readonly<Record<string, SharedGuide>>;

/**
 * What one lesson says of its side's shared positions. Its `positions` are those,
 * each as in the lesson, and what their rows and notes read around them, cut
 * to that (`around`). So nothing that follows the guide's lines can read it: what lies past a
 * shared position's move is in `lineEnds`.
 */
export interface SharedGuide extends GuidePages {
  /**
   * At each shared position, the `positionHash` of every line end a clean Practice run can
   * reach through a move (`cleanEndHashes`). None for a move no clean run plays
   * (`inCleanRun`), nor where the opening is picked, whose rows the index has
   * them for (`OpeningLine.lineEnds`).
   */
  readonly lineEnds: Readonly<Record<PositionKey, Readonly<Record<Uci, readonly string[]>>>>;
}

/** The shared file of `side`'s lessons among `lessons`, which `index` is the index of. */
export function sharedGuides(
  lessons: readonly Lesson[],
  index: LessonIndex,
  side: Color,
): SharedGuides {
  const ofSide = lessons.filter((lesson) => lesson.side === side);
  const having = lessonsHaving(ofSide);
  const shared = sharedPositions(having);
  const picking = pickingPositions(
    ofSide.flatMap(({ id }) => index[id].lines.map(({ moves }) => moves)),
    having,
  );
  return Object.fromEntries(
    ofSide.map((lesson) => [lesson.id, sharedGuide(lesson, shared, picking)]),
  );
}

/** What `lesson` says of the positions `shared`, `picking` among them. */
function sharedGuide(
  lesson: Lesson,
  shared: ReadonlySet<PositionKey>,
  picking: ReadonlySet<PositionKey>,
): SharedGuide {
  const { id, title, side, variations, popularity } = lesson;
  // In the order of the lesson's file.
  const here = Object.fromEntries(
    Object.entries(lesson.positions)
      .filter(([key]) => shared.has(key))
      .map(([key, entry]) => [key, { ...entry, moves: withLines(lesson, key, entry.moves) }]),
  );
  return {
    id,
    title,
    side,
    variations,
    ...(popularity && { popularity }),
    positions: withMentions(lesson, { ...here, ...around(lesson, here) }),
    lineEnds: Object.fromEntries(
      Object.entries(here)
        .filter(([key]) => !picking.has(key))
        .map(([key, { moves }]) => [key, lineEnds(lesson, key, moves)]),
    ),
  };
}

type Positions = Readonly<Record<PositionKey, LessonPosition>>;

/**
 * The positions a move away from those `here`, with what a row or a note there reads of them:
 * - where a move leads, its variation, its own notes, and its moves (what
 *   Practice still tests, `nextMoves`) without their notes and counts;
 * - where a move with a drawn note into one comes from, that move: the note holds
 *   after another order too (./otherOrder.ts). Example: the Bishop's System draws 3.Nc3 after 1.e4
 *   e5 2.Bc4 Nc6, a position of its own, and 2.Nc3 Nc6 3.Bc4 gets there too.
 */
function around(lesson: Lesson, here: Positions): Positions {
  const found: Record<PositionKey, LessonPosition> = {};
  const add = (key: PositionKey, moves: readonly LessonMove[]) => {
    const { variation, notes } = lesson.positions[key];
    const had = found[key]?.moves.filter(({ uci }) => !moves.some((move) => move.uci === uci));
    found[key] = { variation, ...(notes && { notes }), moves: [...moves, ...(had ?? [])] };
  };
  for (const [key, { moves }] of Object.entries(here))
    for (const { uci } of moves) {
      const next = keyPast(key, uci);
      if (!(next in here) && next in lesson.positions) add(next, bareMoves(lesson, next));
    }
  for (const [key, { moves }] of Object.entries(lesson.positions)) {
    const into = moves.filter(
      ({ uci, notes }) => notes?.some(isDrawn) && keyPast(key, uci) in here,
    );
    if (!(key in here) && into.length) add(key, withLines(lesson, key, into));
  }
  return found;
}

/** `lesson`'s moves at `key` as what comes next, each without its counts, risk and notes. */
const bareMoves = (lesson: Lesson, key: PositionKey): LessonMove[] =>
  withLines(lesson, key, lesson.positions[key].moves).map(
    ({ uci, book, found, guided, mistake }) => ({
      uci,
      ...(book && { book }),
      ...(found && { found }),
      ...(guided && { guided }),
      ...(mistake && { mistake }),
    }),
  );

/** `moves` of `lesson`'s at `key`, each mark storing its line, which its guide goes on past the file to tell. */
const withLines = (lesson: Lesson, key: PositionKey, moves: readonly LessonMove[]) =>
  moves.map((move) =>
    move.mistake
      ? { ...move, mistake: { ...move.mistake, line: mistakeLine(lesson, key, move).slice(1) } }
      : move,
  );

/**
 * `positions` of `lesson` with the few more that place a move one of their notes names as the
 * lesson does, a ply further from it at a time (`noteParts` looks along the guide).
 * Example: the anti-London's "...e6 followed by ...Bd6".
 */
function withMentions(lesson: Lesson, positions: Positions): Positions {
  const all: Record<PositionKey, LessonPosition> = { ...positions };
  const part: GuidePages = { ...lesson, positions: all };
  const placed = (
    guide: GuidePages,
    { note, ...at }: Pick<NotePlace, 'after' | 'before'> & { readonly note: Note },
  ) => JSON.stringify(noteParts({ ...at, lesson: guide, note: boardNote(guide, note, at.after) }));
  for (const [key, { notes = [], moves }] of Object.entries(positions)) {
    const places = [
      ...notes.map((note) => ({ note, after: key })),
      ...moves.flatMap(({ uci, notes = [] }) =>
        notes.map((note) => ({ note, before: key, after: keyPast(key, uci) })),
      ),
    ];
    for (const place of places) {
      let edge = [place.after];
      while (edge.length && placed(part, place) !== placed(lesson, place)) {
        for (const at of edge)
          if (!(at in all) && at in lesson.positions) {
            const { variation } = lesson.positions[at];
            all[at] = { variation, moves: bareMoves(lesson, at) };
          }
        edge = edge.flatMap((at) => (all[at]?.moves ?? []).map(({ uci }) => keyPast(at, uci)));
      }
    }
  }
  return all;
}

/** `SharedGuide.lineEnds` of `lesson`'s `moves` at `key`. */
function lineEnds(lesson: Lesson, key: PositionKey, moves: readonly LessonMove[]) {
  const learner = keyTurn(key) === lesson.side;
  return Object.fromEntries(
    moves
      .filter((move) => inCleanRun(move, learner))
      .map(({ uci }) => [uci, cleanEndHashes(lesson, keyPast(key, uci))]),
  );
}
