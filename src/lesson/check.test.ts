import { describe, expect, it } from '@jest/globals';
import { Chess } from 'chessops/chess';
import { parseFen } from 'chessops/fen';
import { parseSan } from 'chessops/san';

import { checkIdea, checkLesson, generatedIdeaProblem, trapProblem } from './check';
import { parsePositionKey, positionKey } from '@/game/replay';

import {
  type AiWriter,
  type Idea,
  type Lesson,
  LESSON_FORMAT,
  type Mistake,
  type SetupNode,
  type Note,
  type Popularity,
  type Purpose,
} from './lesson';
import { keyAfter, SAMPLE, uci } from './lesson.fixture';

/** The position after `sans`, played from the start. */
const after = (sans: string[]) => parsePositionKey(keyAfter(...sans))!;

function fen(text: string): Chess {
  return Chess.fromSetup(parseFen(text).unwrap()).unwrap();
}

const ADVANCE = ['e4', 'c6', 'd4', 'd5', 'e5', 'c5'];
/** Popularity in two bands, as an import dates and sources it. */
const POPULARITY = {
  ratingBands: [1000, 1200],
  speeds: ['blitz'],
  answered: { from: '2026-12-01', to: '2026-12-01' },
  unanswered: 0,
  maia: [1100, 1300],
};
const AT = {
  e5: after(ADVANCE.slice(0, 5)),
  dxc5: after([...ADVANCE, 'dxc5']),
  Bg4: after([...ADVANCE, 'dxc5', 'Nc6', 'Nf3', 'Bg4']),
  Bb5: after([...ADVANCE, 'dxc5', 'Nc6', 'Nf3', 'Bg4', 'Bb5']),
  Qa5: after([...ADVANCE, 'dxc5', 'Nc6', 'Nf3', 'Bg4', 'Bb5', 'Qa5+']),
  c3: after([...ADVANCE, 'dxc5', 'Nc6', 'Nf3', 'Bg4', 'c3']),
  Qa4: after([
    ...ADVANCE,
    'dxc5',
    'Nc6',
    'Nf3',
    'Bg4',
    'c3',
    'a6',
    'Qb3',
    'Qd7',
    'Nd4',
    'e6',
    'Qa4',
  ]),
  isolated: fen('4k3/pp3ppp/8/3p4/8/8/PP3PPP/4K3 w - - 0 1'),
  doubled: fen('4k3/pp3p1p/5p2/8/8/8/PP3PPP/4K3 w - - 0 1'),
  battery: fen('3rk3/3r4/8/3p4/4P3/2N5/8/3QK3 w - - 0 1'),
  bishops: fen('2b1k3/8/8/8/8/8/8/2B1KB2 w - - 0 1'),
  rookTrade: fen('r5k1/8/8/8/8/8/8/R3K3 b - - 0 1'),
  behindPawn: fen('4k3/8/8/8/8/3p4/4P3/4K3 w - - 0 1'),
  enPassant: fen('4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1'),
  backward: fen('4k3/8/3p4/2p1p3/2P1P3/8/8/4K3 w - - 0 1'),
  majority: fen('4k3/pp6/8/8/8/8/PPP5/4K3 w - - 0 1'),
  nothingBehind: fen('4k3/8/8/8/n6q/8/8/R3K3 w - - 0 1'),
  breakInCheck: fen('4k3/8/8/3p4/2P1K3/8/8/8 w - - 0 1'),
};

const purpose = (
  from: Purpose['from'],
  relation: Purpose['relation'],
  ...targets: Purpose['targets']
): Idea => ({
  type: 'purpose',
  from,
  relation,
  targets,
});

