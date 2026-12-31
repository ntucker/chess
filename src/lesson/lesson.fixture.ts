// For tests only: shipped lessons read from disk (Jest can't run getLesson's
// import()), the sample lesson (a test fixture the app doesn't ship), and lines
// written in SAN for readability.
import { Chess } from 'chessops/chess';
import { parseUci } from 'chessops/util';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { type Color, playMove, positionKey, readPositionKey, sanToUci } from '@/game/replay';
import type { ProfileGames } from '@/profile/profile';

import type { FacingPart } from './facingPart';
import { type Lesson, type LessonMove, type PositionKey, readLesson, type Uci } from './lesson';
import { lineKeys } from './select';
import type { SharedGuides } from './shared';
import {
  againstPerson,
  lessonView,
  type LessonViewInput,
  type NotePlace,
  type ShownNote,
} from './view';

/** A note of `lesson` shown at `place` that gives nothing away: it names no move, and none is next. */
export const quietNote = ({
  lesson = SAMPLE,
  ...place
}: Omit<NotePlace, 'lesson'> & Partial<Pick<NotePlace, 'lesson'>>): ShownNote => ({
  ...place,
  lesson,
  names: { moves: new Set(), squares: new Set() },
  givesAway: false,
});

const LESSON_FOLDER = join(__dirname, '../../assets/lessons');

const readLessonFile = (file: string): Lesson => readLesson(JSON.parse(readFileSync(file, 'utf8')));

/** The id of every lesson shipped in `assets/lessons`. */
export const shippedIds = readdirSync(LESSON_FOLDER)
  .filter((file) => file.endsWith('.lesson'))
  .map((file) => file.replace(/\.lesson$/, ''));

/** The lesson shipped as `assets/lessons/<id>.lesson`. */
export const readShippedLesson = (id: string): Lesson =>
  readLessonFile(join(LESSON_FOLDER, `${id}.lesson`));

/**
 * The lesson shipped as `id`, with the positions in `fixtures/<file>` (a
 * position key to position) in place of its own: for a test that needs one
 * position as an earlier import measured it, whatever a rebuild now measures.
 */
export const readShippedWith = (id: string, file: string): Lesson => {
  const shipped = readShippedLesson(id);
  const pinned: Lesson['positions'] = JSON.parse(
    readFileSync(join(__dirname, 'fixtures', file), 'utf8'),
  );
  return { ...shipped, positions: { ...shipped.positions, ...pinned } };
};

/** The shared file shipped for `side`, `assets/lessons/shared/<side>.lesson`. */
export const readShippedShared = (side: Color): SharedGuides =>
  JSON.parse(readFileSync(join(LESSON_FOLDER, 'shared', `${side}.lesson`), 'utf8'));

/** What the lesson shipped as `id` says to the other side, `assets/lessons/facing/<id>.lesson`. */
export const readShippedFacing = (id: string): FacingPart =>
  JSON.parse(readFileSync(join(LESSON_FOLDER, 'facing', `${id}.lesson`), 'utf8'));

/**
 * A hand-made lesson for tests: the Caro-Kann's first six moves, at least one
 * idea of each type, and invented play counts the tests rely on. Like the
 * shipped files, it keeps no entry for a line's last position.
 */
export const SAMPLE = readLessonFile(join(__dirname, 'fixtures/caro-kann-sample.json'));

/** `sans` as UCI moves from the starting position, castling as the game records it. */
export function uciLine(...sans: string[]): string[] {
  const pos = Chess.default();
  return sans.map((san) => {
    const uci = sanToUci(pos, san);
    if (!uci) throw new Error(`Illegal move ${san}`);
    pos.play(parseUci(uci)!);
    return uci;
  });
}

/** The position after `sans` from the start. */
export const positionAfter = (...sans: string[]) => {
  const pos = Chess.default();
  for (const uci of uciLine(...sans)) playMove(pos, uci);
  return pos;
};

/** Each guide move of `lesson`: the entry it is played at, its key, and the position it leads to. */
export function* guideMoves(lesson: Lesson) {
  for (const [key, entry] of Object.entries(lesson.positions)) {
    for (const { uci } of entry.moves) {
      const pos = readPositionKey(key)!;
      playMove(pos, uci);
      yield { key, entry, next: positionKey(pos) };
    }
  }
}

/** `lesson` with the guide's moves at `key` changed by `edit`. */
export function withMoves(
  lesson: Lesson,
  key: PositionKey,
  edit: (moves: readonly LessonMove[]) => LessonMove[],
): Lesson {
  const entry = lesson.positions[key];
  return {
    ...lesson,
    positions: { ...lesson.positions, [key]: { ...entry, moves: edit(entry.moves) } },
  };
}

/** `lesson` with the mistake `uci` marks at `key` storing `line`, the moves after it (`Mistake.line`). */
export const withMistakeLine = (lesson: Lesson, key: PositionKey, uci: Uci, line: Uci[]) =>
  withMoves(lesson, key, (moves) =>
    moves.map((move) =>
      move.uci === uci ? { ...move, mistake: { ...move.mistake, line } } : move,
    ),
  );

/** The last move of the line `sans`, in UCI. */
export const uci = (...sans: string[]) => uciLine(...sans).at(-1)!;

/** The key of the position after `sans`. */
export const keyAfter = (...sans: string[]) => lineKeys(uciLine(...sans)).at(-1)!;

type ViewInput = Partial<LessonViewInput> & {
  /** The person played against (`againstPerson`). */
  readonly profile?: ProfileGames;
};

/** `lesson`'s view after `sans`, against Maia 1500 unless `input` says otherwise. */
export function viewAfter(lesson: Lesson, sans: string[], { profile, ...input }: ViewInput = {}) {
  const line = uciLine(...sans);
  const at = { lesson, line, ply: line.length, opponent: 1500, ...input } as const;
  const view = lessonView(at);
  return profile ? againstPerson(view, at.opponent, profile) : view;
}

/** The sample's view after `sans` (`viewAfter`). */
export const sampleView = (sans: string[], input: ViewInput = {}) => viewAfter(SAMPLE, sans, input);

/** The Caro-Kann's first moves, to where White chooses a variation. */
export const MAIN = ['e4', 'c6', 'd4', 'd5'];
export const ADVANCE = [...MAIN, 'e5'];
/** White's c3 sets a trap: ...Nxe5? Nxe5 Bxd1 Bb5+ Qd7 Bxd7+ Kd8 Kxd1 wins material. */
export const TRAP = [...ADVANCE, 'c5', 'dxc5', 'Nc6', 'Nf3', 'Bg4', 'c3'];
export const TRAP_PUNISHED = [
  ...TRAP,
  'Nxe5',
  'Nxe5',
  'Bxd1',
  'Bb5+',
  'Qd7',
  'Bxd7+',
  'Kd8',
  'Kxd1',
];

/**
 * The sample with five more replies at `MAIN`, making its list long: f3
 * (fifth most played, so listed), then h3, a3, g3 and b3, which are rare.
 */
export const WITH_RARE = withMoves(SAMPLE, keyAfter(...MAIN), (moves) => [
  ...moves,
  { uci: 'f2f3', games: [3, 3, 3, 3, 3] },
  { uci: 'h2h3', games: [2, 2, 2, 2, 2] },
  ...['a2a3', 'g2g3', 'b2b3'].map((uci) => ({ uci, games: [1, 1, 1, 1, 1] })),
]);
