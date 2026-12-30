import { describe, expect, it } from '@jest/globals';

import { lineSans } from '@/game/replay';
import { type SavedSetup, savedKey } from '@/opportunity/saved';
import { personLesson } from '@/profile/lesson';
import { game } from '@/profile/profile.fixture';
import { positionHash, UNTOUCHED } from '@/progress/progress';

import { cleanLineEnds } from './cleanRun';
import type { Lesson } from './lesson';
import { keyAfter, readShippedLesson, SAMPLE, uci, uciLine } from './lesson.fixture';
import { opportunityMarks } from './marks';
import { type CountedLesson, lessonOpportunities } from './opportunities';
import { BC5, START, withoutStoredLines } from './opportunityGuide.fixture';
import {
  countOpportunities,
  type LessonRow,
  lessonRows,
  opportunityRows,
  type OpportunityRow,
} from './opportunityList';

/** The Stafford, its set-ups storing the lines their guides read. */
const GUIDED = readShippedLesson('stafford');
/** The same with none stored: rows without guides. */
const UNGUIDED = withoutStoredLines(GUIDED);
const BAND = 2;
const BOARD = uciLine(...START);
const BC5_KEY = keyAfter(...BC5);

/** `lesson` as the list takes it, counted as it is unless a person's games change it. */
const counted = (lesson: Lesson, shipped = lesson): CountedLesson => ({
  shipped,
  lesson,
  band: BAND,
});
/** The rows of all of `lessons`, listed whole. */
const allRows = (lessons: readonly CountedLesson[], line = BOARD, progress = UNTOUCHED) =>
  lessonRows({ lessons, guides: lessons, line, progress });
const rowsOf = (lesson = UNGUIDED, line = BOARD) => allRows([counted(lesson)], line);

const MAIA = { from: 'maia', rating: 1500 } as const;
const LICHESS = { from: 'lichess', band: 1400 } as const;

/** A set-up of the learner's own that `sans` enters, where the opponent errs with `mistake`. */
const own = (
  sans: string[],
  mistake: string,
  { source = MAIA, reach = 0.1 }: Partial<SavedSetup> = {},
): SavedSetup => ({
  line: uciLine(...sans),
  source,
  reach,
  trapped: 0.2,
  gain: 0.1,
  lines: [{ uci: uci(...sans, mistake), share: 0.2, cost: 0.3 }],
  measured: false,
});

/** 5.d3 Bc5, which the Stafford lists too. */
const LISTED = own(BC5, 'Bg5');
/** Set-ups the Stafford has no row for. */
const QD4 = own([...START, 'd3', 'Bc5', 'Be2', 'Qd4'], 'O-O');
const BE7 = own([...START, 'd3', 'Be7'], 'Bg5');
const BD6 = own([...START, 'd3', 'Bd6'], 'Bg5', { source: LICHESS });

/** Each row's move, "own" set-up and what a press opens: a guide's `from`, or the game. */
const brief = (row: OpportunityRow) => [
  row.move,
  row.own?.from,
  row.press.opens === 'guide' ? `guide ${row.press.from}` : 'game',
];
/** A row's move, and the last move its press plays, by name. */
const played = ({ move, press }: OpportunityRow) => [
  move,
  press.opens === 'game' && lineSans(press.line).at(-1),
];
const at = (rows: readonly LessonRow[], key: string) => rows.find((row) => row.key === key)!;

