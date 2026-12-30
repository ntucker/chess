import { cleanEndHashes } from './cleanRun';
import { describe, expect, it } from '@jest/globals';

import INDEX_FILE from '@/assets/lessons/index.json';
import { type Color, COLORS, keyPast } from '@/game/replay';

import { game, profileOf } from '@/profile/profile.fixture';
import type { MarkedPositions } from '@/progress/progress';

import { candidateWords } from './candidateWords';
import {
  bookMoves,
  bookMovesAt,
  creditsAt,
  endedAt,
  filterGuides,
  type GameGuides,
  guideAlone,
  guidesAlong,
  homeLesson,
  leftGuidesAt,
  lessonsAt,
  neededGuides,
  shownLesson,
  wentOnFrom,
  withLessons,
} from './guides';
import type { Lesson, PositionKey, Uci } from './lesson';
import {
  ADVANCE,
  keyAfter,
  readShippedLesson,
  readShippedShared,
  SAMPLE,
  shippedIds,
  uci,
  uciLine,
  withMoves,
} from './lesson.fixture';
import { listMarks, sideMarks, steering } from './marks';
import { firstGuidePly, guidePath, lessonIndex, type LessonIndex, namedPath } from './openings';
import {
  guideLesson,
  guidesThrough,
  meetingGuides,
  MEETING_LESSONS,
  MEETING_LINE,
} from './openings.fixture';
import { shownRows } from './guidance';
import { mistakeLine } from './mistakes';
import { isDrawn } from './otherOrder';
import { type Candidate, mainCandidate, underHeadings } from './select';
import { sharedGuides } from './shared';
import { againstPerson, lessonView, type LessonView } from './view';

const line = uciLine(...MEETING_LINE);
const note = { text: 'Both eye f7.' };
/** The guides of `MEETING_LINE`, the first with a note on 3...Nc6. */
const kieseritzky = withMoves(
  MEETING_LESSONS['boden-kieseritzky'],
  keyAfter('e4', 'e5', 'Nf3', 'Nf6', 'Bc4'),
  (moves) => moves.map((move) => (move.uci === 'b8c6' ? { ...move, notes: [note] } : move)),
);
const guides = meetingGuides(line, { ...MEETING_LESSONS, 'boden-kieseritzky': kieseritzky });

describe('neededGuides', () => {
  it('needs the lesson of each guide along the game, and nothing where the opening is picked', () => {
    expect(neededGuides(guides.path)).toEqual({
      lessons: ['boden-kieseritzky', 'italian'],
      shared: false,
    });
    expect(neededGuides(guidePath(INDEX, 'white', line.slice(0, 3)))).toEqual({
      lessons: [],
      shared: false,
    });
  });

  it('needs the lesson an address names, though the table has the position', () => {
    // 1.e4 c6 is an early position, but its moves are only in the lesson.
    expect(neededGuides(guidePath(INDEX, 'black', uciLine('e4', 'c6')))).toEqual({
      lessons: ['caro-kann'],
      shared: false,
    });
  });

  it('needs of a position no guide has only the lesson the game was in', () => {
    // 1.d4 Nf6 is a position of several guides; 2.c4 leaves them all.
    const { steps, side } = guidePath(INDEX, 'white', uciLine('d4', 'Nf6', 'c4'));
    expect(steps[2].guides.length).toBeGreaterThan(1);
    expect(neededGuides({ side, steps: steps.slice(3) })).toEqual({
      lessons: [steps[2].opening],
      shared: false,
    });
  });
});

describe('guidesAlong', () => {
  it('keeps what the guide left says of the moves that led to the next one', () => {
    const lesson = shownLesson(guides, 6)!;
    expect(lesson).toBe(MEETING_LESSONS.italian);
    const view = lessonView({ lesson, through: guides, line, ply: 6, opponent: 1500 });
    expect(view.place).toBe('inside');
    expect(view.candidates.map(({ move }) => move.uci)).toEqual(line.slice(6, 7));
    expect(view.notes.map(({ note: { text } }) => text)).toEqual([note.text]);
    expect(view.variation).toEqual([expect.objectContaining({ id: 'italian' })]);
  });

  it('asks the guides at each position of the move played there', () => {
    const { italian } = MEETING_LESSONS;
    // Those the game got to speak for the moves that picked them, unless the board is there. Past
    // the positions the index lists, each it came through may have the position.
    expect(guidesAlong(guides, 6)).toEqual([
      ...Array<Lesson[]>(6).fill([kieseritzky]),
      [italian],
      ...Array<Lesson[]>(2).fill([italian, kieseritzky]),
    ]);
    expect(guidesAlong(guides, 0)[0]).toEqual([guides.openings]);
  });

  it('keeps what an earlier guide says of its moves under a lesson named after it', () => {
    const named: GameGuides = { ...guides, path: namedPath(guides.path, 'italian', 6) };
    const italian = shownLesson(named, 6)!;
    expect(guidesAlong(named, 6)).toEqual(guidesAlong(guides, 6));
    // Stepped back, the page lists that guide's moves, though the opened one stays its home.
    expect(shownLesson(named, 4)).toBe(kieseritzky);
    expect(homeLesson(named, 4)).toBe(italian);
  });

  it("ends the guide's lines where it does by its own order", () => {
    // The Italian's line ends with 5.exd5, which its file has no entry for.
    const whole = uciLine(...MEETING_LINE, 'exd5');
    const through = meetingGuides(whole);
    const ply = whole.length;
    const lesson = shownLesson(through, ply)!;
    const view = lessonView({ lesson, through, line: whole, ply, opponent: 1500 });
    expect(view).toMatchObject({ place: 'end', lineEnd: ply });
  });
});