// One case per idea type and relation: whether it holds on its board.
const CASES: [name: string, at: Chess, idea: Idea, holds: boolean][] = [
  ['queen attacks bishop', AT.Qa5, purpose('a5', 'attacks', 'b5'), true],
  ['queen gives check', AT.Qa5, purpose('a5', 'checks', 'e1'), true],
  ['queen x-ray through b5 is not an attack', AT.Qa5, purpose('a5', 'attacks', 'c5'), false],
  ['queen aims at c5 through the bishop on b5', AT.Qa5, purpose('a5', 'aims', 'c5'), true],
  [
    'queen attacks e1 directly, so it does not aim at it',
    AT.Qa5,
    purpose('a5', 'aims', 'e1'),
    false,
  ],
  ['empty from square', AT.Qa5, purpose('a4', 'attacks', 'b5'), false],
  ['absolute pin Bb5-c6-e8', AT.Bb5, purpose('b5', 'pins', 'c6'), true],
  ['relative pin Qa4-c6-d7', AT.Qa4, purpose('a4', 'pins', 'c6'), true],
  ['no pin on b7', AT.Qa4, purpose('a4', 'pins', 'b7'), false],
  ['no pin with nothing behind the target', AT.nothingBehind, purpose('a1', 'pins', 'a4'), false],
  ['knight on c6 defends the queen on d8', AT.Bg4, purpose('c6', 'defends', 'd8'), true],
  ['bishop aims at d1 through the f3 knight', AT.Bg4, purpose('g4', 'aims', 'd1'), true],
  ['bishop attacks f3, so it does not aim at it', AT.Bg4, purpose('g4', 'aims', 'f3'), false],
  ['the f3 knight blocks the bishop from d1', AT.Bg4, purpose('f3', 'blocks', 'd1'), true],
  ['e5 pawn controls d6', AT.e5, purpose('e5', 'controls', 'd6', 'f6'), true],
  [
    'plan Nc6 Bg4 Qa5',
    AT.dxc5,
    {
      type: 'plan',
      side: 'black',
      routes: [
        { from: 'b8', to: 'c6' },
        { from: 'c8', to: 'g4' },
        { from: 'd8', to: 'a5' },
      ],
    },
    true,
  ],
  [
    'plan Bxc5 blocked by own e7 pawn',
    AT.dxc5,
    { type: 'plan', side: 'black', routes: [{ from: 'f8', to: 'c5' }] },
    false,
  ],
  [
    'plan e6 then Bxc5 (the blocker moved earlier)',
    AT.dxc5,
    {
      type: 'plan',
      side: 'black',
      routes: [
        { from: 'e7', to: 'e6' },
        { from: 'f8', to: 'c5' },
      ],
    },
    true,
  ],
  [
    'plan Ng8-f5 in 2 moves',
    AT.dxc5,
    { type: 'plan', side: 'black', routes: [{ from: 'g8', to: 'f5', moves: 2 }] },
    true,
  ],
  [
    'plan Ng8-f5 in 1 move',
    AT.dxc5,
    { type: 'plan', side: 'black', routes: [{ from: 'g8', to: 'f5' }] },
    false,
  ],
  [
    'plan castles after e6 Be7 Nh6',
    AT.Bg4,
    {
      type: 'plan',
      side: 'black',
      routes: [
        { from: 'e7', to: 'e6' },
        { from: 'f8', to: 'e7' },
        { from: 'g8', to: 'h6' },
        { from: 'e8', to: 'g8' },
      ],
    },
    true,
  ],
  [
    'plan with a two-square pawn step',
    AT.dxc5,
    { type: 'plan', side: 'black', routes: [{ from: 'g7', to: 'g5' }] },
    true,
  ],
  [
    'plan with a two-square step through a piece',
    fen('4k3/4p3/4N3/8/8/8/8/4K3 b - - 0 1'),
    { type: 'plan', side: 'black', routes: [{ from: 'e7', to: 'e5' }] },
    false,
  ],
  [
    'plan with a white piece',
    AT.dxc5,
    { type: 'plan', side: 'black', routes: [{ from: 'e5', to: 'e6' }] },
    false,
  ],
  [
    'plan goal attacked from a route end',
    AT.dxc5,
    { type: 'plan', side: 'black', routes: [{ from: 'b8', to: 'c6' }], goals: ['e5'] },
    true,
  ],
  [
    'plan goal out of reach',
    AT.dxc5,
    { type: 'plan', side: 'black', routes: [{ from: 'b8', to: 'c6' }], goals: ['h5'] },
    false,
  ],
  [
    'plan goal attacked where a piece ends after two routes',
    AT.dxc5,
    {
      type: 'plan',
      side: 'black',
      routes: [
        { from: 'b8', to: 'c6' },
        { from: 'c6', to: 'e5' },
      ],
      goals: ['d3'],
    },
    true,
  ],
  [
    'plan goal attacked only from a square the piece left',
    AT.dxc5,
    {
      type: 'plan',
      side: 'black',
      routes: [
        { from: 'b8', to: 'c6' },
        { from: 'c6', to: 'e5' },
      ],
      goals: ['b4'],
    },
    false,
  ],
  [
    'threat Bxf3 by black, who is to move',
    AT.Bb5,
    { type: 'threat', side: 'black', move: 'g4f3' },
    true,
  ],
  [
    'threat Bxf3 by black after a pass',
    AT.Bg4,
    { type: 'threat', side: 'black', move: 'g4f3' },
    true,
  ],
  [
    'threat Qxd1 impossible (own d5 pawn blocks)',
    AT.Bg4,
    { type: 'threat', side: 'black', move: 'd8d1' },
    false,
  ],
  [
    'threat prevented by the side to move',
    AT.Bg4,
    { type: 'threat', side: 'black', move: 'g4f3', answer: 'b1d2' },
    true,
  ],
  [
    'threat answered after it is played',
    AT.rookTrade,
    { type: 'threat', side: 'black', move: 'a8a1', answer: 'e1d2' },
    true,
  ],
  [
    'answer by a piece the threat captures',
    AT.rookTrade,
    { type: 'threat', side: 'black', move: 'a8a1', answer: 'a1a2' },
    false,
  ],
  ['mistake a legal move', AT.c3, { type: 'mistake', move: 'c6e5' }, true],
  ['mistake an illegal move', AT.c3, { type: 'mistake', move: 'c6e4' }, false],
  [
    'line with both sides moves',
    AT.dxc5,
    { type: 'line', moves: ['e7e6', 'g1f3', 'f8c5'], verdict: 'equal' },
    true,
  ],
  [
    'line with an illegal move',
    AT.dxc5,
    { type: 'line', moves: ['e7e6', 'f8c5'], verdict: 'equal' },
    false,
  ],
  [
    'isolated d5',
    AT.isolated,
    { type: 'structure', side: 'black', features: [{ kind: 'isolatedPawn', squares: ['d5'] }] },
    true,
  ],
  [
    'a7 not isolated',
    AT.isolated,
    { type: 'structure', side: 'black', features: [{ kind: 'isolatedPawn', squares: ['a7'] }] },
    false,
  ],
  [
    'passed d5',
    AT.isolated,
    { type: 'structure', side: 'black', features: [{ kind: 'passedPawn', squares: ['d5'] }] },
    true,
  ],
  [
    'doubled f-pawns, open d-file',
    AT.doubled,
    {
      type: 'structure',
      side: 'black',
      features: [
        { kind: 'doubledPawns', files: ['f'] },
        { kind: 'openFile', files: ['d'] },
      ],
    },
    true,
  ],
  [
    'f-file not open',
    AT.doubled,
    { type: 'structure', side: 'black', features: [{ kind: 'openFile', files: ['f'] }] },
    false,
  ],
  [
    'chain d4-e5',
    AT.e5,
    { type: 'structure', side: 'white', features: [{ kind: 'pawnChain', squares: ['e5', 'd4'] }] },
    true,
  ],
  [
    'd4 and f2 are no chain',
    AT.e5,
    { type: 'structure', side: 'white', features: [{ kind: 'pawnChain', squares: ['d4', 'f2'] }] },
    false,
  ],
  [
    'f6 break hits e5',
    AT.e5,
    { type: 'structure', side: 'black', features: [{ kind: 'pawnBreak', move: 'f7f6' }] },
    true,
  ],
  [
    'h6 is no break',
    AT.e5,
    { type: 'structure', side: 'black', features: [{ kind: 'pawnBreak', move: 'h7h6' }] },
    false,
  ],
  [
    'a pawn diagonally behind is no contact',
    AT.behindPawn,
    { type: 'structure', side: 'white', features: [{ kind: 'pawnBreak', move: 'e2e4' }] },
    false,
  ],
  [
    'an en passant break',
    AT.enPassant,
    { type: 'structure', side: 'white', features: [{ kind: 'pawnBreak', move: 'e5d6' }] },
    true,
  ],
  [
    'a break that captures the checking pawn',
    AT.breakInCheck,
    { type: 'structure', side: 'white', features: [{ kind: 'pawnBreak', move: 'c4d5' }] },
    true,
  ],
  [
    'backward d6',
    AT.backward,
    { type: 'structure', side: 'black', features: [{ kind: 'backwardPawn', squares: ['d6'] }] },
    true,
  ],
  [
    'c5 is not backward',
    AT.backward,
    { type: 'structure', side: 'black', features: [{ kind: 'backwardPawn', squares: ['c5'] }] },
    false,
  ],
  [
    'outpost d5 for white',
    AT.backward,
    { type: 'structure', side: 'white', features: [{ kind: 'outpost', squares: ['d5'] }] },
    true,
  ],
  [
    'd5 is no outpost for black',
    AT.backward,
    { type: 'structure', side: 'black', features: [{ kind: 'outpost', squares: ['d5'] }] },
    false,
  ],
  [
    'queenside majority',
    AT.majority,
    {
      type: 'structure',
      side: 'white',
      features: [{ kind: 'pawnMajority', files: ['a', 'b', 'c'] }],
    },
    true,
  ],
  [
    'no black majority',
    AT.majority,
    {
      type: 'structure',
      side: 'black',
      features: [{ kind: 'pawnMajority', files: ['a', 'b', 'c'] }],
    },
    false,
  ],
  [
    'd6 is no hole for black yet',
    AT.e5,
    { type: 'structure', side: 'black', features: [{ kind: 'weakSquare', squares: ['d6'] }] },
    false,
  ],
  [
    'half-open d-file for white after dxc5',
    AT.dxc5,
    { type: 'structure', side: 'white', features: [{ kind: 'halfOpenFile', files: ['d'] }] },
    true,
  ],
  [
    'pressure needs every listed piece to bear on the target',
    AT.battery,
    { type: 'pressure', side: 'black', target: 'e4', attackers: ['d5', 'd7'], defenders: [] },
    false,
  ],
  [
    'pressure on d5, defended by a rook battery',
    AT.battery,
    {
      type: 'pressure',
      side: 'white',
      target: 'd5',
      attackers: ['e4', 'c3', 'd1'],
      defenders: ['d7', 'd8'],
    },
    true,
  ],
  [
    'pressure that misses a defender',
    AT.battery,
    {
      type: 'pressure',
      side: 'white',
      target: 'd5',
      attackers: ['e4', 'c3', 'd1'],
      defenders: ['d7'],
    },
    false,
  ],
  ['bishop pair', AT.bishops, { type: 'imbalance', side: 'white', kind: 'bishopPair' }, true],
  ['material', AT.bishops, { type: 'imbalance', side: 'white', kind: 'material' }, true],
  [
    'no bishop pair for black',
    AT.bishops,
    { type: 'imbalance', side: 'black', kind: 'bishopPair' },
    false,
  ],
  [
    'white has more space after e5',
    AT.e5,
    { type: 'imbalance', side: 'white', kind: 'space' },
    true,
  ],
  [
    'black has less space after e5',
    AT.e5,
    { type: 'imbalance', side: 'black', kind: 'space' },
    false,
  ],
  ['evaluation', AT.dxc5, { type: 'evaluation', value: 'whiteSlightly' }, true],
  [
    'evaluation outside the scale',
    AT.dxc5,
    { type: 'evaluation', value: 'unclear' } as unknown as Idea,
    false,
  ],
  [
    'unknown relation',
    AT.Qa5,
    { ...purpose('a5', 'attacks', 'b5'), relation: 'hits' } as unknown as Idea,
    false,
  ],
];

