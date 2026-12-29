import { describe, expect, it } from '@jest/globals';

import INDEX_FILE from '@/assets/lessons/index.json';
import { type Color, COLORS, keyPast } from '@/game/replay';

import { candidateWords } from './candidateWords';
import {
  bookMoves,
  bookMovesAt,
  creditsAt,
  endedAt,
  type GameGuides,
  guideAlone,
  homeLesson,
  lessonsAlong,
  neededGuides,
  shownLesson,
  wentOnFrom,
} from './guides';
import type { PositionKey, Uci } from './lesson';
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
import { listMarks, sideMarks } from './marks';
import { guidePath, type LessonIndex, lessonIndex, namedPath, pickingPositions } from './openings';
import {
  guideLesson,
  guidesThrough,
  meetingGuides,
  MEETING_LESSONS,
  MEETING_LINE,
} from './openings.fixture';
import { sharedGuides } from './shared';
import { lessonView } from './view';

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

describe('lessonsAlong', () => {
  it('keeps what the guide left says of the moves that led to the next one', () => {
    const lesson = shownLesson(guides, 6)!;
    expect(lesson).toBe(MEETING_LESSONS.italian);
    const lessons = lessonsAlong(guides, lesson, line, 6);
    const view = lessonView({ lesson, lessons, line, ply: 6, opponent: 1500 });
    expect(view.place).toBe('inside');
    expect(view.candidates.map(({ move }) => move.uci)).toEqual(line.slice(6, 7));
    expect(view.notes.map(({ note: { text } }) => text)).toEqual([note.text]);
    expect(view.variation).toEqual([expect.objectContaining({ id: 'italian' })]);
  });

  it('asks the guide shown first of a move both have', () => {
    const lessons = lessonsAlong(guides, MEETING_LESSONS.italian, line, 6);
    // 2...Nf6 and 3.Bc4 after it are the other guide's alone; 1.e4 is in both.
    expect(lessons[0]).toBe(MEETING_LESSONS.italian);
    expect(lessons.slice(3, 6)).toEqual([kieseritzky, kieseritzky, kieseritzky]);
  });

  it('keeps what an earlier guide says of its moves under a lesson named after it', () => {
    const named: GameGuides = { ...guides, path: namedPath(guides.path, 'italian', 6) };
    const italian = shownLesson(named, 6)!;
    expect(lessonsAlong(named, italian, line, 6)).toEqual(lessonsAlong(guides, italian, line, 6));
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
    const lessons = lessonsAlong(through, lesson, whole, ply);
    const view = lessonView({ lesson, lessons, line: whole, ply, opponent: 1500 });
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
    const shared = sharedGuides(lessons, index, 'white');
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
  guidePath(INDEX, side, line)
    .steps.slice(0, -1)
    .some(({ opening }) => opening !== undefined);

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
      for (const [key, lines] of orders) {
        // A game that has picked an opening goes on in it: the test after this one.
        const picking = lines.filter((to) => !pickedBefore(side, to));
        const says = (picking.length ? picking : lines)
          .flatMap((to) => [to, [...AROUND, ...to]])
          .map((played) => {
            const through = shippedGuides(side, played);
            const ply = played.length;
            const { picking } = through.path.steps[ply];
            const book = [...bookMovesAt(through, ply)].sort();
            if (!picking) return { picking, book };
            const lesson = shownLesson(through, ply)!;
            const lessons = lessonsAlong(through, lesson, played, ply);
            const view = lessonView({ lesson, lessons, line: played, ply, opponent: 1500 });
            const words = candidateWords({ lesson, index: INDEX, view, learner: side, picking });
            return {
              picking,
              book,
              rows: view.candidates,
              words: view.candidates.map(({ move }) => words.openings(move.uci)),
              marks: listMarks({ lesson, index: INDEX, progress, view, picking }),
            };
          });
        for (const said of says) expect([key, said]).toEqual([key, says[0]]);
        expect(new Set(says[0].book.map(([uci]) => uci))).toEqual(recommended(side, key));
      }
    },
  );

  it.each(COLORS)(
    "go on in %s's opening where their moves lead to a position to pick from",
    (side) => {
      const picking = pickingPositions(
        Object.values(INDEX).flatMap((entry) =>
          entry.side === side ? entry.lines.map(({ moves }) => moves) : [],
        ),
      );
      const picked = [...everyLineTo(side, picking)].flatMap(([key, lines]) =>
        lines.filter((to) => pickedBefore(side, to)).map((to) => [key, to] as const),
      );
      // 1.e4 e5 2.Bc4 Bc5 3.Nf3 Nc6, for both sides.
      expect(picked.map(([key]) => key)).toContain(
        keyAfter('e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5'),
      );
      for (const [key, to] of picked) {
        const through = shippedGuides(side, to);
        expect(through.path.steps[to.length]).toMatchObject({
          picking: false,
          opening: expect.any(String),
        });
        const book = new Set(bookMovesAt(through, to.length).keys());
        expect([key, book]).toEqual([key, recommended(side, key)]);
      }
    },
  );

  it('label a move back in a guide after the pieces went home', () => {
    const sans = ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Nf6', 'Ng1', 'Nb8', 'Bf1', 'Nc6', 'Nf3', 'Ng8'];
    expect(shippedBook('white', ...sans, 'Bc4').at(-1)).toBe('book');
  });

  it('label a move played in one guide before the game went on in another', () => {
    expect(shippedBook('white', 'e4', 'e5', 'Nf3', 'Nf6', 'Bc4', 'Nc6', 'Ng5')[4]).toBe('book');
  });
});