describe('lessonRows', () => {
  it("lists what a person's games never get to last", () => {
    const rows = rowsOf(personLesson(GUIDED, [game('white', ...BC5)]));
    const left = rows.map(({ move, left }) => [move, left?.games]);
    // His one game got to 5...Bc5. It never plays on to 6...Ng4 or 8.d3.
    expect(left[0]).toEqual(['5...Bc5', undefined]);
    expect(left).toContainEqual(['6...Ng4', 1]);
    expect(left.at(-1)).toEqual(['8.d3', 1]);
    const first = left.findIndex(([, games]) => games);
    expect(left.slice(first).every(([, games]) => games === 1)).toBe(true);
  });

  it("doubts a row whose numbers or counts rest on one of a person's games", () => {
    const doubtAt = (lesson: Lesson, ...games: ReturnType<typeof game>[]) =>
      at(rowsOf(personLesson(lesson, games)), BC5_KEY).doubt;
    const there = game('white', ...BC5);
    const fell = game('white', ...BC5, 'Bg5');
    const other = game('white', ...START, 'Nc3');
    for (const lesson of [GUIDED, UNGUIDED]) {
      // How often they get there, though they never moved from it.
      expect(doubtAt(lesson, there)).toBe('restsOnce');
      expect(doubtAt(lesson, there, other, other, other, other)).toBe('restsOnce');
      expect(doubtAt(lesson, there, there)).toBeUndefined();
      expect(doubtAt(lesson, fell, fell)).toBeUndefined();
      // They got there twice, and moved from it in one of those games, past every trap.
      expect(doubtAt(lesson, there, game('white', ...BC5, 'a3'))).toBe('passedOnce');
      // Their only game from the board went another way.
      expect(doubtAt(lesson, other)).toBe('passedOnce');
      expect(doubtAt(lesson, other, other)).toBeUndefined();
      // Two mistakes, once each: its chance rests on both games, the count it shows on one.
      expect(doubtAt(lesson, fell, game('white', ...BC5, 'Nc3'))).toBe('playedOnce');
    }
    // How often they fall for it, which only its lines tell.
    expect(doubtAt(GUIDED, there, fell)).toBe('restsOnce');
    expect(doubtAt(UNGUIDED, there, fell)).toBe('playedOnce');
  });

  it('lists the set-ups, then the mistakes no set-up holds, in the order they rank', () => {
    const board = uciLine('e4', 'e5');
    const { setups, mistakes } = lessonOpportunities(UNGUIDED, BAND, board);
    expect(setups.length * mistakes.length).toBeGreaterThan(0);
    const rows = rowsOf(UNGUIDED, board);
    expect(rows.map(({ key }) => key)).toEqual([
      ...setups.map(({ key }) => key),
      ...mistakes.map(({ next }) => next),
    ]);
    // The first of each: a press plays up to the set-up's entering move, and through the mistake.
    expect([rows[0], rows[setups.length]].map(played)).toEqual([
      ['6...Ng4', 'Bc4'],
      ['6.Bg5', 'Bg5'],
    ]);
  });

  it('names a row by its mistake, else says the moves before its move', () => {
    const board = uciLine('e4', 'e5');
    const said = (lesson: Lesson) =>
      rowsOf(lesson, board).map(({ name, leadIn }) => name ?? leadIn);
    for (const words of said(UNGUIDED)) expect(words).toMatch(/^after \d+\./);
    const named: Lesson = {
      ...UNGUIDED,
      positions: Object.fromEntries(
        Object.entries(UNGUIDED.positions).map(([key, entry]) => [
          key,
          {
            ...entry,
            moves: entry.moves.map((move) =>
              move.mistake ? { ...move, mistake: { ...move.mistake, name: 'Trap' } } : move,
            ),
          },
        ]),
      ),
    };
    expect(new Set(said(named))).toEqual(new Set(['Trap']));
    for (const { leadIn } of rowsOf(named, board)) expect(leadIn).toBeUndefined();
  });

  it("previews a guided row as its guide's cause, with its idea, not as the likeliest mistake", () => {
    // The lesson counts another of a set-up's mistakes far more often than its stored lines do.
    const key = BC5_KEY;
    const entry = GUIDED.positions[key];
    const { mistake: cause } = at(rowsOf(GUIDED), key).setup;
    const likeliest = entry.moves.find(({ uci, mistake }) => mistake && uci !== cause)!.uci;
    const moves = entry.moves.map((move) =>
      move.uci === likeliest ? { ...move, games: move.games!.map(() => 1e6) } : move,
    );
    const recounted: Lesson = {
      ...GUIDED,
      positions: { ...GUIDED.positions, [key]: { ...entry, games: undefined, moves } },
    };
    const { setups } = lessonOpportunities(recounted, BAND, BOARD);
    expect(setups.find((setup) => setup.key === key)!.cues[0].move.uci).toBe(likeliest);
    const rows = rowsOf(recounted).flatMap((row) => [row, ...row.nested]);
    const guided = rows.filter(({ outline }) => outline?.cause);
    for (const { setup, outline } of guided)
      expect(setup).toMatchObject({
        mistake: outline!.cause!.reply.move.uci,
        ...(outline!.idea?.ideas && { ideas: outline!.idea.ideas }),
      });
    expect(guided.some(({ setup }) => setup.ideas)).toBe(true);
    expect(guided.find((row) => row.key === key)!.setup.mistake).toBe(cause);
  });

  it("marks what is left to practice of the lesson, whoever's games count", () => {
    // Ned plays one of the replies, and Practice plays the others too.
    const his = personLesson(GUIDED, [game('white', ...BC5, 'Bg5')]);
    const passed = cleanLineEnds(his, BC5_KEY).map(positionHash);
    const progress = { ...UNTOUCHED, passed };
    const marked = (lesson: Lesson, shipped: Lesson) =>
      at(allRows([counted(lesson, shipped)], BOARD, progress), BC5_KEY).mark;
    expect(marked(his, his)).toBe('passed');
    expect(marked(his, GUIDED)).toBeUndefined();
  });

  it('marks its set-ups and its mistakes', () => {
    const board = uciLine('e4', 'e5');
    const { setups, mistakes } = lessonOpportunities(UNGUIDED, BAND, board);
    const [[setup], [mistake]] = [setups, mistakes];
    const seen = [setup.key, mistake.next].map(positionHash);
    const rows = allRows([counted(UNGUIDED)], board, { ...UNTOUCHED, seen });
    expect([at(rows, setup.key), at(rows, mistake.next)].map(({ mark }) => mark)).toEqual([
      'seen',
      'seen',
    ]);
  });

  it('opens the guide of a set-up that stores its lines, over those further down it', () => {
    const rows = rowsOf(GUIDED);
    const row = at(rows, BC5_KEY);
    expect(row).toMatchObject({ move: '5...Bc5', press: { opens: 'guide' } });
    const listed = new Set(
      lessonOpportunities(GUIDED, BAND, BOARD).setups.map((setup) => setup.key),
    );
    const nested = row.outline!.nested;
    const keysIn = (some: typeof rows) =>
      some.flatMap((each) => [each, ...each.nested]).map(({ key }) => key);
    // A set-up two guides lead to is set in under the higher row.
    const above = new Set(keysIn(rows.slice(0, rows.indexOf(row))));
    expect(row.nested.map(({ key }) => key)).toEqual(
      nested.filter((key) => listed.has(key) && !above.has(key)),
    );
    expect(row.further).toBe(nested.filter((key) => !listed.has(key)).length);
    expect(row.nested.length * row.further).toBeGreaterThan(0);
    // Set in under one row, a set-up has no other.
    const keys = keysIn(rows);
    expect(new Set(keys).size).toBe(keys.length);
  });
});

