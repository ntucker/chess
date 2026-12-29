import { describe, expect, it } from '@jest/globals';
import { INITIAL_FEN } from 'chessops/fen';

import { type Mark, positionHash } from '@/progress/progress';

import { cleanLineEnds, linePlace, walkClean } from './cleanRun';
import { bookMoves, guideAlone } from './guides';
import { countedBranches, guideWalk, sourceWalk, walkTraps } from './guideWalk';
import type { Lesson, SetupNode } from './lesson';
import { keyAfter, readShippedLesson, uci, uciLine, viewAfter, withMoves } from './lesson.fixture';
import { guideMarks, steering } from './marks';
import { guideOrder } from './mistakes';
import { lessonOpponent } from './opponent';
import { BC5, START, storingLines } from './opportunityGuide.fixture';
import { type GuideReply, guideOf, guideRows, opportunityGuide } from './opportunityGuide';
import { guideLesson } from './openings.fixture';
import { lessonIndex, openingsLesson } from './openings';
import { candidates, lineKeys } from './select';
import { setupTree } from './setupTree';

const STAFFORD = readShippedLesson('stafford');
const BAND_1400 = STAFFORD.popularity!.ratingBands.indexOf(1400);
const GUIDE = opportunityGuide(STAFFORD, keyAfter(...BC5), BAND_1400)!;
const WALK = guideWalk(STAFFORD, GUIDE);

// One trap, Black's c8 bishop taking White's queen on g4: 10.Qxg4? under 6.Be2, 14.Qxg4? under 6.Be3.
const BE2_TO_QXG4 = ['Be2', 'Ng4', 'O-O', 'h5', 'h3', 'Qd6', 'Bxg4', 'hxg4', 'Qxg4'];
/** 11.d4?, where Black's h-pawn takes on h3, under 8.h3. */
const BE2_TO_D4 = ['Be2', 'Ng4', 'O-O', 'h5', 'h3', 'Qd6', 'Bxg4', 'hxg4', 'e5', 'Qg6', 'd4'];
const BE3_TO_QXG4 = [
  ...['Be3', 'Bxe3', 'fxe3', 'Ng4', 'Qf3', 'Qg5', 'Qf4', 'Qc5', 'Kd2', 'Qe7'],
  ...['Nc3', 'g5', 'Qg3', 'h5', 'Be2', 'h4', 'Qxg4'],
];
/** The line ends a clean run reaches through the board after `sans`. */
const endsAfter = (sans: string[]) => cleanLineEnds(WALK, keyAfter(...BC5, ...sans));

const movesAt = (sans: string[], walk = WALK) =>
  walk.positions[keyAfter(...sans)]?.moves.map(({ uci }) => uci);

