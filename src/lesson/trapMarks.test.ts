import { describe, expect, it } from '@jest/globals';
import { makeSquare } from 'chessops/util';

import type { TrapParts } from '@/opportunity/trapParts';

import { keyAfter, readShippedLesson, uciLine } from './lesson.fixture';
import { type GuideReply, guideRowPreview, opportunityGuide } from './opportunityGuide';
import { BC5, withLines } from './opportunityGuide.fixture';
import { mistakeTip, rowTrap, shownTrap } from './trapMarks';

const SHIPPED = readShippedLesson('stafford');
const STAFFORD = withLines(SHIPPED, BC5);
const guide = opportunityGuide(
  STAFFORD,
  keyAfter(...BC5),
  SHIPPED.popularity!.ratingBands.indexOf(1400),
)!;

const STAFFORD_LINE = [
  'e4',
  'e5',
  'Nf3',
  'Nf6',
  'Nxe5',
  'Nc6',
  'Nxc6',
  'dxc6',
  'Nc3',
  'Bc5',
  'Bc4',
  'Ng4',
];

/** `parts`, its squares named. */
const named = ({ targets, backers, boxers }: TrapParts) => ({
  targets: targets.map(makeSquare),
  backers: backers.map(makeSquare),
  boxers: boxers.map(({ square }) => makeSquare(square)),
});

/** Every row of the tree, depth first. */
const rows = (replies: readonly GuideReply[]): GuideReply[] =>
  replies.flatMap((each) => [each, ...rows(each.replies)]);

/** 10.d4? Qxh2# under 9...Qh4. */
const d4 = rows(guide.replies).find(
  ({ path, answer }) => path.at(-2) === 'd3d4' && answer?.san === 'Qxh2#',
)!;

describe('rowTrap', () => {
  it('marks only the parts that stand where the board shows them', () => {
    // 8.O-O? Qxh2# under 7...Qh4: the board still shows White's king on e1 and f1 empty,
    // so only the g4 knight, guarding h2, is marked.
    const line = uciLine(...STAFFORD_LINE, 'd3', 'Qh4', 'O-O', 'Qxh2#');
    const castles = {
      kind: 'guideRow',
      at: keyAfter(...STAFFORD_LINE, 'd3'),
      led: line.at(-3),
      reply: line.at(-2),
      mistake: true,
      answer: line.at(-1),
    } as const;
    expect(named(rowTrap(castles))).toEqual({ targets: [], backers: ['g4'], boxers: [] });
  });
});

describe('shownTrap', () => {
  // 7.O-O Qh4 8.Qf3? Qxh2#: the king, the g4 knight and the f1 rook.
  const fallen = keyAfter(...STAFFORD_LINE, 'O-O', 'Qh4', 'Qf3');
  const trap = {
    board: fallen,
    answer: uciLine(...STAFFORD_LINE, 'O-O', 'Qh4', 'Qf3', 'Qxh2#').at(-1)!,
  };
  const all = { targets: ['g1'], backers: ['g4'], boxers: ['f1'] };

  it("marks the trap's parts on its own board, and those still standing once the answer is played", () => {
    expect(named(shownTrap(trap, fallen))).toEqual(all);
    expect(
      named(shownTrap(trap, keyAfter(...STAFFORD_LINE, 'O-O', 'Qh4', 'Qf3', 'Qxh2#'))),
    ).toEqual(all);
  });

  it('leaves out the parts not yet where the trap needs them', () => {
    // Before 7.O-O the king is on e1 and the rook on h1: only the g4 knight stands.
    expect(named(shownTrap(trap, keyAfter(...STAFFORD_LINE)))).toEqual({
      targets: [],
      backers: ['g4'],
      boxers: [],
    });
  });
});

describe('rowTrap of a set-up row', () => {
  it('marks its mistake and reply, like a "?" row', () => {
    const line = uciLine(...STAFFORD_LINE, 'O-O', 'Qh4', 'Qf3', 'Qxh2#');
    const setup = {
      kind: 'setup',
      at: keyAfter(...STAFFORD_LINE, 'O-O', 'Qh4'),
      mistake: line.at(-2)!,
      reply: line.at(-1),
      mates: true,
    } as const;
    expect(named(rowTrap(setup))).toEqual({ targets: ['g1'], backers: ['g4'], boxers: ['f1'] });
  });
});

describe('mistakeTip', () => {
  it('says what may stand on the squares that box the king in', () => {
    // A knight on f1 would guard h2, an empty f1 would free the king.
    expect(mistakeTip(guideRowPreview(guide, d4), d4.answer)).toBe(
      "A mistake. Qxh2# needs any bishop, rook or queen of White's on f1.",
    );
  });

  it('says only that it is a mistake where nothing boxes a king in', () => {
    const bg5 = guide.replies.find(({ move }) => move.san === 'Bg5')!;
    expect(mistakeTip(guideRowPreview(guide, bg5), bg5.answer)).toBe('A mistake');
  });
});