describe('lessonRows of several guides', () => {
  /** The Stafford's lines in another guide, whose replies each win twice as much. */
  const RICHER: Lesson = {
    ...GUIDED,
    id: 'richer',
    title: 'Richer',
    positions: Object.fromEntries(
      Object.entries(GUIDED.positions).map(([key, entry]) => [
        key,
        entry.setup
          ? { ...entry, setup: { ...entry.setup, won: entry.setup.won.map((won) => won * 2) } }
          : entry,
      ]),
    ),
  };
  const of = (line: string[], ...lessons: Lesson[]) =>
    allRows(
      lessons.map((each) => counted(each)),
      line,
    );
  const every = (rows: readonly LessonRow[]) => rows.flatMap((row) => [row, ...row.nested]);
  const rowId = ({ key, setup: { at, mistake } }: OpportunityRow) =>
    key === at ? key : `${at} ${mistake}`;

  it('lists what several have once, as the first of them has it', () => {
    const listed = (...lessons: Lesson[]) =>
      new Map(every(of(BOARD, ...lessons)).map((row) => [rowId(row), row]));
    for (const [first, second] of [
      [GUIDED, RICHER],
      [RICHER, GUIDED],
    ]) {
      const alone = listed(first);
      const both = listed(first, second);
      // Those in the first list have its numbers; the rest are the second's, as where a set-up pays
      // too little in the first.
      expect([...both].filter(([, { guide }]) => guide.id === first.id).length).toBeGreaterThan(0);
      for (const [id, { guide, meters }] of both) {
        const own = alone.get(id);
        expect([id, guide.id]).toEqual([id, own ? first.id : second.id]);
        if (own) expect([id, meters]).toEqual([id, own.meters]);
      }
      expect(every(of(BOARD, first, second))).toHaveLength(both.size);
    }
    const best = (lesson: Lesson) => listed(lesson).get(BC5_KEY)!.meters.share;
    expect(best(RICHER)).not.toBe(best(GUIDED));
  });

  it('ranks those of each guide together, each saying whose it is and opening there', () => {
    const board = uciLine('e4', 'e5', 'Bc4', 'Nc6', 'Nf3');
    const [italian, evans] = ['italian', 'evans-gambit'].map((id) => readShippedLesson(id));
    const rows = of(board, italian, evans);
    const alone = [italian, evans].flatMap((lesson) => every(of(board, lesson)));
    const ids = (some: readonly LessonRow[]) => every(some).map(rowId).sort();
    expect(ids(rows)).toEqual([...new Set(alone.map(rowId))].sort());
    const guides = rows.map(({ guide }) => guide.id);
    // Neither guide's all come first.
    expect(guides.slice(0, guides.lastIndexOf('italian'))).toContain('evans-gambit');
    expect(guides.slice(0, guides.lastIndexOf('evans-gambit'))).toContain('italian');
    for (const { press, guide } of every(rows))
      if (press.opens === 'guide') expect(press.lesson).toBe(guide.id);
  });

  it('lists a mistake of one only where no guide has a set-up it is played at', () => {
    const board = uciLine('e4', 'e5');
    const [{ key }] = lessonOpportunities(UNGUIDED, BAND, board).setups;
    const { setup: _, ...entry } = UNGUIDED.positions[key];
    // Without its measure, the position's mistakes are rows of their own.
    const unmeasured: Lesson = {
      ...UNGUIDED,
      id: 'unmeasured',
      positions: { ...UNGUIDED.positions, [key]: entry },
    };
    const mistakesAt = (rows: readonly LessonRow[]) =>
      rows.filter((row) => row.setup.at === key && row.key !== key).length;
    expect(mistakesAt(of(board, unmeasured))).toBeGreaterThan(0);
    expect(mistakesAt(of(board, unmeasured, UNGUIDED))).toBe(0);
  });

  it('marks as passed what each guide that plays it has passed', () => {
    // Only this one goes on to 6.Bg5's reply.
    const [short, long] = ['short', 'long'].map((id) => ({ ...GUIDED, id }));
    const { [BC5_KEY]: entry, ...positions } = short.positions;
    const cut: Lesson = {
      ...short,
      positions: { ...positions, [BC5_KEY]: { ...entry, moves: [] } },
    };
    const progressIn = (...done: Lesson[]) => ({
      ...UNTOUCHED,
      passed: done.flatMap((lesson) => cleanLineEnds(lesson, BC5_KEY).map(positionHash)),
    });
    const passedIn = (...done: Lesson[]) =>
      opportunityMarks([cut, long], progressIn(...done)).ofSetup(
        lessonOpportunities(long, BAND, BOARD).setups.find((setup) => setup.key === BC5_KEY)!,
      );
    expect(passedIn(cut)).not.toBe('passed');
    expect(passedIn(cut, long)).toBe('passed');
    // Filtered to one of them, its row says the same.
    const [guides, listed] = [[cut, long], [long]].map((some) => some.map((each) => counted(each)));
    const markOf = (...done: Lesson[]) =>
      at(
        lessonRows({ lessons: listed, guides, line: BOARD, progress: progressIn(...done) }),
        BC5_KEY,
      ).mark;
    expect(passedIn(long)).not.toBe('passed');
    expect(markOf(long)).toBe(passedIn(long));
    expect(markOf(cut, long)).toBe('passed');
  });
});

