/**
 * What the guides of a side say of the positions they share
 * (`sharedPositions`; assets/lessons/shared/<side>.lesson,
 * docs/plans/shared-guides.md): one small file a side, so a position can show
 * every guide's moves without loading their lessons. Derived from the lesson
 * files, which stay what the importer writes and checks.
 */
import { type Color, keyPast, keyTurn } from '@/game/replay';

import { cleanEndHashes, inCleanRun } from './cleanRun';
import type { Lesson, LessonMove, LessonPosition, PositionKey, Uci, VariationId } from './lesson';
import { type LessonIndex, lessonsHaving, pickingPositions, sharedPositions } from './openings';
import { isDrawn } from './otherOrder';
import { guideMoveVariation } from './select';

/** A side's shared file: what each of its lessons says of the shared positions, by lesson id. */
export type SharedGuides = Readonly<Record<string, SharedGuide>>;

/**
 * What one lesson says of its side's shared positions. Its fields of `Lesson`
 * are as in the lesson, but `positions` holds the shared ones alone, so nothing
 * that follows the guide's lines can read it: what lies past a move is in `past`.
 */
export interface SharedGuide extends Pick<Lesson, 'variations' | 'popularity' | 'positions'> {
  /** Past each move of `positions`. */
  readonly past: Readonly<Record<PositionKey, Readonly<Record<Uci, PastMove>>>>;
  /**
   * Its moves with a drawn note into a shared position from one that isn't,
   * by the position they are played in: the note holds after another order too
   * (./otherOrder.ts). Example: the Bishop's System draws 3.Nc3 after 1.e4 e5
   * 2.Bc4 Nc6, a position of its own, and 2.Nc3 Nc6 3.Bc4 gets there too.
   */
  readonly leadIns: Readonly<Record<PositionKey, readonly LessonMove[]>>;
}

/** What a lesson has past one of its moves. */
export interface PastMove {
  /** The variation it leads into (`guideMoveVariation`). */
  readonly variation: VariationId;
  /**
   * The `positionHash` of every line end a clean Practice run can reach through
   * it (`cleanEndHashes`). Left out where a clean run doesn't play the move
   * (`inCleanRun`), and where the opening is picked: the index has those past the
   * lines that pick a lesson (`OpeningLine.lineEnds`), and the line ends that are
   * picking positions themselves (`GuidePlaces.ends`), like the Albin's at
   * 1.d4 d5 2.Nf3 Nf6.
   */
  readonly lineEnds?: readonly string[];
}

/** The shared file of `side`'s lessons among `lessons`, which `index` is the index of. */
export function sharedGuides(
  lessons: readonly Lesson[],
  index: LessonIndex,
  side: Color,
): SharedGuides {
  const ofSide = lessons.filter((lesson) => lesson.side === side);
  const picking = pickingPositions(
    ofSide.flatMap(({ id }) => index[id].lines.map(({ moves }) => moves)),
  );
  const shared = sharedPositions(lessonsHaving(ofSide), picking);
  return Object.fromEntries(
    ofSide.map((lesson) => [lesson.id, sharedGuide(lesson, shared, picking)]),
  );
}

/** What `lesson` says of the positions `shared`, `picking` among them, in the order of its file. */
function sharedGuide(
  lesson: Lesson,
  shared: ReadonlySet<PositionKey>,
  picking: ReadonlySet<PositionKey>,
): SharedGuide {
  const entries = Object.entries(lesson.positions);
  const here = entries.filter(([key]) => shared.has(key));
  const leadIns = entries.flatMap(([key, { moves }]) => {
    if (shared.has(key)) return [];
    const into = moves.filter(
      ({ uci, notes }) => notes?.some(isDrawn) && shared.has(keyPast(key, uci)),
    );
    return into.length ? [[key, into] as const] : [];
  });
  const { variations, popularity } = lesson;
  return {
    variations,
    ...(popularity && { popularity }),
    positions: Object.fromEntries(here),
    past: Object.fromEntries(
      here.map(([key, entry]) => [key, pastMoves(lesson, key, entry, picking.has(key))]),
    ),
    leadIns: Object.fromEntries(leadIns),
  };
}

/** `SharedGuide.past` at `key`, where `lesson` has `entry` and `picking` says whether the opening is picked. */
function pastMoves(lesson: Lesson, key: PositionKey, entry: LessonPosition, picking: boolean) {
  const learner = keyTurn(key) === lesson.side;
  return Object.fromEntries(
    entry.moves.map((move): [Uci, PastMove] => {
      const next = keyPast(key, move.uci);
      return [
        move.uci,
        {
          variation: guideMoveVariation(lesson, entry, next),
          ...(!picking && inCleanRun(move, learner) && { lineEnds: cleanEndHashes(lesson, next) }),
        },
      ];
    }),
  );
}