describe('checkIdea', () => {
  it.each(CASES)('%s', (_name, at, idea, holds) => {
    const problem = checkIdea(idea, at);
    if (holds) expect(problem).toBeUndefined();
    else expect(problem).toEqual(expect.any(String));
  });

  it("checks a move's idea in the position after the move", () => {
    // After 7.dxc5 the d4 pawn is gone.
    expect(checkIdea(purpose('d4', 'attacks', 'c5'), AT.dxc5)).toMatch('d4 is empty');
  });
});

describe('trapProblem', () => {
  const NXE5 = ['c6e5', 'f3e5', 'g4d1', 'f1b5', 'd8d7', 'b5d7', 'e8d8', 'e1d1'];

  it.each<[string, Chess, string[], Parameters<typeof trapProblem>[2], boolean]>([
    ['a trap that loses material', AT.c3, NXE5, 'losesMaterial', true],
    ['a one-move trap that shows no loss', AT.c3, NXE5.slice(0, 1), 'losesMaterial', false],
    ['a trap with an illegal move', AT.c3, ['c6e4'], 'whiteWinning', false],
    ['a trap a move earlier', AT.Bg4, ['d1d5'], 'blackWinning', true],
  ])('%s', (_name, at, moves, verdict, holds) => {
    const problem = trapProblem(at, moves, verdict);
    if (holds) expect(problem).toBeUndefined();
    else expect(problem).toEqual(expect.any(String));
  });
});