describe('guideWalk', () => {
  it("keeps the lesson's book move beside the guide's: 6.Be2 Ng4 is guided, 6…h5 book", () => {
    const at = [...BC5, 'Be2'];
    expect(STAFFORD.positions[keyAfter(...at)].moves.find(({ book }) => book)?.uci).toBe(
      uci(...at, 'h5'),
    );
    expect(WALK.positions[keyAfter(...at)].moves).toEqual([
      expect.objectContaining({ uci: uci(...at, 'Ng4'), guided: true }),
      expect.objectContaining({ uci: uci(...at, 'h5'), book: true }),
    ]);
    expect(WALK.positions[keyAfter(...at)].moves[0].book).toBeUndefined();
    const h5 = uciLine(...at, 'h5');
    expect(bookMoves(guideAlone(WALK, h5), h5).at(-1)).toBe('book');
  });

  it("follows the guide's answer, not the book's, in a mistake's line: 6.Be2 Ng4", () => {
    expect(guideOrder(WALK, keyAfter(...BC5, 'Be2'), 'black')[0].uci).toBe(
      uci(...BC5, 'Be2', 'Ng4'),
    );
  });

  it('ends the line at a book move the guide goes on without: 6.Be2 h5', () => {
    const at = keyAfter(...BC5, 'Be2', 'h5');
    expect(STAFFORD.positions[at].moves.length).toBeGreaterThan(0);
    expect(linePlace(WALK, at)).toBe('end');
    const { variation, notes, games } = STAFFORD.positions[at];
    expect(WALK.positions[at]).toEqual({ variation, notes, games, moves: [] });
  });

  it("keeps only the fields a run reads of the lesson's positions: not 5…Bc5's `setup`", () => {
    expect(STAFFORD.positions[GUIDE.key].setup).toBeDefined();
    const kept = new Set(
      Object.values(WALK.positions).flatMap((position) => Object.keys(position)),
    );
    expect([...kept].sort()).toEqual(['games', 'moves', 'notes', 'variation']);
  });

  it('keeps a move the lesson books a book move: 6.Bg5 Nxe4', () => {
    expect(WALK.positions[keyAfter(...BC5, 'Bg5')].moves).toEqual([
      expect.objectContaining({ uci: uci(...BC5, 'Bg5', 'Nxe4'), book: true }),
    ]);
  });

  it('keeps only the moves that get to the set-up before it', () => {
    expect(movesAt(BC5.slice(0, -1))).toEqual([uci(...BC5)]);
    expect(movesAt(BC5.slice(0, -2))).toEqual([uci(...BC5.slice(0, -1))]);
  });

  it("plays every row the guide shows, nested set-ups' own lines too", () => {
    const shown = guideRows(GUIDE).filter((row): row is GuideReply => row !== undefined);
    // 6.Be2 Ng4 7.O-O h5 is a set-up with lines of its own, which go on past 5…Bc5's.
    expect(shown.map(({ next }) => next)).toContain(
      keyAfter(...BC5, 'Be2', 'Ng4', 'O-O', 'h5', 'h3', 'Qd6'),
    );
    for (const { after, answer } of shown.filter(({ answer }) => answer))
      expect(WALK.positions[after]?.moves.map(({ uci }) => uci)).toContain(answer!.uci);
  });

  it('ends a line where the guide does: no reply after 6.Be2 Ng4 7.Bxg4 Qh4 8.Qf3 Qxg4 leads to a trap', () => {
    const line = [...BC5, 'Be2', 'Ng4', 'Bxg4', 'Qh4', 'Qf3', 'Qxg4'];
    // The stored lines go on: 9.Qg3 is stored after 8...Qxg4.
    const stored = uciLine(...line)
      .slice(BC5.length)
      .reduce<SetupNode | undefined>(
        (node, move) => node?.moves.find(({ uci }) => uci === move)?.then,
        setupTree(STAFFORD, GUIDE.key),
      );
    expect(stored?.moves.map(({ uci }) => uci)).toContain(uci(...line, 'Qg3'));
    expect(linePlace(WALK, keyAfter(...line))).toBe('end');
    expect(WALK.positions[keyAfter(...line, 'Qg3')]).toBeUndefined();
  });

  it('leaves the lesson as it is, and is the same walk asked again', () => {
    const at = keyAfter(...BC5, 'Be2');
    expect(STAFFORD.positions[at].moves.map(({ uci }) => uci)).toEqual([uci(...BC5, 'Be2', 'h5')]);
    expect(guideWalk(STAFFORD, GUIDE)).toBe(WALK);
  });

  it('ends each line where the stored lines stop: 6.Bg5 Nxe4 7.Bxd8 Bxf2+ is mate', () => {
    const mate = keyAfter(...BC5, 'Bg5', 'Nxe4', 'Bxd8', 'Bxf2+');
    expect(linePlace(WALK, mate)).toBe('end');
    expect(linePlace(WALK, keyAfter(...BC5))).toBe('inside');
  });

  it("takes no counts at a line's end, where another line may go on with its own", () => {
    const end = [...BC5, 'h3', 'Nxe4'];
    const line: SetupNode = {
      moves: [
        {
          uci: uci(...BC5, 'h3'),
          then: { moves: [{ uci: uci(...end), then: { games: [3], moves: [] } }] },
        },
      ],
    };
    const lesson = storingLines(STAFFORD, BC5, line);
    const guide = opportunityGuide(lesson, keyAfter(...BC5), BAND_1400)!;
    const ended = guideWalk(lesson, guide).positions[keyAfter(...end)];
    expect(ended).toEqual(expect.objectContaining({ moves: [] }));
    expect(ended.games).toBeUndefined();
  });

  it("lists the replies a run passes: those 10% or more of every band's games", () => {
    const h3 = GUIDE.replies.find(({ move }) => move.san === 'h3')!;
    // The guide's marks also have rows further down, by ids that hold the learner's answers.
    const marks = new Map<string, Mark>([
      [h3.id, 'passed'],
      [h3.replies[0].id, 'passed'],
    ]);
    const branches = countedBranches(WALK, GUIDE, marks);
    expect(branches.map(({ move, mark }) => [move.san, mark])).toEqual([
      ['Be2', undefined],
      ['h3', 'passed'],
      ['Bg5', undefined],
      ['Be3', undefined],
    ]);
  });
});