describe('shownLesson and homeLesson', () => {
  it('show the openings where one is picked, whose opportunities are the lesson they lead to', () => {
    expect(shownLesson(guides, 2)).toBe(guides.openings);
    expect(homeLesson(guides, 2)).toBe(kieseritzky);
    expect(homeLesson(meetingGuides([]), 0)).toBeUndefined();
  });
});

describe('lessonsAt', () => {
  const both = (guides: GameGuides) => ({ shipped: guides, played: guides });

  it("is home, then the others that go on from the position in the order of the game's guides, whichever loaded first", () => {
    // 1.e4 e5 2.Bc4 Nc6 3.Nf3 is in the Italian, and the Evans Gambit, which branches from it, has it too.
    const line = uciLine('e4', 'e5', 'Bc4', 'Nc6', 'Nf3');
    const [italian, evans] = ['italian', 'evans-gambit'].map((id) => readShippedLesson(id));
    const ids = (home: Lesson, ...loaded: Lesson[]) =>
      lessonsAt(both(guidesThrough(INDEX, 'white', line, loaded)), line.length, home).map(
        ({ id }) => id,
      );
    for (const loaded of [
      [italian, evans],
      [evans, italian],
    ]) {
      expect(ids(italian, ...loaded)).toEqual(['italian', 'evans-gambit']);
      expect(ids(evans, ...loaded)).toEqual(['evans-gambit', 'italian']);
      // It may have no moves there.
      expect(ids(MEETING_LESSONS['boden-kieseritzky'], ...loaded)).toEqual([
        'boden-kieseritzky',
        'italian',
        'evans-gambit',
      ]);
    }
    expect(ids(italian, italian)).toEqual(['italian']);
  });

  it('leaves out a guide the game came through that has nothing on from the position', () => {
    // Past the positions they share, 4.b4 Bxb4 5.c3 is the Evans Gambit's alone.
    const line = uciLine('e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'b4', 'Bxb4', 'c3');
    const [italian, evans] = ['italian', 'evans-gambit'].map((id) => readShippedLesson(id));
    const guides = guidesThrough(INDEX, 'white', line, [italian, evans]);
    expect(guides.path.steps[line.length].guides).toContain('italian');
    expect(lessonsAt(both(guides), line.length, evans)).toEqual([evans]);
  });

  it('is home alone while the opening is picked, the same list each time', () => {
    const lessons = Object.values(MEETING_LESSONS);
    const openings = meetingGuides(line, MEETING_LESSONS).openings;
    const first = lessonsAt(both(meetingGuides(line, MEETING_LESSONS)), 0, openings);
    expect(first).toEqual([openings]);
    expect(lessonsAt(both(withLessons(guides, lessons)), 0, openings)).toBe(first);
  });
});

describe('filterGuides', () => {
  const [home, other] = Object.values(MEETING_LESSONS);
  const both = [home, other].map((shipped) => ({ shipped }));
  const kept = (filter: Parameters<typeof filterGuides>[2], from = both, page: Lesson = home) =>
    filterGuides(from, page, filter).map(({ shipped }) => shipped.id);

  it('keeps all, the one the page names wherever the game goes, or the one chosen', () => {
    expect(kept('all')).toEqual([home.id, other.id]);
    expect(kept('home')).toEqual([home.id]);
    expect(kept('home', both, other)).toEqual([other.id]);
    expect(kept({ id: other.id })).toEqual([other.id]);
  });

  it('keeps all where the one chosen has no such position', () => {
    expect(kept({ id: other.id }, both.slice(0, 1))).toEqual([home.id]);
  });
});

describe('wentOnFrom', () => {
  it("is the guide whose line ended as the next went on, wherever that one's moves have got to", () => {
    expect(wentOnFrom(guides, line, 6)).toEqual({ lesson: kieseritzky, ply: 6 });
    expect(wentOnFrom(guides, line, 7)).toEqual({ lesson: kieseritzky, ply: 6 });
    expect(wentOnFrom(guides, line, 5)).toBeUndefined();
  });

  it('is none where the game left that guide before its end', () => {
    const left = uciLine('e4', 'e5', 'Nf3', 'Nf6', 'Nc3', 'Nc6', 'Bc4');
    expect(wentOnFrom(meetingGuides(left), left, left.length)).toBeUndefined();
  });
});

describe('creditsAt', () => {
  it('credits the guide shown and those the game came through, but not the openings', () => {
    const [source] = SAMPLE.sources;
    const own = { ...source, url: 'https://example.com/italian' };
    const italian = { ...MEETING_LESSONS.italian, sources: [own] };
    const through = meetingGuides(line, { ...MEETING_LESSONS, italian });
    expect(creditsAt(through, 6)).toEqual([own, ...SAMPLE.sources]);
    expect(creditsAt(through, 5)).toEqual(SAMPLE.sources);
    // Also under a lesson named all along.
    const named = { ...through, path: namedPath(through.path, 'boden-kieseritzky') };
    expect(creditsAt(named, 7)).toEqual([...SAMPLE.sources, own]);
    // Stepped back before the opened lesson, whose guide stays on the page.
    const opened = { ...through, path: namedPath(through.path, 'italian', 6) };
    expect(creditsAt(opened, 5)).toEqual([...SAMPLE.sources, own]);
    const usual = uciLine('e4', 'e5', 'Nf3', 'Nc6', 'Bc4');
    expect(creditsAt(meetingGuides(usual, { italian }), 5)).toEqual([own]);
  });
});

describe('endedAt', () => {
  it('is the guides whose line the move played to its end, though another goes on', () => {
    expect(endedAt(guides, line, 6)).toEqual(['boden-kieseritzky']);
    expect(endedAt(guides, line, 7)).toEqual([]);
    expect(endedAt(guides, line, 0)).toEqual([]);
    const whole = uciLine(...MEETING_LINE, 'exd5');
    expect(endedAt(meetingGuides(whole), whole, whole.length)).toEqual(['italian']);
  });

  it('is each shipped guide whose line ends there, by either order', () => {
    const queens = ['d4', 'd5', 'c4', 'dxc4', 'Nf3', 'Nf6', 'e3', 'c5', 'Bxc4', 'cxd4', 'exd4'];
    const blackmar = ['e4', 'd5', 'd4', 'c6', 'exd5', 'cxd5', 'c4', 'dxc4', 'Bxc4', 'Nf6', 'Nf3'];
    for (const sans of [queens, blackmar]) {
      const played = uciLine(...sans, 'Bg4', 'Bxf7+');
      const ended = endedAt(shippedGuides('white', played), played, played.length);
      expect([...ended].sort()).toEqual(['blackmar-diemer', 'queens-gambit']);
    }
  });

  it('is none where the move is not one of that guide', () => {
    // 3.Nf3 gets to the end of the Boden-Kieseritzky's line by a move it doesn't have there.
    const other = uciLine('e4', 'e5', 'Bc4', 'Nc6', 'Nf3', 'Nf6');
    expect(endedAt(meetingGuides(other), other, 6)).toEqual([]);
  });

  it('asks the guide itself of a move played where the opening is picked', () => {
    const ended = (...sans: string[]) => {
      const played = uciLine(...sans);
      return endedAt(shippedGuides('white', played), played, played.length);
    };
    // 2...f6 ends a line of the Ruy Lopez. The Tennison has 2...e5 after 1.e4 d5 2.Nf3, not 2...d5
    // after 1.e4 e5 2.Nf3, which gets to the same position.
    expect(ended('e4', 'e5', 'Nf3', 'f6')).toEqual(['ruy-lopez']);
    expect(ended('e4', 'd5', 'Nf3', 'e5')).toEqual(['tennison-gambit']);
    expect(ended('e4', 'e5', 'Nf3', 'd5')).toEqual([]);
  });

  it("is not a guide that names the move as another opening's, whether or not its lesson is loaded", () => {
    const evans = uciLine('e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'b4');
    const needed = shippedGuides('white', evans);
    const all = { ...needed, lessons: { ...needed.lessons, italian: LESSONS.italian } };
    for (const through of [needed, all]) expect(endedAt(through, evans, evans.length)).toEqual([]);
  });

  it("is not the lesson shown where a set-up of the learner's own carries its line on", () => {
    const sans = ['e4', 'e5', 'Nf3', 'f6'];
    const played = uciLine(...sans);
    const through = shippedGuides('white', played);
    const ruy = LESSONS['ruy-lopez'];
    const on = {
      variation: ruy.positions[keyAfter()].variation,
      moves: [{ uci: uci(...sans, 'Bc4') }],
    };
    const longer = { ...ruy, positions: { ...ruy.positions, [keyAfter(...sans)]: on } };
    expect(endedAt({ ...through, lessons: { 'ruy-lopez': longer } }, played, 4)).toEqual([]);
  });
});

describe('bookMoves', () => {
  it("labels the learner's guide moves, not the opponent's or moves off the guide", () => {
    const played = uciLine(...ADVANCE, 'a6');
    expect(bookMoves(guideAlone(SAMPLE, played), played)).toEqual([
      undefined,
      'book',
      undefined,
      'book',
      undefined,
      undefined,
    ]);
  });

  it("labels a book move an opportunity's line added as the opportunity's", () => {
    const lesson = withMoves(SAMPLE, keyAfter('e4'), (moves) =>
      moves.map((move) => ({ ...move, found: move.book })),
    );
    const played = uciLine('e4', 'c6');
    expect(bookMoves(guideAlone(lesson, played), played)).toEqual([undefined, 'opportunity']);
  });

  it('labels each move that a guide at its position recommends', () => {
    const labels = bookMoves(guides, line);
    // White's third move is in the guide left alone, the fourth in the next alone.
    expect([labels[4], labels[6]]).toEqual(['book', 'book']);
  });

  it('reads the shared file for a guide whose lesson is not loaded', () => {
    // Both have 3.Bc4 Nc6: the first by 2.Nf3 Nf6, where it goes on with 4.d3.
    const both = guideLesson('boden-kieseritzky', 'white', [
      ...MEETING_LINE.slice(0, 6),
      'd3',
      'd6',
    ]);
    const lessons = [both, MEETING_LESSONS.italian];
    const index = lessonIndex(lessons);
    const path = guidePath(index, 'white', line);
    expect(neededGuides({ ...path, steps: path.steps.slice(0, 7) })).toEqual({
      lessons: ['boden-kieseritzky'],
      shared: true,
    });
    const shared = sharedGuides(lessons, 'white');
    const played = guidesThrough(index, 'white', line, [both], shared);
    expect([...bookMovesAt(played, 6)]).toEqual([
      ['d2d3', 'book'],
      ['f3g5', 'book'],
    ]);
  });

  it('asks a lesson named too, wherever the game goes', () => {
    const path = namedPath(guidePath(INDEX, 'black', uciLine('d4', 'd5')), 'caro-kann');
    expect(neededGuides(path)).toEqual({ lessons: ['caro-kann'], shared: false });
  });
});

const INDEX = INDEX_FILE as LessonIndex<string>;
const LESSONS = Object.fromEntries(shippedIds.map((id) => [id, readShippedLesson(id)]));

/** The shipped guides `side`'s game of `line` goes through, with just what it needs of them loaded. */
function shippedGuides(side: Color, played: readonly Uci[]): GameGuides {
  const { lessons, shared } = neededGuides(guidePath(INDEX, side, played));
  return guidesThrough(
    INDEX,
    side,
    played,
    lessons.map((id) => LESSONS[id]),
    shared ? SHARED[side] : undefined,
  );
}

/** `guides` with the lesson of each guide at the position after `ply` moves loaded. */
const withLessonsAt = (guides: GameGuides, ply: number): GameGuides =>
  withLessons(
    guides,
    guides.path.steps[ply].guides.map((id) => LESSONS[id]),
  );

/** The board after all of `line`, whose guides are `through`. */
const viewOf = (through: GameGuides, line: readonly Uci[]) =>
  lessonView({
    lesson: shownLesson(through, line.length)!,
    through,
    line,
    ply: line.length,
    opponent: 1500,
  });

/** What the screen says at `view`'s position, past picking, whichever moves led there: its rows with their marks, its notes, and the reply a clean run steers to. */
const saidAt = (view: LessonView, side: Color, progress: MarkedPositions) => ({
  rows: view.candidates.map((row) => {
    const { mistake } = row.move;
    const guide = view.guides.find(({ id }) => id === row.guide)!;
    // The shared file stores the line, which a lesson's guide goes on to tell.
    return {
      ...row,
      move: { ...row.move, mistake: mistake && mistakeLine(guide, view.key, row.move) },
    };
  }),
  notes: view.notes.flatMap(({ note, before, lesson: { id } }) =>
    before === undefined ? [[id, note.text]] : [],
  ),
  marks: listMarks({ side, index: INDEX, progress, view, picking: false }),
  reply: steering(side, progress, CLEAN)!(view.candidates, view.keys, view.guides)?.san,
});

/** Practice in a clean run. */
const CLEAN = { mode: 'practice', clean: true, line: [] } as const;
const SHARED = { white: readShippedShared('white'), black: readShippedShared('black') };

const shippedBook = (side: Color, ...sans: string[]) => {
  const played = uciLine(...sans);
  return bookMoves(shippedGuides(side, played), played);
};

/**
 * Every line of `side`'s guides, by the moves any of them has, to each of the positions
 * `to` that never gets to a position twice.
 */
function everyLineTo(side: Color, to: Iterable<PositionKey>) {
  const into = new Map<PositionKey, Map<string, { from: PositionKey; uci: Uci }>>();
  for (const { positions } of sideGuides(side))
    for (const [from, { moves }] of Object.entries(positions))
      for (const { uci } of moves) {
        const next = keyPast(from, uci);
        const moved = into.get(next) ?? new Map();
        into.set(next, moved.set(`${from} ${uci}`, { from, uci }));
      }
  const linesTo = (key: PositionKey, past: readonly PositionKey[]): (readonly Uci[])[] =>
    key === keyAfter()
      ? [[]]
      : [...(into.get(key)?.values() ?? [])]
          .filter(({ from }) => !past.includes(from))
          .flatMap(({ from, uci }) => linesTo(from, [...past, key]).map((line) => [...line, uci]));
  return new Map(Array.from(to, (key) => [key, linesTo(key, [])]));
}
const sideGuides = (side: Color) => Object.values(LESSONS).filter((l) => l.side === side);

/** What any of `side`'s guides recommends at `key`. */
const recommended = (side: Color, key: PositionKey) =>
  new Set(
    sideGuides(side).flatMap(
      ({ positions }) => positions[key]?.moves.flatMap((m) => (m.book ? [m.uci] : [])) ?? [],
    ),
  );

/** Whether a game of `line` gets to a guide before its last move. */
const pickedBefore = (side: Color, line: readonly Uci[]) =>
  (firstGuidePly(guidePath(INDEX, side, line)) ?? line.length) < line.length;

/** The positions `side`'s openings are picked from. */
const pickedFrom = (side: Color): ReadonlySet<PositionKey> =>
  new Set(
    Object.values(INDEX)
      .filter((entry) => entry.side === side)
      .flatMap(({ lines }) => lines.flatMap(({ moves }) => guidePath(INDEX, side, moves).steps))
      .flatMap(({ key, picking }) => (picking ? [key] : [])),
  );

describe('the shipped guides', () => {
  // Every line to a position several share, or where the opening is picked, by the guides' moves, and
  // each after moves no guide has: the knights go out and back first.
  const AROUND = uciLine('Nf3', 'Nf6', 'Ng1', 'Ng8');
  it.each(COLORS)(
    "say the same of each of %s's shared positions, by every order that gets there",
    (side) => {
      const shared = new Set(Object.values(SHARED[side]).flatMap((g) => Object.keys(g.positions)));
      const orders = everyLineTo(side, shared);
      expect([...orders].flatMap(([key, lines]) => (lines.length ? [] : [key]))).toEqual([]);
      // The first line of each opening passed, so its rows have marks.
      const saved = Object.entries(INDEX).map(([id, { lines }]) => [
        id,
        { seen: [], passed: lines[0].lineEnds },
      ]);
      const progress = sideMarks(Object.fromEntries(saved), INDEX, side);
      const from = pickedFrom(side);
      const drawnBy = new Map<string, readonly string[]>();
      for (const [key, lines] of orders) {
        const books = recommended(side, key);
        const says = lines
          .flatMap((to) => [to, [...AROUND, ...to]].map((played) => ({ to, played })))
          .flatMap(({ to, played }): object | object[] => {
            const through = shippedGuides(side, played);
            const ply = played.length;
            const { picking, opening } = through.path.steps[ply];
            const book = [...bookMovesAt(through, ply)].sort();
            expect([played, new Set(book.map(([uci]) => uci))]).toEqual([played, books]);
            // A game that has picked an opening goes on in one, also where others pick from.
            if (pickedBefore(side, to)) {
              expect({ played, picking, opening }).toEqual({
                played,
                picking: false,
                opening: expect.any(String),
              });
              if (from.has(key)) return [];
            }
            // Before the other guides' lessons load, and once they have.
            if (!picking)
              return [through, withLessonsAt(through, ply)].map((guides) => {
                const view = viewOf(guides, played);
                // A drawn note shows by any order of the moves it was written for that ends as this
                // one does.
                const drawn = view.notes.flatMap(({ note, before }) =>
                  before !== undefined && isDrawn(note) ? [note.text] : [],
                );
                const moves = `${key} ${played.at(-1)} ${[...to].sort()}`;
                if (!drawnBy.has(moves)) drawnBy.set(moves, drawn);
                expect([played, drawn]).toEqual([played, drawnBy.get(moves)]);
                return { book, ...saidAt(view, side, progress) };
              });
            const lesson = shownLesson(through, ply)!;
            const view = viewOf(through, played);
            const words = candidateWords({ lesson, index: INDEX, view, learner: side, picking });
            return {
              book,
              rows: view.candidates,
              words: view.candidates.map(({ move }) => words.openings(move.uci)),
              marks: listMarks({ side, index: INDEX, progress, view, picking }),
            };
          });
        for (const said of says) expect([key, said]).toEqual([key, says[0]]);
      }
    },
  );

  it('mark a move alike before and after the other lessons load, also where others pick', () => {
    // The Open Game is picked, and the board is back on the lines that pick Black's openings.
    const sans = ['e4', 'e5', 'Bc4', 'Bc5', 'Nf3', 'Nc6'];
    const line = uciLine(...sans);
    const through = shippedGuides('black', line);
    expect(pickedFrom('black')).toContain(through.path.steps.at(-1)!.key);
    const marks = (...ids: string[]) => {
      const passed = ids.flatMap((id) =>
        cleanEndHashes(readShippedLesson(id), keyAfter(...sans, 'd3')),
      );
      const progress = sideMarks({ 'open-game': { seen: [], passed } }, INDEX, 'black');
      return [through, withLessonsAt(through, line.length)].map((guides) =>
        saidAt(viewOf(guides, line), 'black', progress).marks.get('d2d3'),
      );
    };
    // The Lucchini goes on past 4.d3 too.
    expect(marks('open-game')).toEqual([undefined, undefined]);
    expect(marks('open-game', 'lucchini')).toEqual(['passed', 'passed']);
  });

  /** White's game of `sans` through the shipped guides, and what the board shows after it. */
  const played = (...sans: string[]) => {
    const line = uciLine(...sans);
    const through = shippedGuides('white', line);
    return { line, through, view: viewOf(through, line) };
  };

  /** Each heading of the list after White's game of `sans`, with the moves under it. */
  const groupsAfter = (...sans: string[]) => {
    const { through, view } = played(...sans);
    return listGroups(view.candidates, shownLesson(through, view.ply)!.title);
  };
  /** Each heading of a list of `rows`, rare ones shown, on the page of the guide titled `home`, with its moves. */
  const listGroups = (rows: readonly Candidate[], home: string) => {
    const [rare, candidates] = [true, false].map((is) => rows.filter((row) => !!row.rare === is));
    const groups: [string | undefined, string[]][] = [];
    for (const row of shownRows({ candidates, stepRows: [], rare, rareShown: true, home })) {
      if (!groups.length || groups.at(-1)![0] !== row.under) groups.push([row.under, []]);
      groups.at(-1)![1].push(row.san);
    }
    return groups;
  };

  it('list the moves of each guide at a position under its name, those of the one the page is on first', () => {
    const evans = ['Evans Gambit', ['b4']];
    const italian = ['Italian Game', expect.arrayContaining(['c3', 'd3', 'O-O'])];
    expect(groupsAfter('Nf3', 'Nc6', 'e4', 'e5', 'Bc4', 'Bc5')).toEqual([italian, evans]);
  });

  it("list the opponent's replies that several guides have first, then the page's guide's", () => {
    expect(groupsAfter('e4', 'e5', 'Bc4', 'Nc6', 'Nc3')).toEqual([
      ['Shared', ['Nf6']],
      ['Vienna Gambit', expect.arrayContaining(['Bc5', 'd6'])],
    ]);
    // Though the Boden-Kieseritzky's are played more.
    expect(groupsAfter('e4', 'e5', 'Bc4', 'Nf6', 'Nf3').map(([heading]) => heading)).toEqual([
      "Bishop's System (Bowdler)",
      'Boden-Kieseritzky Gambit',
    ]);
  });

  /** The rows after White's game of `sans` against a person who played each reply of `games` so often, the newest first. */
  const against = (sans: readonly string[], games: Readonly<Record<string, number>>) => {
    const theirs = Object.entries(games).flatMap(([san, times]) =>
      Array.from({ length: times }, () => game('black', ...sans, san)),
    );
    return againstPerson(played(...sans).view, 1500, profileOf(...theirs)).candidates;
  };

  it('leave the main reply to how often each is played, whichever leads the list', () => {
    const sans = ['e4', 'e5', 'Bc4', 'Nf6', 'Nf3'];
    expect(mainCandidate(played(...sans).view.candidates)?.san).toBe('Nc6');
    // Of two they played as often, the newer, though d6 is the page's guide's.
    for (const games of [
      { Nc6: 1, d6: 1 },
      { d6: 1, Nc6: 1 },
    ]) {
      const rows = against(sans, games);
      expect(mainCandidate(rows)?.san).toBe(Object.keys(games)[0]);
      expect(listGroups(rows, "Bishop's System (Bowdler)")[0][1]).toEqual(['d6']);
    }
  });

  it("lead with a person's move that no guide has only where they play it more than the guides'", () => {
    const sans = ['e4', 'e5', 'Bc4', 'Nc6', 'Nc3'];
    const listed = (games: Readonly<Record<string, number>>) =>
      listGroups(against(sans, games), "Bishop's System (Bowdler)");
    const often = listed({ h6: 12, a6: 5, Nf6: 3, Bc5: 2 });
    expect(often.map(([heading]) => heading)).toEqual([undefined, 'Shared', 'Vienna Gambit']);
    expect(often[0][1]).toEqual(['h6', 'a6']);
    const seldom = listed({ Nf6: 12, h6: 3 });
    expect(seldom.map(([heading]) => heading)).toEqual(['Shared', 'Vienna Gambit', undefined]);
    expect(seldom[2][1]).toEqual(['h6']);
  });

  it("lead with a move no guide has only where it is the person's own", () => {
    const [h6, d6, a6] = ['h6', 'd6', 'a6'].map((san, n) => ({
      ...played('e4', 'e5', 'Bc4', 'Nc6', 'Nc3').view.candidates[n],
      san,
      under: undefined,
    }));
    const guides = { ...d6, under: 'Vienna Gambit' };
    const order = (...rows: Candidate[]) => underHeadings(rows).map(({ san }) => san);
    expect(order({ ...h6, guessed: true }, guides)).toEqual(['h6', 'd6']);
    // Common at their level, but they never play it.
    expect(order({ ...h6, theirGames: 0 }, guides)).toEqual(['d6', 'h6']);
    // Where they play none of the guides' moves, Stockfish's best is still last.
    expect(order({ ...h6, theirGames: 4 }, a6, guides)).toEqual(['h6', 'd6', 'a6']);
  });

  it("keep the page's guide before the others where all its replies are rare", () => {
    const sans = ['e4', 'e5', 'Bc4', 'Nf6', 'd3', 'Nc6', 'Nf3', 'Bc5', 'c3'];
    const games = { d6: 20, 'O-O': 15, h6: 10, d5: 8, Bb6: 5, b5: 1, Be7: 1, a5: 1 };
    const rows = against(sans, games);
    expect(rows.find(({ san }) => san === 'a6')?.rare).toBe(true);
    expect(listGroups(rows, "Bishop's System (Bowdler)").slice(0, 2)).toEqual([
      ["Bishop's System (Bowdler)", ['a6']],
      ['Italian Game', expect.arrayContaining(['d6'])],
    ]);
  });

  it("tell a move no guide there recommends, though another opening's guide goes on", () => {
    const left = (...sans: string[]) => {
      const { line, through } = played(...sans);
      return leftGuidesAt(through, line, line.length);
    };
    expect(left('e4', 'e5', 'Nc3', 'Nf6', 'Bc4')).toEqual({
      recommended: [{ titles: ['Vienna Gambit'], moves: ['3.f4'] }],
      goesOnIn: "Bishop's System (Bowdler)",
    });
    // The guide's own move; one that leads out of every guide; and the opponent's.
    expect(left('e4', 'e5', 'Nc3', 'Nf6', 'f4')).toBeUndefined();
    expect(left('e4', 'e5', 'Nc3', 'Nf6', 'a3')).toBeUndefined();
    expect(left('e4', 'e5', 'Nf3', 'Nf6', 'Bc4', 'Nc6')).toBeUndefined();
    // The Vienna Gambit, which plays 4.d3, goes on after 4.Nf3 too, by either order.
    expect(left('e4', 'e5', 'Bc4', 'Nc6', 'Nc3', 'Nf6', 'Nf3')).toBeUndefined();
    expect(left('e4', 'e5', 'Nc3', 'Nc6', 'Bc4', 'Nf6', 'Nf3')).toBeUndefined();
  });

  it('hold a move they recommend that the learner has still to find', () => {
    const left = (ply: number, ...sans: string[]) => {
      const line = uciLine(...sans);
      return leftGuidesAt(shippedGuides('black', line), line, ply);
    };
    // 2...d5 is the answer to 3.c3 too.
    for (const reply of [[], ['c3']])
      expect(left(4, 'e4', 'e6', 'Nf3', 'c5', ...reply)).toEqual({
        recommended: [{ titles: ['French Defence'], moves: [] }],
        goesOnIn: 'Sicilian Defence',
      });
    // 3...cxd4 is the answer to 4.e5 too, which no guide lists there.
    for (const reply of [[], ['e5']])
      expect(left(6, 'e4', 'c5', 'Nf3', 'e6', 'd4', 'd5', ...reply)).toEqual({
        recommended: [{ titles: ['Sicilian Defence'], moves: [] }],
        goesOnIn: 'French Defence',
      });
  });

  it('say of a move that ends or leaves one guide which other it goes on in', () => {
    const leads = (sans: string[], ...next: string[]) => {
      const { through, view } = played(...sans);
      const lesson = shownLesson(through, view.ply)!;
      const words = candidateWords({
        lesson,
        index: INDEX,
        view,
        learner: 'white',
        picking: false,
      });
      return next.map((san) => {
        // As a row of Stockfish's, which no guide at the position need have.
        const move = { uci: uci(...sans, san) };
        const row = { move, san, next: keyAfter(...sans, san) } as Candidate;
        return words.inGuide.leadsTo(row);
      });
    };
    expect(leads(['e4', 'e5', 'Bc4', 'Nf6', 'Nf3'], 'Nc6', 'Nxe4', 'a5')).toEqual([
      'Goes on in Italian Game',
      'Goes on in Boden-Kieseritzky Gambit',
      'Leaves the guide',
    ]);
    expect(leads(['e4', 'e5', 'Bc4', 'Nc6', 'Nc3'], 'Bc5')).toEqual(['Goes on in Vienna Gambit']);
  });

  it('say so of a guide move that ends its line on a phone too', () => {
    const { through, view } = played('e4', 'e5', 'Bc4', 'Nf6', 'Nf3');
    const { inGuide } = candidateWords({
      lesson: shownLesson(through, view.ply)!,
      index: INDEX,
      view,
      learner: 'white',
      picking: false,
    });
    const said = view.candidates.filter(inGuide.leadsAlways).map(({ san }) => san);
    expect(said).toEqual(['Nc6']);
  });

  it('end a line only for the guides that have the move to its end', () => {
    const ended = (side: Color, ...sans: string[]) => {
      const line = uciLine(...sans);
      return endedAt(shippedGuides(side, line), line, line.length);
    };
    expect(ended('black', 'd4', 'd5', 'Nf3', 'Nf6')).toContain('albin');
    // A line of the Bishop's System ends there, which has no 3.Bc4 to play after 2.Nf3 Nc6.
    expect(ended('white', 'e4', 'e5', 'Nf3', 'Nc6', 'Bc4')).not.toContain('bc4-system');
  });

  it("label an opportunity's move so by either order, where two guides have it", () => {
    const orders = [
      ['d4', 'd5', 'c4', 'dxc4', 'Nf3', 'Nf6', 'e3', 'c5', 'Bxc4', 'cxd4', 'exd4', 'Bg4'],
      ['e4', 'd5', 'd4', 'c6', 'exd5', 'cxd5', 'c4', 'dxc4', 'Bxc4', 'Nf6', 'Nf3', 'Bg4'],
    ];
    for (const sans of orders)
      expect(shippedBook('white', ...sans, 'Bxf7+').at(-1)).toBe('opportunity');
  });

  it('label a move back in a guide after the pieces went home', () => {
    const sans = ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Nf6', 'Ng1', 'Nb8', 'Bf1', 'Nc6', 'Nf3', 'Ng8'];
    expect(shippedBook('white', ...sans, 'Bc4').at(-1)).toBe('book');
  });

  it('label a move played in one guide before the game went on in another', () => {
    expect(shippedBook('white', 'e4', 'e5', 'Nf3', 'Nf6', 'Bc4', 'Nc6', 'Ng5')[4]).toBe('book');
  });

  // The orders are the ones a game left a guide's positions by, to end another's line or play a
  // move none has, and came back at a position the table of guides doesn't list.
  it.each<[Color, string, string, string]>([
    ['black', 'french', 'e4 e6 d4 c5 e5 d5 Nf3', 'cxd4'],
    ['black', 'french', 'e4 e6 d4 c5 Nc3 d5 Bd3 Nf6', 'exd5'],
    ['black', 'caro-kann', 'e4 c6 d3 d5 Nf3 c5 e5 e6 d4 Bd6 dxc5 Bxc5 Bd3', 'Ne7'],
    ['black', 'french', 'e4 e6 d4 d5 e5 c5 Nf3 Bd6 dxc5 Bxc5 Qd3 Bf8 Qd4', 'Nc6'],
    ['white', 'italian', 'e4 e5 Nf3 Nc6 Bc4 Bc5 c3 Nf6 d4 Nb8 Ng1 exd4 Nf3 Nc6', 'cxd4'],
    ['white', 'london', 'd4 d5 c4 Nf6 Nf3 Nc6 Nc3 Bf5 Bf4 dxc4 e4 Bg6', 'd5'],
    ['white', 'london', 'd4 d5 Nc3 Nf6 Bf4 c5 e3', 'cxd4'],
  ])("list %s's moves of the %s again after %s, with %s", (side, id, sans, next) => {
    const line = uciLine(...sans.split(' '));
    const through = shippedGuides(side, line);
    const { candidates, learnerToMove, place } = viewOf(through, line);
    expect(place).toBe('inside');
    const row = candidates.find(({ san }) => san === next);
    expect(row).toBeDefined();
    expect(shownLesson(through, line.length)!.id).toBe(id);
    // Only the learner's moves are recommended.
    expect(bookMovesAt(through, line.length).get(row!.move.uci)).toBe(
      learnerToMove ? 'book' : undefined,
    );
  });

  it('name the guide a game is in through the moves none of them has', () => {
    const line = uciLine('d4', 'd5', 'Nc3', 'Nf6', 'Bf4', 'a6', 'e3', 'h6');
    const through = shippedGuides('white', line);
    expect([5, 6, 7, 8].map((ply) => shownLesson(through, ply)!.id)).toEqual(
      Array<string>(4).fill('london'),
    );
  });

  it('show and credit what a guide says of the move that ends its line as the opening is picked', () => {
    // The Albin's line ends with 2...Nf6, where the Anti-London goes on.
    const shown = (...sans: string[]) => {
      const line = uciLine(...sans);
      const through = shippedGuides('black', line);
      const noted = viewOf(through, line).notes.map(({ lesson }) => lesson.id);
      const credits = creditsAt(through, line.length);
      const [own] = LESSONS.albin.sources;
      return {
        noted: noted.includes('albin'),
        credited: credits.some(({ url }) => url === own.url),
        opening: shownLesson(through, line.length)!.id,
      };
    };
    const opening = 'anti-london';
    expect(shown('d4', 'd5', 'Nf3', 'Nf6')).toEqual({ noted: true, credited: true, opening });
    // The Albin has no 1...Nf6 to say anything of.
    expect(shown('d4', 'Nf6', 'Nf3', 'd5')).toEqual({ noted: false, credited: false, opening });
  });

  it('end no line of a guide that lacks the move to its end, wherever the game goes on', () => {
    // The Sicilian's line ends with 2...c5, which it plays by 1...c5 2.d4 e6 alone.
    const line = uciLine('e4', 'e6', 'd4', 'c5', 'e5', 'd5', 'Nf3', 'Nc6');
    const through = shippedGuides('black', line);
    expect(line.flatMap((_, n) => endedAt(through, line, n + 1))).toEqual([]);
  });
});