describe('checkLesson', () => {
  const start = Chess.default();
  const afterE4 = start.clone();
  afterE4.play(parseSan(afterE4, 'e4')!);
  const afterC6 = afterE4.clone();
  afterC6.play(parseSan(afterC6, 'c6')!);

  const lesson: Lesson = {
    format: LESSON_FORMAT,
    id: 'test',
    title: 'Test',
    side: 'black',
    start: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
    sources: [{ title: 'Test study', author: 'Someone', url: 'https://lichess.org/study/test' }],
    popularity: POPULARITY,
    variations: { caro: { name: 'Caro-Kann' } },
    positions: {
      [positionKey(start)]: { variation: 'caro', moves: [{ uci: 'e2e4', games: [10, 20] }] },
      [positionKey(afterE4)]: {
        variation: 'caro',
        moves: [
          {
            uci: 'c7c6',
            book: true,
            risk: 'safe',
            notes: [{ text: 'You prepare d5.', ideas: [purpose('c6', 'controls', 'd5')] }],
          },
        ],
      },
      [positionKey(afterC6)]: {
        variation: 'caro',
        moves: [],
        notes: [{ text: 'White chooses a system.' }],
      },
    },
  };

  const withPosition = (key: string, entry: Lesson['positions'][string]): Lesson => ({
    ...lesson,
    positions: { ...lesson.positions, [key]: entry },
  });

  it('accepts a sound lesson', () => {
    expect(checkLesson(lesson)).toEqual([]);
  });

  it('reports illegal moves, wrong counts and false ideas with their path', () => {
    const key = positionKey(afterE4);
    const problems = checkLesson(
      withPosition(key, {
        variation: 'caro',
        games: [500, 250.5],
        moves: [
          {
            uci: 'c7c6',
            book: true,
            games: [1],
            notes: [{ text: 'Hits.', ideas: [purpose('c6', 'attacks', 'd5')] }],
          },
          { uci: 'c7c4' },
        ],
      }),
    );
    expect(problems.map((p) => p.path)).toEqual([
      `positions["${key}"].games`,
      `positions["${key}"].moves[0].games`,
      `positions["${key}"].moves[0].notes[0].ideas[0]`,
      `positions["${key}"].moves[1].uci`,
    ]);
  });

  it("takes Maia's estimate of a move only where too few of some band's games reach it", () => {
    const key = positionKey(start);
    const at = (games: number[], estimate?: number[]) =>
      checkLesson(
        withPosition(key, {
          variation: 'caro',
          games,
          moves: [{ uci: 'e2e4', games: [10, 20], ...(estimate && { estimate }) }],
        }),
      ).map((p) => [p.path, p.message]);
    const path = `positions["${key}"].moves[0].estimate`;

    expect(at([500, 50], [0.4, 0.5])).toEqual([]);
    expect(at([500, 50])).toEqual([[path, 'needs one share from 0 to 1 per rating band']]);
    expect(at([500, 50], [0.4])).toEqual([[path, 'needs one share from 0 to 1 per rating band']]);
    expect(at([500, 500], [0.4, 0.5])).toEqual([
      [path, "is only where too few of some band's games reach the position"],
    ]);
    // The learner's own book move needs it too.
    const e4 = positionKey(afterE4);
    expect(
      checkLesson(withPosition(e4, { ...lesson.positions[e4], games: [500, 50] })).map((p) => [
        p.path,
        p.message,
      ]),
    ).toEqual([
      [`positions["${e4}"].moves[0].estimate`, 'needs one share from 0 to 1 per rating band'],
    ]);
  });

  it("refuses a learner's position inside the book without a book move", () => {
    const key = positionKey(afterE4);
    const entry = lesson.positions[key];
    const unbooked = entry.moves.map(({ book: _book, ...move }) => move);
    expect(checkLesson(withPosition(key, { ...entry, moves: unbooked }))).toEqual([
      { path: `positions["${key}"]`, message: 'is inside the book but has no book move' },
    ]);
  });

  describe('marked mistakes', () => {
    /** 2...g5? 3.Bxg5 wins; 2...d5, the best defence, holds White's best-play score after it. */
    const GOOD_LINES: SetupNode = {
      games: [100, 100],
      moves: [
        { uci: 'g7g5', games: [10, 20], cost: 0.3, then: { end: 'won', moves: [{ uci: 'c1g5' }] } },
        { uci: 'd7d5', games: [90, 80], then: { moves: [], bestPlay: 0.45 } },
      ],
    };

    const afterD4 = afterC6.clone();
    afterD4.play(parseSan(afterD4, 'd4')!);
    type Move = Lesson['positions'][string]['moves'][number];
    /** The lesson going on 2.d4, where Black has `move` and then `others`, a book move by default. */
    const marking = (move: Move, more = {}, others: Move[] = [{ uci: 'e7e6', book: true }]) => ({
      ...withPosition(positionKey(afterC6), {
        ...lesson.positions[positionKey(afterC6)],
        moves: [{ uci: 'd2d4' }],
      }),
      ...more,
      positions: {
        ...withPosition(positionKey(afterC6), {
          ...lesson.positions[positionKey(afterC6)],
          moves: [{ uci: 'd2d4' }],
        }).positions,
        [positionKey(afterD4)]: { variation: 'caro', moves: [move, ...others] },
      },
    });
    /** White's best-play scores on the 2.d4 lesson's positions up to the set-up after 2.d4. */
    const SCORED: Record<string, number | undefined> = {
      [positionKey(start)]: 0.5,
      [positionKey(afterE4)]: 0.5,
      [positionKey(afterC6)]: 0.5,
      [positionKey(afterD4)]: 0.45,
    };
    /** `lesson` with `setup` after 2.d4, and `scores` by position (unscored where undefined). */
    const withSetup = (
      lesson: Lesson,
      setup: Lesson['positions'][string]['setup'],
      scores = SCORED,
    ): Lesson => {
      const positions = { ...lesson.positions };
      for (const [key, bestPlay] of Object.entries(scores))
        positions[key] = { ...positions[key], bestPlay };
      const d4 = positionKey(afterD4);
      positions[d4] = { ...positions[d4], setup };
      return { ...lesson, positions };
    };
    const at = `positions["${positionKey(afterD4)}"].moves[0].mistake`;

    it("still needs a book move where the learner's only moves are marked mistakes", () => {
      const mark = { uci: 'g7g5', mistake: { verdict: 'whiteWinning' as const } };
      expect(checkLesson(marking(mark))).toEqual([]);
      expect(checkLesson(marking(mark, {}, []))).toEqual([
        {
          path: `positions["${positionKey(afterD4)}"]`,
          message: 'is inside the book but has no book move',
        },
      ]);
    });

    it("holds the reply of the opponent's mark to be a book move where a clean run reaches its cue", () => {
      const lesson = marking({ uci: 'd7d5', book: true }, {}, [{ uci: 'h7h6' }]);
      /** The lesson with the last of `sans` marked `mistake` after `others`, its cue offering `replies`. */
      const withMark = (
        sans: string[],
        replies: Move[],
        others: Move[] = [],
        mistake: Mistake = {},
      ) => ({
        ...lesson,
        positions: {
          ...lesson.positions,
          [keyAfter(...sans.slice(0, -1))]: {
            variation: 'caro',
            moves: [...others, { uci: uci(...sans), mistake }],
          },
          [keyAfter(...sans)]: { variation: 'caro', moves: replies },
        },
      });
      // White's 2.g4?, where Black books 2...d5 and the mark's line may store 2...e5.
      const withG4 = (line?: string[]) =>
        withMark(
          ['e4', 'c6', 'g4'],
          [{ uci: 'd7d5', book: true }, { uci: 'e7e5' }],
          [{ uci: 'd2d4' }],
          line && { line },
        );
      expect(checkLesson(withG4())).toEqual([]);
      expect(checkLesson(withG4(['e7e5']))).toEqual([
        {
          path: `positions["${keyAfter('e4', 'c6')}"].moves[1].mistake`,
          message: 'a clean run reaches its cue, so its reply e7e5 must be a book move',
        },
      ]);
      // A reply the guide lacks is reported once, on the mark's line.
      expect(checkLesson(withG4(['e7e6'])).map(({ path }) => path)).toEqual([
        `positions["${keyAfter('e4', 'c6')}"].moves[1].mistake.line[0]`,
      ]);
      // An illegal book move at the cue is reported, not thrown, whatever the mark holds.
      const replies = [{ uci: 'e7e8', book: true }, { uci: 'e7e5' }];
      const illegal = (mistake: Mistake) =>
        checkLesson(withMark(['e4', 'c6', 'g4'], replies, [{ uci: 'd2d4' }], mistake)).map(
          ({ path }) => path,
        );
      const atCue = `positions["${keyAfter('e4', 'c6', 'g4')}"].moves[0].uci`;
      const mark = `positions["${keyAfter('e4', 'c6')}"].moves[1].mistake`;
      expect(illegal({})).toEqual([atCue]);
      // The guide's line ends before the illegal e7e8, so 2.g4 alone loses no material.
      expect(illegal({ verdict: 'losesMaterial' })).toEqual([`${mark}.verdict`, atCue]);
      expect(illegal({ line: ['e7e5'] })).toEqual([atCue, mark]);
      // Past Black's non-book 2...h6, no clean run reaches 3.g4?'s cue, so 3...h5 needn't be booked.
      expect(checkLesson(withMark(['e4', 'c6', 'd4', 'h6', 'g4'], [{ uci: 'h6h5' }]))).toEqual([]);
    });

    it('refuses a mark on a book move, and numbers out of range', () => {
      const problems = checkLesson(
        marking({ uci: 'g7g5', book: true, mistake: { cost: 0.05, gain: [0.1], name: ' ' } }),
      );
      expect(problems.map(({ path }) => path)).toEqual([
        at,
        `${at}.cost`,
        `${at}.gain`,
        `${at}.name`,
      ]);
    });

    it('holds a set-up to its scores per band, best play on every position it lies ahead of, and a marked reply', () => {
      const mark = { uci: 'g7g5', mistake: { verdict: 'whiteWinning' as const } };
      const [first, c6, d4] = [start, afterC6, afterD4].map(positionKey);
      /** The 2.d4 lesson with `setup` on the position after 2.d4, and best-play scores where given. */
      const setUp = (
        setup: Lesson['positions'][string]['setup'],
        scores = SCORED,
        move: Move = mark,
      ) => checkLesson(withSetup(marking(move, { popularity: POPULARITY }), setup, scores));
      const good = { won: [0.3, 0.25], score: [0.9, 0.9], cost: [0.02, 0] };
      expect(setUp(good)).toEqual([]);
      const setupAt = `positions["${d4}"].setup`;
      expect(setUp({ ...good, won: [0.3], score: [0.9, 0], cost: [0.02, 1.2] })).toEqual([
        { path: `${setupAt}.won`, message: 'needs one expected score from 0 to 1 per rating band' },
        {
          path: `${setupAt}.cost`,
          message: 'needs one expected score from 0 to 1 per rating band',
        },
      ]);
      expect(setUp({ ...good, won: [0, 0.25] }).map(({ path }) => path)).toEqual([
        `${setupAt}.score[0]`,
      ]);
      // A malformed measure is reported, not thrown on.
      expect(setUp({} as typeof good).map(({ path }) => path)).toEqual(
        ['won', 'score', 'cost'].map((field) => `${setupAt}.${field}`),
      );
      expect(setUp(good, { ...SCORED, [d4]: 1.5 }).map(({ path }) => path)).toEqual([
        `positions["${d4}"].bestPlay`,
      ]);
      // A stored null is no score.
      expect(
        setUp(good, { ...SCORED, [c6]: null as unknown as number }).map(({ path }) => path),
      ).toEqual([`positions["${c6}"].bestPlay`]);
      // The set-up, the position its move enters it from, and every board before.
      for (const key of [d4, c6, first])
        expect(setUp(good, { ...SCORED, [key]: undefined })).toEqual([
          {
            path: `positions["${key}"]`,
            message: 'needs the best-play score, as a set-up lies ahead',
          },
        ]);
      expect(setUp(good, undefined, { uci: 'g7g5' }).map(({ message }) => message)).toEqual([
        'needs a marked mistake among its moves',
      ]);
    });

    it("holds a set-up's name to a few words and its idea to a generated note's rules, on its board, with lines to show them", () => {
      const d4 = positionKey(afterD4);
      const fable: AiWriter = { model: 'claude-fable-5-2' };
      const named = (
        name?: string,
        idea?: Note,
        guide: SetupNode | null = GOOD_LINES,
        { namedBy }: { readonly namedBy?: AiWriter } = { ...(name && !idea && { namedBy: fable }) },
      ) => {
        const lesson: Lesson = marking(
          { uci: 'g7g5', mistake: { cost: 0.3 } },
          { popularity: POPULARITY },
        );
        const setup = {
          won: [0.3, 0.25],
          score: [0.9, 0.9],
          cost: [0.02, 0],
          lines: guide ?? undefined,
          name,
          namedBy,
          idea,
        };
        return checkLesson(withSetup(lesson, setup));
      };
      // After 2.d4, White's pawn on d4 controls c5 and e5.
      const idea: Note = {
        text: 'If Black pushes the g-pawn, your bishop takes it for nothing.',
        generated: true,
        model: 'claude-fable-5-2',
        ideas: [{ type: 'purpose', from: 'd4', relation: 'controls', targets: ['c5', 'e5'] }],
      };
      expect(named('Loose pawn on g5', idea)).toEqual([]);
      const at = `positions["${d4}"].setup`;
      // The name's writer, which only an idea by the same one says too.
      expect(named('Loose pawn on g5', undefined, GOOD_LINES, {})).toEqual([
        { path: `${at}.namedBy`, message: expect.stringContaining('is missing') },
      ]);
      expect(
        named('Loose pawn on g5', undefined, GOOD_LINES, {
          namedBy: { ...fable, effort: 'huge' as 'high' },
        }),
      ).toEqual([
        { path: `${at}.namedBy.effort`, message: expect.stringContaining('huge is not one of') },
      ]);
      expect(named(undefined, idea, GOOD_LINES, { namedBy: fable })).toEqual([
        { path: `${at}.namedBy`, message: 'is on a set-up without a name' },
      ]);
      // No guide to show them in.
      expect(named('Loose pawn on g5', idea, null)).toEqual([
        { path: at, message: 'has a name or idea but no lines, so no guide shows them' },
      ]);
      expect(named('After Bxg5 the pawn falls')).toEqual([
        { path: `${at}.name`, message: 'names a move in notation' },
      ]);
      expect(named('Slight edge for you')).toEqual([
        { path: `${at}.name`, message: 'says who is better' },
      ]);
      expect(named('An edge for you')).toHaveLength(1);
      expect(named('Winning endgame')).toHaveLength(1);
      expect(named('Knight trapped on an edge')).toEqual([]);
      expect(named('Clearly winning')).toHaveLength(1);
      expect(named('Winning the queen')).toEqual([]);
      // A generated idea is held to the same rule.
      for (const text of [
        'You are slightly better.',
        'You keep an edge.',
        "You're clearly winning.",
        'You are winning the game.',
        'Black equalizes.',
        'Black is winning comfortably.',
        "You're winning this game.",
        'This leads to a clear edge.',
        // A game named by a piece: only the clause's end or its next phrase may follow one.
        'You are losing the pawn ending.',
        'You are winning the rook endgames.',
        "You are winning the queen's endgame.",
        'You are winning the rook and pawn endgame.',
        'Black is winning your own game.',
        'You are winning for the bishop pair.',
        'You are winning the rook or pawn endgame.',
        'You are winning one.',
        'Your knight forks, winning the rook with check.',
        'This starts a game-winning attack.',
        'Your knight move leaves an edge for you.',
        'This leads to an edge for you.',
        'This is a rook-winning endgame.',
        'Black is queen-winning.',
        'Your knight leaves, and you keep the edge.',
        // Board talk outside the few wordings models use is refused too: a retry costs less.
        'Your rook keeps winning pawns.',
        'Your edge pawn pushes on.',
      ])
        expect(named(undefined, { ...idea, text })).toEqual([
          { path: `${at}.idea.text`, message: 'says who is better' },
        ]);
      for (const text of [
        'Your pawn drives the knight to the edge.',
        'Your knight leaves the edge for f5.',
        'Your fork ends up winning the exchange.',
        'Your knight takes, winning material.',
        'Your knight takes instead of losing time.',
        'A queen-winning check follows.',
        'Your knight is winning the queen.',
        'Your queen wins it back, winning the e5 pawn.',
        'Your knight forks, winning a rook for a bishop.',
        'You trade instead of losing time retreating.',
        'You make White spend a move winning one back.',
      ])
        expect(named(undefined, { ...idea, text })).toEqual([]);
      expect(named('One two three four five six')).toEqual([
        { path: `${at}.name`, message: 'has 6 words (most 5)' },
      ]);
      const { generated: _, ...guides } = idea;
      expect(named(undefined, guides)).toEqual([
        { path: `${at}.idea`, message: 'must be generated: no guide wrote it' },
      ]);
      // Checked on the set-up's board, where e5 is empty.
      const wrong: Note = {
        ...idea,
        model: undefined,
        ideas: [{ type: 'purpose', from: 'e5', relation: 'controls', targets: ['d4'] }],
      };
      expect(named(undefined, wrong).map(({ path }) => path)).toEqual([
        `${at}.idea.model`,
        `${at}.idea.ideas[0]`,
      ]);
    });

    it("holds a set-up's lines to counts on the erring side, one punishing move, and its marks' costs", () => {
      const d4 = positionKey(afterD4);
      /** The 2.d4 lesson whose 2...g5 is marked at 0.3, a set-up holding `lines`. */
      const withLines = (lines: SetupNode) => {
        const lesson: Lesson = marking(
          { uci: 'g7g5', mistake: { cost: 0.3 } },
          { popularity: POPULARITY },
        );
        const setup = { won: [0.3, 0.25], score: [0.9, 0.9], cost: [0.02, 0], lines };
        return checkLesson(withSetup(lesson, setup));
      };
      expect(withLines(GOOD_LINES)).toEqual([]);
      // Games counted only in a set-up's lines still need the dates of the answers that gave them.
      const undated = (lines: SetupNode) => {
        const lesson = marking(
          { uci: 'g7g5', mistake: { cost: 0.3 } },
          { popularity: { ...POPULARITY, answered: undefined } },
        );
        const positions = Object.fromEntries(
          Object.entries(lesson.positions).map(([key, position]) => [
            key,
            {
              ...position,
              games: undefined,
              moves: position.moves.map((m) => ({ ...m, games: undefined })),
            },
          ]),
        );
        const setup = { won: [0.3, 0.25], score: [0.9, 0.9], cost: [0.02, 0], lines };
        return checkLesson(withSetup({ ...lesson, positions }, setup)).some(
          ({ path }) => path === 'popularity.answered',
        );
      };
      expect(undated({ moves: [] })).toBe(false);
      expect(undated(GOOD_LINES)).toBe(true);
      const at = `positions["${d4}"].setup.lines`;
      const [g5, d5] = GOOD_LINES.moves;
      const bad: SetupNode = {
        games: [100, 50],
        end: 'mate',
        moves: [
          {
            ...g5,
            cost: 0.31,
            then: { moves: [{ uci: 'c1g5', games: [1, 1] }, { uci: 'e1e2' }], games: [1, 1] },
          },
          {
            ...d5,
            cost: 0.05,
            then: { moves: [{ uci: 'e4e5', then: { bestPlay: 0.5, games: [5, 5], moves: [] } }] },
          },
          // Illegal, and played by no game.
          { uci: 'a1a8', games: [0, 0] },
        ],
      };
      expect(withLines(bad).map(({ path }) => path)).toEqual([
        `${at}.end`,
        `${at}.games[1]`,
        // Fewer than 100 of the second band's games: every reply needs Maia's estimate.
        `${at}.moves[0].estimate`,
        `${at}.moves[0].cost`,
        `${at}.moves[0].then.games`,
        `${at}.moves[0].then.moves`,
        `${at}.moves[0].then.moves[0]`,
        `${at}.moves[1].estimate`,
        `${at}.moves[1].cost`,
        `${at}.moves[1].cost`,
        `${at}.moves[1].then.moves[0].then.bestPlay`,
        `${at}.moves[2].estimate`,
        `${at}.moves[2].games`,
        `${at}.moves[2].uci`,
      ]);
      // A mistake shows how to punish it.
      const unanswered = {
        ...GOOD_LINES,
        moves: [{ uci: g5.uci, games: g5.games, cost: g5.cost }, d5],
      };
      expect(withLines(unanswered)).toEqual([
        { path: `${at}.moves[0].then`, message: 'needs the move that punishes the mistake' },
      ]);
      // No game may play the best defence.
      expect(withLines({ ...GOOD_LINES, moves: [g5, { ...d5, games: [0, 0] }] })).toEqual([]);
      // Where 100 or more of a band's games reach a position, its share is by them; under
      // that, by Maia's estimate, which is stored exactly there.
      const thin: SetupNode = {
        ...GOOD_LINES,
        games: [100, 50],
        moves: [
          { ...g5, games: [10, 20], estimate: [0.1, 0.3] },
          { ...d5, games: [90, 30], estimate: [0.9, 0.7] },
        ],
      };
      expect(withLines(thin)).toEqual([]);
      const unestimated = { ...thin, moves: [{ ...g5, games: [10, 20] }, thin.moves[1]] };
      expect(withLines(unestimated)).toEqual([
        { path: `${at}.moves[0].estimate`, message: 'needs one share from 0 to 1 per rating band' },
      ]);
      expect(withLines({ ...GOOD_LINES, moves: [{ ...g5, estimate: [0.1, 0.3] }, d5] })).toEqual([
        {
          path: `${at}.moves[0].estimate`,
          message: "is only where too few of some band's games reach the position",
        },
      ]);
      // Any other reply some band plays 5% of the time.
      const rare = {
        ...thin,
        moves: [{ ...g5, games: [4, 20], estimate: [0.1, 0.04] }, thin.moves[1]],
      };
      expect(withLines(rare)).toEqual([
        {
          path: `${at}.moves[0].games`,
          message: 'is rare or thin in every band, which only the best defence may be',
        },
      ]);
      // Without its best-play score, a reader can't tell the best defence.
      const unscored = { ...GOOD_LINES, moves: [g5, { ...d5, then: { moves: [] } }] };
      expect(withLines(unscored)).toEqual([
        { path: at, message: "needs the best-play score after the set-up's best defence" },
      ]);
    });

    it("takes a study's trap at any cost Stockfish measures, but no find under a mistake", () => {
      const costProblems = (mistake: Mistake) =>
        checkLesson(marking({ uci: 'g7g5', mistake })).filter(({ path }) => path.endsWith('.cost'));
      const problem = (range: string) => [{ path: `${at}.cost`, message: `must be ${range}` }];
      expect(costProblems({ cost: 0.05, verdict: 'whiteWinning' })).toEqual([]);
      expect(costProblems({ cost: -0.01, verdict: 'whiteWinning' })).toEqual(
        problem('from 0 to 1'),
      );
      expect(costProblems({ cost: 0.05 })).toEqual(problem('from 0.1 (a mistake) to 1'));
    });

    it('stores a line only of guide moves, and only where the guide would play another', () => {
      const afterG5 = afterD4.clone();
      afterG5.play(parseSan(afterG5, 'g5')!);
      /** `marking` with White's 3.Bxg5 or 3.h4 after the marked 2...g5, which stores `line`. */
      const withLine = (line: string[]) => {
        const marked = marking({ uci: 'g7g5', mistake: { line } });
        return {
          ...marked,
          positions: {
            ...marked.positions,
            [positionKey(afterG5)]: {
              variation: 'caro',
              moves: [{ uci: 'c1g5' }, { uci: 'h2h4' }],
            },
          },
        };
      };
      expect(checkLesson(withLine(['h2h4']))).toEqual([]);
      expect(checkLesson(withLine(['c1g5']))).toEqual([
        { path: `${at}.line`, message: 'is the line the guide gives anyway, so it is left out' },
      ]);
      expect(checkLesson(withLine(['f2f4']))).toEqual([
        { path: `${at}.line[0]`, message: 'is not a guide move at its position' },
      ]);
    });

    it("holds a verdict of losing material to the mark's line", () => {
      expect(checkLesson(marking({ uci: 'g7g5', mistake: { verdict: 'losesMaterial' } }))).toEqual([
        { path: `${at}.verdict`, message: 'black does not lose material: balance goes 0 to 0' },
      ]);
    });

    it('refuses a note naming a move the guide does not mark as a mistake there', () => {
      const key = positionKey(afterC6);
      const named = withPosition(key, {
        ...lesson.positions[key],
        notes: [{ text: 'A trap.', ideas: [{ type: 'mistake', move: 'd2d4' }] }],
      });
      expect(checkLesson(named)).toEqual([
        {
          path: `positions["${key}"].notes[0].ideas[0]`,
          message: 'mistake: names a move the guide does not mark as a mistake here',
        },
      ]);
    });
  });

  it('requires a source, and the license of share-alike Wikibooks text', () => {
    const wikibooks = {
      title: 'Chess Opening Theory',
      author: 'Wikibooks contributors',
      url: 'https://en.wikibooks.org/wiki/Chess_Opening_Theory',
    };
    const license = {
      name: 'CC BY-SA 4.0',
      url: 'https://creativecommons.org/licenses/by-sa/4.0/',
    };
    expect(checkLesson({ ...lesson, sources: [] }).map((p) => p.path)).toEqual(['sources']);
    const [study] = lesson.sources;
    expect(
      checkLesson({
        ...lesson,
        sources: [
          { ...study, author: ' ' },
          { ...study, url: 'lichess.org/study/test' },
          {
            ...study,
            url: 'https://lichess.org/study/other',
            license: { name: 'CC BY 4.0', url: 'creativecommons' },
          },
          { ...study, url: 'mailto:someone@example.com' },
          study,
        ],
      }),
    ).toEqual([
      { path: 'sources[0]', message: 'needs a title and an author' },
      { path: 'sources[1].url', message: 'lichess.org/study/test is not a web address' },
      { path: 'sources[2].license', message: 'needs a name and a URL' },
      { path: 'sources[3].url', message: 'mailto:someone@example.com is not a web address' },
      { path: 'sources[4].url', message: `${study.url} is listed twice` },
    ]);
    expect(checkLesson({ ...lesson, sources: [...lesson.sources, wikibooks] })).toEqual([
      {
        path: 'sources[1].license',
        message: 'is required for en.wikibooks.org, whose text is share-alike',
      },
    ]);
    expect(
      checkLesson({ ...lesson, sources: [...lesson.sources, { ...wikibooks, license }] }),
    ).toEqual([]);
  });

  it("refuses an opportunity guide's move in a lesson file", () => {
    expect(
      checkLesson(
        withPosition(positionKey(start), {
          variation: 'caro',
          moves: [{ uci: 'e2e4', guided: true }],
        }),
      ),
    ).toContainEqual({
      path: `positions["${positionKey(start)}"].moves[0].guided`,
      message: "only an opportunity guide's walk plays guide moves",
    });
  });

  it('holds popularity to real dates wherever games are counted, a whole unanswered count, and a Maia network per band', () => {
    const popularity = SAMPLE.popularity!;
    const problems = (sources: Partial<Popularity>) =>
      checkLesson({ ...SAMPLE, popularity: { ...popularity, ...sources } })
        .filter(({ path }) => path.startsWith('popularity'))
        .map(({ path }) => path);
    expect(problems({})).toEqual([]);
    expect(problems({ answered: { from: '2026-12-14', to: '2026-12-01' } })).toEqual([
      'popularity.answered',
    ]);
    expect(problems({ answered: { from: '2026-12-01', to: 'today' } })).toEqual([
      'popularity.answered',
    ]);
    expect(problems({ answered: { from: '2026-02-30', to: '2026-12-01' } })).toEqual([
      'popularity.answered',
    ]);
    // The sample's moves count games, which came from answers with dates.
    expect(problems({ answered: undefined })).toEqual(['popularity.answered']);
    // A lesson that names no sources fails every one of them.
    expect(problems({ answered: undefined, unanswered: undefined, maia: undefined })).toEqual([
      'popularity.answered',
      'popularity.unanswered',
      'popularity.maia',
    ]);
    expect(problems({ unanswered: 1.5 })).toEqual(['popularity.unanswered']);
    expect(problems({ maia: [1100] })).toEqual(['popularity.maia']);
    expect(problems({ maia: [1100, 1300, 1500, 1700, 2000] })).toEqual(['popularity.maia']);
  });

  it("refuses an opportunity guide's walk as a lesson file", () => {
    expect(checkLesson({ ...SAMPLE, walk: { of: SAMPLE, id: '' } })).toContainEqual({
      path: 'walk',
      message: "only an opportunity guide's walk names its lesson",
    });
  });

  it("refuses an opportunity's mark on a move that isn't a book move", () => {
    expect(
      checkLesson(
        withPosition(positionKey(start), {
          variation: 'caro',
          moves: [{ uci: 'e2e4', found: true }],
        }),
      ),
    ).toContainEqual({
      path: `positions["${positionKey(start)}"].moves[0].found`,
      message: 'only book moves come from an opportunity',
    });
  });

  it('refuses book moves for the opponent and castling written as king takes rook', () => {
    const castlingFen = 'r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1';
    const castling = Chess.fromSetup(parseFen(castlingFen).unwrap()).unwrap();
    const problems = checkLesson(
      withPosition(positionKey(start), { variation: 'caro', moves: [{ uci: 'e2e4', book: true }] }),
    );
    expect(problems).toContainEqual({
      path: `positions["${positionKey(start)}"].moves[0].book`,
      message: "only black's moves are book moves",
    });
    expect(
      checkLesson({
        ...lesson,
        start: castlingFen,
        positions: { [positionKey(castling)]: { variation: 'caro', moves: [{ uci: 'e1h1' }] } },
      }),
    ).toContainEqual(
      expect.objectContaining({
        message: "write castling e1h1 as the king's two-square move (e1g1)",
      }),
    );
  });

  it('refuses castling in a plan after an earlier route moved the rook', () => {
    const idea: Idea = {
      type: 'plan',
      side: 'white',
      routes: [
        { from: 'h1', to: 'h3' },
        { from: 'e1', to: 'g1' },
      ],
    };
    const corners = fen('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1');
    expect(checkIdea({ ...idea, routes: [idea.routes[1]] }, corners)).toBeUndefined();
    expect(checkIdea(idea, corners)).toMatch(/cannot reach g1/);
    const castleTwice: Idea = {
      type: 'plan',
      side: 'white',
      routes: [
        { from: 'e1', to: 'g1' },
        { from: 'g1', to: 'c1' },
      ],
    };
    expect(checkIdea(castleTwice, corners)).toMatch(/cannot reach c1/);
  });

  it('refuses positions that only reach each other', () => {
    const island = (sans: string[]) => positionKey(after(sans));
    const problems = checkLesson({
      ...lesson,
      positions: {
        ...lesson.positions,
        [island(['Nf3'])]: { variation: 'caro', moves: [{ uci: 'g8f6' }] },
        [island(['Nf3', 'Nf6'])]: { variation: 'caro', moves: [{ uci: 'f3g1' }] },
        [island(['Nf3', 'Nf6', 'Ng1'])]: { variation: 'caro', moves: [{ uci: 'f6g8' }] },
      },
    });
    expect(problems.map((p) => p.message)).toEqual([
      'is not reachable from start',
      'is not reachable from start',
      'is not reachable from start',
    ]);
  });

  it('refuses keys with move counters and variation cycles', () => {
    const problems = checkLesson({
      ...withPosition('8/8/8/8/8/8/8/K6k w - - 0 1', { variation: 'nowhere', moves: [] }),
      variations: { ...lesson.variations, loop: { name: 'Loop', parent: 'loop' } },
    });
    expect(problems.map((p) => p.message)).toEqual([
      'variations form a cycle',
      'names no position, in it or under it',
      'key is not a position key (FEN without move counters, see positionKey)',
    ]);
  });

  it('refuses a variation no position is in or under', () => {
    const variations = {
      ...lesson.variations,
      advance: { name: 'Advance Variation', parent: 'caro' },
      tal: { name: 'Advance Variation: Tal Variation', parent: 'advance' },
      empty: { name: 'Empty', parent: 'caro' },
    };
    // 1.e4 c6 is in 'tal', so 'advance' above it names a position too.
    const named = withPosition(positionKey(afterC6), {
      variation: 'tal',
      moves: [],
      notes: [{ text: 'White chooses a system.' }],
    });
    expect(checkLesson({ ...named, variations })).toEqual([
      { path: 'variations["empty"]', message: 'names no position, in it or under it' },
    ]);
  });

  /** The problems the checker finds in a lesson whose one position has a note reading `text`. */
  const noteProblems = (text: string) =>
    checkLesson(
      withPosition(positionKey(afterC6), { variation: 'caro', moves: [], notes: [{ text }] }),
    );
  const notePath = `positions["${positionKey(afterC6)}"].notes[0].text`;

  it('refuses an original on a generated note, which no guide wrote', () => {
    const lesson = withPosition(positionKey(afterC6), {
      variation: 'caro',
      moves: [],
      notes: [
        {
          text: 'Your pawn holds d5.',
          generated: true,
          model: 'claude-fable-5-2',
          original: 'c6 prepares d5',
        },
      ],
    });
    expect(checkLesson(lesson)).toEqual([
      {
        path: `positions["${positionKey(afterC6)}"].notes[0].original`,
        message: 'is on a generated note, which no guide wrote',
      },
    ]);
  });

  it('refuses a generated note no model is credited with, and a model or effort it does not know', () => {
    const key = positionKey(afterC6);
    const notes = [
      { text: 'Your pawn holds d5.', generated: true },
      { text: 'Your pawn holds d5.', model: 'gpt-4' },
      { text: 'Your pawn holds d5.', model: 'claude-sonnet-5-5' },
      { text: 'Your pawn holds d5.', generated: true, model: '' },
      { text: 'Your pawn holds d5.', model: 'gpt-6.3-astra', effort: 'medium' },
      { text: 'Your pawn holds d5.', model: 'gpt-6.3-astra', effort: 'hard' },
      { text: 'Your pawn holds d5.', effort: 'low' },
    ] as Note[];
    expect(checkLesson(withPosition(key, { variation: 'caro', moves: [], notes }))).toEqual([
      {
        path: `positions["${key}"].notes[0].model`,
        message: 'is missing on a generated note, so the app could not credit it',
      },
      {
        path: `positions["${key}"].notes[1].model`,
        message:
          'gpt-4 is not one of claude-sonnet-5-5, claude-opus-5-5, claude-fable-5-2, claude-opus-5-6, gpt-6.3-astra',
      },
      {
        path: `positions["${key}"].notes[3].model`,
        message: 'is missing on a generated note, so the app could not credit it',
      },
      {
        path: `positions["${key}"].notes[5].effort`,
        message: 'hard is not one of low, medium, high, xhigh, max',
      },
      { path: `positions["${key}"].notes[6].effort`, message: 'is on a note no model wrote' },
    ]);
  });

  it('holds video sources to addresses a note can link into at a moment', () => {
    const video = { title: 'Test video', author: 'Someone', video: true as const };
    const urls = [
      'https://www.youtube.com/watch?v=test',
      'https://youtu.be/test',
      'https://vimeo.com/1',
      'https://www.youtube.com/watch?v=test&t=5s',
      'https://www.youtube.com/watch?v=other#chapter',
      'https://www.youtube.com/embed/test',
      'https://www.youtube.com/watch?v=test&start=30',
      'https://www.youtube.com/@channel',
      'http://youtu.be/test',
    ];
    const sources = [...lesson.sources, ...urls.map((url) => ({ ...video, url }))];
    expect(checkLesson({ ...lesson, sources }).map(({ path }) => path)).toEqual([
      'sources[3].url',
      'sources[4].url',
      'sources[5].url',
      'sources[6].url',
      'sources[7].url',
      'sources[8].url',
      'sources[9].url',
    ]);
  });

  it("refuses a video moment that isn't in a video the lesson credits", () => {
    const key = positionKey(afterC6);
    const video = 'https://www.youtube.com/watch?v=test';
    const study = lesson.sources[0].url;
    const notes: Note[] = [
      { text: 'Your pawn holds d5.', watch: { video, at: 38 } },
      { text: 'Your pawn holds d5.', watch: { video: 'https://youtu.be/elsewhere', at: 38 } },
      { text: 'Your pawn holds d5.', watch: { video: study, at: 38 } },
      { text: 'Your pawn holds d5.', watch: { video, at: 3.5 } },
    ];
    const withVideo = withPosition(key, { variation: 'caro', moves: [], notes });
    const sources = [
      ...withVideo.sources,
      { title: 'Test video', author: 'Someone', url: video, video: true as const },
    ];
    expect(checkLesson({ ...withVideo, sources })).toEqual([
      {
        path: `positions["${key}"].notes[1].watch.video`,
        message: "https://youtu.be/elsewhere is not one of the lesson's videos",
      },
      {
        path: `positions["${key}"].notes[2].watch.video`,
        message: `${study} is not one of the lesson's videos`,
      },
      {
        path: `positions["${key}"].notes[3].watch.at`,
        message: '3.5 is not a whole number of seconds',
      },
    ]);
  });

  it('holds a generated note to the ideas a guide stands behind', () => {
    const lesson = withPosition(positionKey(afterC6), {
      variation: 'caro',
      moves: [],
      notes: [
        {
          text: 'Your pawn heads for d5.',
          generated: true,
          model: 'claude-fable-5-2',
          ideas: [{ type: 'evaluation', value: 'equal' }],
        },
      ],
    });
    expect(checkLesson(lesson)).toEqual([
      {
        path: `positions["${positionKey(afterC6)}"].notes[0].ideas[0]`,
        message: 'evaluation: is a type no generated note draws',
      },
    ]);
  });

  it('holds a generated note to threats that win something', () => {
    const threat = (move: string): Idea => ({ type: 'threat', side: 'black', move });
    const lesson = withPosition(positionKey(afterC6), {
      variation: 'caro',
      moves: [],
      notes: [
        {
          text: 'Your queen eyes a5.',
          generated: true,
          model: 'claude-fable-5-2',
          ideas: [threat('d8a5')],
        },
      ],
    });
    expect(checkLesson(lesson)).toEqual([
      {
        path: `positions["${positionKey(afterC6)}"].notes[0].ideas[0]`,
        message: 'threat: takes nothing and does not mate',
      },
    ]);
    // A guide may call it a threat all the same.
    const notes = [{ text: 'Your queen eyes a5.', ideas: [threat('d8a5')] }];
    expect(
      checkLesson(withPosition(positionKey(afterC6), { variation: 'caro', moves: [], notes })),
    ).toEqual([]);
  });

  it('refuses long notes', () => {
    const text = Array.from({ length: 21 }, () => 'word').join(' ');
    expect(noteProblems(text)).toEqual([{ path: notePath, message: 'has 21 words (most 20)' }]);
  });

  it.each([
    ['6...Nxe4? 7.Nxd4 Nc5 8.Bc4 Nbd7', 'writes a line of moves in notation'],
    ['Trap: 5.Nf3 Bg4 6.h3 Bxf3 and White is better.', 'writes a line of moves in notation'],
    ['...Bf5, ...e6 and ...c5', 'is only a list of moves'],
    ['...Bxf3, then play ...e6, ...dxe4 and ...Nf6', 'is only a list of moves'],
  ])('refuses a note written in notation: %s', (text, message) => {
    expect(noteProblems(text)).toEqual([{ path: notePath, message }]);
  });

  it.each([
    'This transposes into the Classical Defense, covered in chapter four.',
    'According to the study, Black cannot stop the mate.',
    'Save it with the heart button.',
    'This lesson has a companion video; watch it to follow the ideas.',
    'This is the Traxler Counterattack, covered in another study.',
    'The Traxler is covered in a different study.',
    'Other studies cover 4.Ng5 in depth.',
  ])('refuses a note pointing outside the lesson: %s', (text) => {
    expect(noteProblems(text)).toEqual([
      { path: notePath, message: 'points to the study it came from' },
    ]);
  });

  it.each([
    'This reaches a position you already know.',
    'Your study of the centre pays off: d5 is strong.',
    "You'll reach this position often; study it carefully.",
    'This is a blunder: after 7.Nxe5 Bxd1 8.Bb5+ White comes out ahead.',
    'Against Ng3, develop with e6 and Be7, castle, then play b6, Bb7 and break with c5.',
    'Avoid.',
  ])('passes a sentence, with or without moves in it: %s', (text) => {
    expect(noteProblems(text)).toEqual([]);
  });
});