describe("a walk's notes", () => {
  const BERLIN = readShippedLesson('berlin');
  const CASTLED = ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'Nf6', 'O-O'];
  /** The route to the "Bishop pin on d5" set-up. */
  const PIN = [
    ...[...CASTLED, 'Nxe4', 'Bxc6', 'dxc6', 'Re1', 'Nd6', 'Nxe5', 'Be7', 'd4', 'O-O'],
    ...['Bf4', 'Re8', 'Nd2', 'Bf8', 'Qf3', 'Be6'],
  ];
  const walk = guideWalk(BERLIN, opportunityGuide(BERLIN, keyAfter(...PIN), 0)!);
  const notesAfter = (lesson: Lesson, sans: string[]) =>
    viewAfter(lesson, sans).notes.map(({ note }) => note);

  it("draw the lesson's traps, moves the walk doesn't play too: 4.O-O names 4…a6?", () => {
    const a6 = uci(...CASTLED, 'a6');
    expect(movesAt(CASTLED, walk)).not.toContain(a6);
    const notes = notesAfter(walk, CASTLED);
    expect(notes).toEqual(notesAfter(BERLIN, CASTLED));
    expect(notes.flatMap(({ ideas = [] }) => ideas)).toContainEqual(
      expect.objectContaining({ type: 'trap', moves: expect.arrayContaining([a6]) }),
    );
  });

  it("draw the walk's line where the walk plays the mark: 6.dxe5? Qxd1+, as the run plays it", () => {
    const caroKann = readShippedLesson('caro-kann');
    const e5 = ['e4', 'c6', 'd4', 'd5', 'Nd2', 'dxe4', 'Nxe4', 'Bf5', 'Nc5', 'e5'];
    const caroWalk = guideWalk(caroKann, opportunityGuide(caroKann, keyAfter(...e5), 0)!);
    const dxe5 = uciLine(...e5, 'dxe5', 'Qxd1+').slice(e5.length);
    // The lesson's line goes on (7.Kxd1 Bc5 …); the walk's, which the run plays, stops there.
    expect(notesAfter(caroKann, e5).flatMap(({ ideas = [] }) => ideas)).toContainEqual(
      expect.objectContaining({
        type: 'trap',
        moves: expect.arrayContaining([...dxe5, uci(...e5, 'dxe5', 'Qxd1+', 'Kxd1')]),
      }),
    );
    expect(notesAfter(caroWalk, e5).flatMap(({ ideas = [] }) => ideas)).toContainEqual(
      expect.objectContaining({ type: 'trap', moves: dxe5 }),
    );
  });
});

describe("a walk's marks", () => {
  it('cue a stored line only as far as the walk plays it: 4…exd5? 5.e5 in the London, where the walk goes on 5…d4, not 5…Ne4', () => {
    const london = readShippedLesson('london');
    const e4 = ['d4', 'c5', 'd5', 'Nf6', 'Nc3', 'e6', 'e4'];
    const set = [...e4, 'exd5', 'e5', 'd4', 'exf6'];
    const walk = guideWalk(london, opportunityGuide(london, keyAfter(...set), 0)!);
    const cued = (lesson: Lesson) => viewAfter(lesson, [...e4, 'exd5']).cue?.line;
    expect(cued(london)).toEqual(uciLine(...e4, 'exd5', 'e5', 'Ne4', 'Nxd5').slice(e4.length));
    expect(cued(walk)).toEqual(uciLine(...e4, 'exd5', 'e5').slice(e4.length));
  });
});

describe('guideMarks', () => {
  it('passes a branch once every line end that counts below it is passed', () => {
    const bg5 = GUIDE.replies.find(({ move }) => move.san === 'Bg5')!;
    const ends: string[] = [];
    walkClean(WALK, bg5.after, (key) => (ends.push(key), true));
    expect(ends.length).toBeGreaterThan(0);
    const progress = { seen: [], passed: ends.map(positionHash) };
    const marks = guideMarks(WALK, progress, GUIDE);
    expect(marks.get(bg5.id)).toBe('passed');
    expect(marks.get(GUIDE.replies.find(({ move }) => move.san === 'Be2')!.id)).toBeUndefined();
  });
});