describe('countOpportunities', () => {
  it('counts what the list has of the guides given: a save no guide lists, once', () => {
    const none = { ...SAMPLE, id: 'none' };
    const saved = [
      { lesson: GUIDED, setups: [LISTED, QD4] },
      { lesson: none, setups: [QD4, BD6] },
    ];
    const count = (...lessons: Lesson[]) =>
      countOpportunities(
        lessons.map((lesson) => counted(lesson)),
        saved,
        BOARD,
      );
    const { setups, mistakes } = lessonOpportunities(GUIDED, BAND, BOARD);
    const listed = setups.length + mistakes.length;
    expect(count(none)).toBe(2);
    expect(count(GUIDED)).toBe(listed + 1);
    expect(count(GUIDED, none)).toBe(listed + 2);
  });
});

describe('opportunityRows', () => {
  /** The list of `rows` with set-ups `saved` in the Stafford and `found` there. */
  const listed = (
    rows: readonly LessonRow[],
    saved: readonly SavedSetup[],
    found: readonly SavedSetup[],
  ) =>
    opportunityRows(rows, [{ lesson: GUIDED, setups: saved }], { lesson: GUIDED, setups: found }, [
      GUIDED.id,
    ]);

  it("lists only the lesson's rows where nothing is saved or found", () => {
    const lesson = rowsOf(GUIDED);
    expect(listed(lesson, [], [])).toEqual({ lesson, saved: [], found: [] });
  });

  it('lists a set-up both saved and found with the saved ones, each source apart', () => {
    const best = own([...START, 'd3', 'Bg4'], 'Bg5', { reach: 0.5 });
    const { saved, found } = listed([], [QD4, best, BD6], [QD4, BE7, LISTED]);
    expect(saved.map(({ source, rows }) => [source, rows.map(brief)])).toEqual([
      [LICHESS, [['5...Bd6', 'saved', 'guide saved']]],
      [
        MAIA,
        [
          ['5...Bg4', 'saved', 'guide saved'],
          ['6...Qd4', 'saved', 'guide saved'],
        ],
      ],
    ]);
    expect(found.map(brief)).toEqual([
      ['5...Be7', 'found', 'guide found'],
      ['5...Bc5', 'found', 'guide found'],
    ]);
  });

  it.each([
    ['saved', [LISTED], []],
    ['found', [], [LISTED]],
    ['saved', [LISTED], [LISTED]],
  ] as const)('leaves a %s set-up to the lesson row that lists it', (from, saved, found) => {
    const rows = listed(rowsOf(), saved, found);
    expect([rows.saved, rows.found]).toEqual([[], []]);
    // The lesson stores no lines for it, so its row opens the learner's own.
    expect(at(rows.lesson, BC5_KEY)).toMatchObject({
      own: { from, lesson: GUIDED, setup: LISTED },
      press: { opens: 'guide', lesson: 'stafford', from },
    });
    const guided = listed(rowsOf(GUIDED), saved, found);
    const row = at(guided.lesson, BC5_KEY);
    expect(row.own).toEqual({ from, lesson: GUIDED, setup: LISTED });
    expect(row.press).toEqual({ opens: 'guide', lesson: 'stafford' });
  });

  it('lists none saved in a guide the list is filtered from, but says what it shows is saved', () => {
    const list = (saved: SavedSetup, guides: readonly string[]) =>
      opportunityRows(
        rowsOf(GUIDED),
        [{ lesson: GUIDED, setups: [saved] }],
        { lesson: GUIDED, setups: [QD4] },
        guides,
      );
    expect(list(BD6, [GUIDED.id]).saved).toHaveLength(1);
    expect(list(BD6, ['slav']).saved).toEqual([]);
    const { lesson, found } = list(LISTED, ['slav']);
    expect(at(lesson, BC5_KEY).own).toEqual({ from: 'saved', lesson: GUIDED, setup: LISTED });
    expect(found.map(brief)).toHaveLength(1);
  });

  it('lists a found set-up by what was found, though a guide the list is filtered from has it saved', () => {
    const [saved, setup] = [BD6, own([...START, 'd3', 'Bd6'], 'Bg5', { reach: 0.4 })];
    const other = { lesson: { ...GUIDED, id: 'other', title: 'Other' }, setups: [saved] };
    const { found } = opportunityRows([], [other], { lesson: GUIDED, setups: [setup] }, [
      GUIDED.id,
    ]);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({
      guide: { id: GUIDED.id },
      meters: { reach: 0.4 },
      press: { opens: 'guide', lesson: GUIDED.id, from: 'found' },
      // Its bookmark forgets the save.
      own: { from: 'saved', setup: saved },
    });
  });

  it('has one saved in several guides as the guide the list shows has it', () => {
    const [here, other] = [
      { lesson: GUIDED, setups: [BD6] },
      { lesson: { ...GUIDED, id: 'other', title: 'Other' }, setups: [BD6] },
    ];
    const { saved } = opportunityRows([], [other, here], { lesson: GUIDED, setups: [] }, [
      GUIDED.id,
    ]);
    expect(saved.flatMap(({ rows }) => rows).map(({ guide }) => guide.id)).toEqual([GUIDED.id]);
  });

  it("leaves one to the lesson's row for the mistake it sets up", () => {
    const board = uciLine('e4', 'e5');
    const [mistake] = lessonOpportunities(UNGUIDED, BAND, board).mistakes;
    const { key, next, move, line } = mistake;
    const setup: SavedSetup = {
      ...LISTED,
      line: line.slice(0, -1),
      lines: [{ uci: move.uci, cost: 0.3 }],
    };
    const rows = listed(rowsOf(UNGUIDED, board), [setup], []);
    expect(rows.saved).toEqual([]);
    // The guide opens at the row's set-up, not at the position the mistake leads to, which keys the row.
    expect(at(rows.lesson, next)).toMatchObject({
      setup: { at: key },
      own: { from: 'saved', setup },
      press: { opens: 'guide', from: 'saved' },
    });
  });

  it("leaves one to the row set in under another's", () => {
    const parent = at(rowsOf(GUIDED), BC5_KEY);
    const [child] = parent.nested;
    const line = lessonOpportunities(GUIDED, BAND, BOARD).setups.find(
      ({ key }) => key === child.key,
    )!.line;
    const setup: SavedSetup = {
      ...LISTED,
      line,
      lines: [{ uci: child.setup.mistake!, cost: 0.3 }],
    };
    const rows = listed(rowsOf(GUIDED), [setup], []);
    expect(rows.saved).toEqual([]);
    expect(at(rows.lesson, BC5_KEY).nested[0].own).toEqual({
      from: 'saved',
      lesson: GUIDED,
      setup,
    });
  });

  it("keeps a found set-up's row as the search sharpens it, with its new numbers and mistake", () => {
    const sharper: SavedSetup = {
      ...QD4,
      trapped: 0.4,
      lines: [{ uci: 'c2c3', share: 0.4, cost: 0.2 }, ...QD4.lines],
    };
    const [before, after] = [QD4, sharper].map((each) => listed([], [], [each]).found[0]);
    expect(after.key).toBe(before.key);
    expect(after.key).toBe(savedKey(QD4));
    expect([before, after].map(({ meters, setup }) => [meters.share, setup.mistake])).toEqual([
      [0.2, 'e1g1'],
      [0.4, 'c2c3'],
    ]);
  });
});