it('passes the sample lesson the tests use', () => {
  expect(checkLesson(SAMPLE)).toEqual([]);
});

describe('generatedIdeaProblem', () => {
  const threat = (side: 'white' | 'black', move: string): Idea => ({ type: 'threat', side, move });
  const qgd = after(['d4', 'd5', 'c4', 'e6']);

  it('takes a threat to win an undefended pawn as real', () => {
    expect(generatedIdeaProblem(threat('black', 'd5c4'), qgd)).toBeUndefined();
  });

  it('refuses a threat that takes nothing and does not mate', () => {
    expect(generatedIdeaProblem(threat('black', 'f8b4'), qgd)).toBe(
      'takes nothing and does not mate',
    );
  });

  it('weighs an en passant capture as taking a pawn', () => {
    const pos = fen('rnbqkbnr/ppp1pppp/8/3pP3/8/8/PPPP1PPP/RNBQKBNR w KQkq d6 0 3');
    expect(generatedIdeaProblem(threat('white', 'e5d6'), pos)).toBe(
      'takes a defended piece and wins nothing',
    );
  });

  it('refuses an idea type no generated note draws', () => {
    expect(generatedIdeaProblem({ type: 'evaluation', value: 'equal' }, qgd)).toBe(
      'is a type no generated note draws',
    );
  });
});