describe('walkTraps', () => {
  it("holds one trap's boards under different replies: Black's c8 bishop takes a queen on g4", () => {
    // In walk order: 6.Be3's board first.
    const boards = [new Set(endsAfter(BE3_TO_QXG4)), new Set(endsAfter(BE2_TO_QXG4))];
    expect(walkTraps(WALK)).toContainEqual(boards);
    expect(walkTraps(WALK)).toBe(walkTraps(WALK));
  });

  it('groups only boards a clean run plays: none under 6.Nc3, played 7% of the time', () => {
    const nc3 = GUIDE.replies.find(({ move }) => move.san === 'Nc3')!;
    const ends = new Set(walkTraps(WALK).flatMap((trap) => trap.flatMap((board) => [...board])));
    expect(cleanLineEnds(WALK, nc3.after).some((end) => ends.has(end))).toBe(false);
  });
});

describe('steering in a guide', () => {
  const run = { mode: 'practice', clean: true, line: [] } as const;
  const choose = (passed: string[], sans: string[], byTraps = false) =>
    steering(WALK.side, { seen: [], passed }, run, byTraps ? WALK : undefined)!(
      candidates([WALK], keyAfter(...sans), BAND_1400),
      lineKeys(uciLine(...sans)),
      [WALK],
    )?.san;

  it('plays the move before the entering move, the only one the walk has there', () => {
    expect(choose([], BC5.slice(0, -2))).toBe(BC5.at(-2));
  });

  it("takes a trap's other boards next: after 10.Qxg4? Bxg4 under 6.Be2, 6.Be3 for 14.Qxg4? Bxg4", () => {
    const passed = endsAfter(BE2_TO_QXG4).map(positionHash);
    expect(choose(passed, BC5)).toBe('Be2');
    expect(choose(passed, BC5, true)).toBe('Be3');
    // Down 6.Be3's lines too, at each of White's turns on the way to 14.Qxg4.
    const line = [...BC5, ...BE3_TO_QXG4];
    for (let n = BC5.length + 2; n < line.length; n += 2)
      expect(choose(passed, line.slice(0, n), true)).toBe(line[n]);
  });

  it("takes a trap's board not yet met before another line of a board met", () => {
    // Black's h-pawn takes on h3: after 8.c3 Qh4 9.Bxg4 hxg4 10.h3?, or 8.h3 Qd6 9.Bxg4 hxg4 10.e5 Qg6 11.d4?.
    const castled = [...BC5, 'Be2', 'Ng4', 'O-O', 'h5'];
    const passed = [positionHash(endsAfter(BE2_TO_D4)[0])];
    expect(choose(passed, castled)).toBe('h3');
    expect(choose(passed, castled, true)).toBe('c3');
  });

  it('takes the trap met last first', () => {
    // 11.d4? (the h-pawn trap's board under 8.h3), and 10.Qxg4? under 6.Be2.
    const [d4, d4Again] = endsAfter(BE2_TO_D4).map(positionHash);
    const qxg4 = positionHash(endsAfter(BE2_TO_QXG4)[0]);
    // The queen trap last: its 6.Be3 board.
    expect(choose([d4, qxg4], BC5, true)).toBe('Be3');
    // Still, after another line through the h-pawn trap's board, met before.
    expect(choose([d4, qxg4, d4Again], BC5, true)).toBe('Be3');
    // The h-pawn trap last: its 8.c3 board, under 6.Be2.
    expect(choose([qxg4, d4], BC5, true)).toBe('Be2');
  });

  it('steers as before once each board of a trap is met', () => {
    const passed = [endsAfter(BE2_TO_QXG4)[0], endsAfter(BE3_TO_QXG4)[0]].map(positionHash);
    expect(choose(passed, BC5, true)).toBe(choose(passed, BC5));
  });

  it('steers as before while no trap has a line passed', () => {
    expect(choose([], BC5, true)).toBe('Be2');
  });

  it('steers past a reply whose lines are all passed', () => {
    const be2 = GUIDE.replies.find(({ move }) => move.san === 'Be2')!;
    const ends: string[] = [];
    walkClean(WALK, be2.after, (key) => (ends.push(positionHash(key)), true));
    expect(choose([], BC5)).toBe('Be2');
    expect(choose(ends, BC5)).toBe('h3');
  });

  it('never steers back to a position the game has passed', async () => {
    const evans = readShippedLesson('evans-gambit');
    const band = evans.popularity!.ratingBands.indexOf(1400);
    const nb5 = [
      ...['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'b4', 'Bxb4', 'c3', 'Ba5', 'd4', 'exd4'],
      ...['Qb3', 'Qe7', 'O-O', 'Bb6', 'cxd4', 'Nxd4', 'Nxd4', 'Bxd4', 'Nc3', 'Nf6', 'Nb5'],
      ...['d5', 'exd5'],
    ];
    const walk = guideWalk(evans, opportunityGuide(evans, keyAfter(...nb5), band)!);
    // After 17.Ba3, 17...Qe5 would come back to the position after 15...Qe5.
    const line = [...nb5, 'Bxa1', 'Ba3', 'Qe4', 'Rxa1', 'Qe5', 'Bb2', 'Qe7', 'Ba3'];
    const keys = lineKeys(uciLine(...line));
    const key = keys.at(-1)!;
    const replies = candidates([walk], key, band);
    expect(replies[0].san).toBe('Qe5');
    expect(keys).toContain(replies[0].next);
    const steer = steering(walk.side, { seen: [], passed: [] }, run)!;
    expect(steer(replies, keys, [walk])?.san).toBe('Qd7');
    // A game that hadn't been there would take 17...Qe5's lines first.
    expect(steer(replies, [key], [walk])?.san).toBe('Qe5');
    // With every line passed, it still keeps out of a repetition.
    const done = cleanLineEnds(walk, keys[0]).map(positionHash);
    expect(steering(walk.side, { seen: [], passed: done }, run)!(replies, keys, [walk])?.san).toBe(
      'Qd7',
    );
    // Outside a clean run, the opponent keeps out of it too.
    const opponent = lessonOpponent(guideAlone(walk, uciLine(...line)), 1400, {
      id: 'engine',
      name: '',
      reply: async () => '',
    });
    expect(await opponent.reply(uciLine(...line))).toBe(
      replies.find(({ san }) => san === 'Qd7')!.move.uci,
    );
  });
});

describe('sourceWalk', () => {
  // A saved set-up at 5.d3 Bc5, measured by one source: its own shares, not the lesson's games.
  const saved = guideOf(INITIAL_FEN, uciLine(...BC5), [
    { uci: uci(...BC5, 'Be2'), share: 0.5, answer: uci(...BC5, 'Be2', 'Ng4') },
    { uci: uci(...BC5, 'h3'), share: 0.3, answer: uci(...BC5, 'h3', 'Bxf2+') },
    { uci: uci(...BC5, 'a3'), share: 0.15 },
    { uci: uci(...BC5, 'Bg5'), share: 0.05, cost: 0.6, answer: uci(...BC5, 'Bg5', 'Nxe4') },
  ]);
  const walk = sourceWalk(STAFFORD, saved, STAFFORD);

  it("counts each reply by its source's share alone: 10% or more, not the lesson's games", () => {
    const moves = walk.positions[keyAfter(...BC5)].moves;
    expect(moves.every(({ games }) => games === undefined)).toBe(true);
    expect(moves.map(({ share }) => share)).toEqual([0.5, 0.3, 0.15, 0.05]);
    // The lesson's own walk counts 6.Bg5 by its games; this source plays it 5% of the time.
    expect(countedBranches(walk, saved, new Map()).map(({ move }) => move.san)).toEqual([
      'Be2',
      'h3',
      'a3',
    ]);
  });

  it("drops the lesson's Maia estimates with its games, so sources never mix", () => {
    const at = keyAfter(...BC5);
    const estimated = withMoves(STAFFORD, at, (moves) =>
      moves.map((move) => ({ ...move, estimate: [500] })),
    );
    const moves = sourceWalk(estimated, saved).positions[at].moves;
    expect(moves.every(({ estimate }) => estimate === undefined)).toBe(true);
  });

  it("keeps the route's own counts, its answers guide moves beside the book's and its mistakes' costs", () => {
    const route = keyAfter(...BC5.slice(0, -1));
    expect(walk.positions[route].moves).toEqual([
      expect.objectContaining({ uci: uci(...BC5), games: expect.any(Array) }),
    ]);
    expect(walk.positions[keyAfter(...BC5, 'Be2')].moves).toEqual([
      expect.objectContaining({ uci: uci(...BC5, 'Be2', 'Ng4'), guided: true }),
      expect.objectContaining({ uci: uci(...BC5, 'Be2', 'h5'), book: true }),
    ]);
    expect(linePlace(walk, keyAfter(...BC5, 'Be2', 'h5'))).toBe('end');
    const bg5 = walk.positions[keyAfter(...BC5)].moves.find(({ share }) => share === 0.05);
    // The lesson marks 6.Bg5 itself: its own mistake stays.
    const { mistake } = guideMoveAt(...BC5, 'Bg5');
    expect(mistake).toBeDefined();
    expect(bg5?.mistake).toBe(mistake);
  });

  it('ends each line where the guide stops, and is the same walk asked again', () => {
    expect(linePlace(walk, keyAfter(...BC5, 'a3'))).toBe('end');
    expect(linePlace(walk, keyAfter(...BC5, 'Be2', 'Ng4'))).toBe('end');
    // A save read again from the device is a new object with the same tree: the run goes on.
    expect(sourceWalk(STAFFORD, { ...saved, replies: [...saved.replies] }, STAFFORD)).toBe(walk);
    // Nor does a field the walk doesn't read.
    const named = saved.replies.map((reply) => ({ ...reply, best: !reply.best }));
    expect(sourceWalk(STAFFORD, { ...saved, replies: named }, STAFFORD)).toBe(walk);
    // A measure that changed the tree is walked again.
    const remeasured = { ...saved, replies: saved.replies.slice(0, 1) };
    const rewalked = sourceWalk(STAFFORD, remeasured, STAFFORD);
    expect(rewalked.positions[keyAfter(...BC5)].moves).toHaveLength(1);
  });

  it('ends at the same lines in every lesson: its answers, with the book moves of its own', () => {
    // 1.e4 e5 2.Nf3 is answered 2...Nc6 in one lesson, 2...Nf6 in the other.
    const e5 = ['e4', 'e5', 'Nf3'];
    const petrov = guideLesson('petrov', 'black', [...e5, 'Nf6', 'Nxe5']);
    const spanish = guideLesson('spanish', 'black', [...e5, 'Nc6', 'Bb5']);
    const openings = openingsLesson(lessonIndex([petrov, spanish]), 'black');
    const found = guideOf(INITIAL_FEN, uciLine('e4', 'e5'), [
      { uci: uci(...e5), share: 1, answer: uci(...e5, 'd6') },
    ]);
    const ends = (lesson: Lesson, home?: Lesson) =>
      cleanLineEnds(sourceWalk(lesson, found, home), keyAfter(...e5));
    for (const lesson of [petrov, spanish, openings]) {
      expect(ends(lesson, petrov)).toEqual([keyAfter(...e5, 'Nf6'), keyAfter(...e5, 'd6')]);
      // Before a lesson is picked, the book moves are choices of an opening, not answers.
      expect(ends(lesson, openings)).toEqual([keyAfter(...e5, 'd6')]);
    }
  });

  it("puts a set-up past the lesson's lines in the variation where they stop", () => {
    const past = [...BC5, 'a3', 'h5'];
    const found = guideOf(INITIAL_FEN, uciLine(...past), [
      { uci: uci(...past, 'Nc3'), share: 0.6, cost: 0.1 },
    ]);
    const { positions } = sourceWalk(STAFFORD, found);
    const { variation } = STAFFORD.positions[keyAfter(...BC5)];
    expect(positions[keyAfter(...BC5, 'a3')]).toEqual(expect.objectContaining({ variation }));
    expect(positions[keyAfter(...past)].moves).toEqual([
      expect.objectContaining({ share: 0.6, mistake: { cost: 0.1 } }),
    ]);
  });

  it('puts a gap in the lesson on the route in the variation before it, not after', () => {
    // Without its entry after 5.d3, the Stafford goes from its own variation to 5.d3's after 5...Bc5.
    const gap = keyAfter(...BC5.slice(0, -1));
    const { [gap]: _, ...positions } = STAFFORD.positions;
    const lesson: Lesson = { ...STAFFORD, positions };
    const found = guideOf(INITIAL_FEN, uciLine(...BC5, 'a3'), []);
    const walk = sourceWalk(lesson, found);
    expect(walk.positions[gap].variation).toBe(STAFFORD.positions[keyAfter(...START)].variation);
    expect(walk.positions[keyAfter(...BC5, 'a3')].variation).toBe(
      STAFFORD.positions[keyAfter(...BC5)].variation,
    );
  });
});

const guideMoveAt = (...sans: string[]) =>
  STAFFORD.positions[keyAfter(...sans.slice(0, -1))].moves.find(
    (move) => move.uci === uci(...sans),
  )!;
