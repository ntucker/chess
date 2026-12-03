import { describe, expect, it } from '@jest/globals';

import { keyTurn } from '@/game/replay';

import type { Lesson } from './lesson';
import { keyAfter, readShippedLesson, uciLine } from './lesson.fixture';
import { BC5, START, storingLines, withLines } from './opportunityGuide.fixture';
import {
  rowLine,
  guideSetup,
  type GuideReply,
  type OpportunityGuide,
  opportunityGuide,
} from './opportunityGuide';

const SHIPPED = readShippedLesson('stafford');
/** The 1400 band, the plan's example. */
const BAND_1400 = SHIPPED.popularity!.ratingBands.indexOf(1400);

/** 6.Bg5 Nxe4, a set-up further down 5…Bc5's lines that stores lines of its own. */
const NXE4 = [...BC5, 'Bg5', 'Nxe4'];

/**
 * Shipped Stafford with the fixture's lines at 5…Bc5 and at 6.Bg5 Nxe4,
 * whose own lines the guide reads there: they walk past a mate the importer
 * stops at.
 */
const STAFFORD = withLines(withLines(SHIPPED, BC5), NXE4);

const guideOf = (lesson: Lesson, sans: string[], band: number | undefined) =>
  opportunityGuide(lesson, keyAfter(...sans), band)!;

/** The reply at the set-up named `san`. */
const reply = (guide: OpportunityGuide, san: string) =>
  guide.replies.find(({ move }) => move.san === san)!;

/** Every row of the tree, depth first. */
const rows = (replies: readonly GuideReply[]): GuideReply[] =>
  replies.flatMap((each) => [each, ...rows(each.replies)]);

describe('opportunityGuide', () => {
  it('flags 6.Bg5 and 6.Nc3 after 5.d3 Bc5, with a best defence and 6.Bg5 Nxe4 nested (plan, piece 6)', () => {
    const guide = guideOf(SHIPPED, BC5, BAND_1400);
    const flagged = guide.replies
      .filter(({ cost }) => cost !== undefined)
      .map(({ move }) => move.san);
    expect(flagged).toEqual(expect.arrayContaining(['Bg5', 'Nc3']));
    expect(guide.replies.filter(({ best }) => best).map(({ move }) => move.san)).toEqual(['Be2']);
    const bg5 = reply(guide, 'Bg5');
    expect(bg5.answer?.san).toBe('Nxe4');
    expect(bg5.setsUp).toBe(true);
    expect(guide.nested.map(({ next }) => next)).toContain(keyAfter(...NXE4));
  });

  it("reads a set-up's own lines under a row that reaches it, so its answers match its own guide", () => {
    // 6.Be2 Ng4 7.O-O h5 8.h3 Qd6 is a set-up with lines walked deeper than 5…Bc5's.
    const qd6 = [...BC5, 'Be2', 'Ng4', 'O-O', 'h5', 'h3', 'Qd6'];
    const own = guideOf(SHIPPED, qd6, BAND_1400);
    const row = rows(guideOf(SHIPPED, BC5, BAND_1400).replies).find(
      ({ next }) => next === keyAfter(...qd6),
    )!;
    const bxg4 = row.replies.find(({ move }) => move.san === 'Bxg4')!;
    expect(bxg4.answer?.san).toBe('hxg4');
    expect(own.cause?.reply).toMatchObject({ move: { san: 'Bxg4' }, answer: { san: 'hxg4' } });
    // The same replies below, each a row of the set-up's own guide, its path from 5…Bc5.
    const read = ({ id: _, path: __, best: ___, replies, ...rest }: GuideReply): unknown => ({
      ...rest,
      replies: replies.map(read),
    });
    expect(row.replies.map(read)).toEqual(own.replies.map(read));
    expect(bxg4.path).toEqual(uciLine(...qd6, 'Bxg4', 'hxg4').slice(BC5.length));
  });

  it('keeps to the stored node where a line comes back to a set-up whose lines it reads', () => {
    // 6.Nc3 Ng8 7.Nb1 Nf6 is 5…Bc5 again.
    const [nc3, ng8, nb1, nf6] = uciLine(...BC5, 'Nc3', 'Ng8', 'Nb1', 'Nf6').slice(BC5.length);
    const lesson = storingLines(SHIPPED, BC5, {
      moves: [
        {
          uci: nc3,
          then: {
            moves: [{ uci: ng8, then: { moves: [{ uci: nb1, then: { moves: [{ uci: nf6 }] } }] } }],
          },
        },
      ],
    });
    const [back] = guideOf(lesson, BC5, BAND_1400).replies[0].replies;
    expect(back).toMatchObject({ next: keyAfter(...BC5), replies: [], setsUp: false });
  });

  it('is the same with games removed from every learner move: our moves are never picked by games', () => {
    const stripped: Lesson = {
      ...SHIPPED,
      positions: Object.fromEntries(
        Object.entries(SHIPPED.positions).map(([key, entry]) => [
          key,
          keyTurn(key) === SHIPPED.side
            ? { ...entry, moves: entry.moves.map(({ games: _, ...move }) => move) }
            : entry,
        ]),
      ),
    };
    expect(guideOf(stripped, BC5, BAND_1400)).toEqual(guideOf(SHIPPED, BC5, BAND_1400));
  });

  it('gets there by the opponent move before the entering move, with its share, and ours with none', () => {
    const guide = guideOf(SHIPPED, BC5, BAND_1400);
    expect(guide.line).toEqual(uciLine(...BC5));
    expect(guide.before).toMatchObject({ san: 'd3', ply: 9 });
    expect(guide.before?.share).toBeGreaterThan(0);
    expect(guide.entering).toEqual({ uci: uciLine(...BC5).at(-1), san: 'Bc5', ply: 10 });
  });

  it("shares every opponent move and none of the learner's", () => {
    const tree = rows(guideOf(SHIPPED, BC5, BAND_1400).replies);
    // White's moves are odd plies; the learner's answers carry no share field at all.
    expect(tree.every(({ move }) => move.ply % 2 === 1)).toBe(true);
    expect(tree.every(({ answer }) => !answer || answer.ply % 2 === 0)).toBe(true);
    expect(tree.filter(({ share }) => share !== undefined).length).toBeGreaterThan(tree.length / 2);
  });

  it('lists the replies most played in the band first, each walked to its end', () => {
    const guide = guideOf(STAFFORD, BC5, BAND_1400);
    const shares = guide.replies.map(({ share }) => share!);
    expect(shares).toEqual([...shares].sort((a, b) => b - a));
    // 6.Bg5 Nxe4 7.Bxd8 Bxf2+ 8.Ke2 Bg4#.
    const bxd8 = reply(guide, 'Bg5').replies.find(({ move }) => move.san === 'Bxd8')!;
    expect(bxd8.replies[0]).toMatchObject({
      move: { san: 'Ke2' },
      answer: { san: 'Bg4#' },
      end: 'mate',
      path: uciLine(...BC5, 'Bg5', 'Nxe4', 'Bxd8', 'Bxf2+', 'Ke2', 'Bg4#').slice(BC5.length),
    });
  });

  it("reads the list row's cause and effect: the likeliest mistake, whether it mates, and how many more", () => {
    const { cause, replies } = guideOf(STAFFORD, BC5, BAND_1400);
    const mistakes = replies.filter(({ cost }) => cost !== undefined);
    // 6.Bg5? Nxe4!, whose likeliest line goes on 7.Bxd8 Bxf2+ 8.Ke2 Bg4#.
    expect(cause).toEqual({ reply: mistakes[0], mates: true, more: mistakes.length - 1 });
    expect(cause?.reply.move.san).toBe('Bg5');
  });

  it('takes a stored end over the board', () => {
    const lesson = storingLines(SHIPPED, BC5, {
      moves: [{ uci: uciLine(...BC5, 'Bg5').at(-1)!, then: { moves: [], end: 'won' } }],
    });
    const [only, ...rest] = guideOf(lesson, BC5, BAND_1400).replies;
    expect(rest).toEqual([]);
    expect(only).toMatchObject({ end: 'won', replies: [] });
    expect(only.answer).toBeUndefined();
  });

  it('is none where the set-up stores no lines, or the position is no set-up', () => {
    expect(
      opportunityGuide(storingLines(SHIPPED, BC5, undefined), keyAfter(...BC5), BAND_1400),
    ).toBeUndefined();
    expect(opportunityGuide(SHIPPED, keyAfter(...START), BAND_1400)).toBeUndefined();
  });

  it('works without a band, with no shares', () => {
    const guide = guideOf(STAFFORD, BC5, undefined);
    expect(guide.replies.length).toBeGreaterThan(0);
    expect(rows(guide.replies).every(({ share }) => share === undefined)).toBe(true);
  });

  it("goes to a row through the set-up the way the game went, else by the guide's line", () => {
    const guide = guideOf(STAFFORD, BC5, BAND_1400);
    const path = uciLine(...BC5, 'Bg5', 'Nxe4').slice(BC5.length);
    expect(rowLine(guide, [], path)).toEqual(uciLine(...BC5, 'Bg5', 'Nxe4'));
    // Past the set-up: its own moves to it, then the row's.
    const played = uciLine(...BC5, 'Be2', 'h5');
    expect(rowLine(guide, played, path)).toEqual(uciLine(...BC5, 'Bg5', 'Nxe4'));
  });

  it('measures its set-up from the board on the way there, else from just before the entering move', () => {
    const guide = guideOf(STAFFORD, BC5, BAND_1400);
    const fromStart = guideSetup(STAFFORD, BAND_1400, uciLine(...START), guide);
    expect(fromStart?.key).toBe(guide.key);
    expect(fromStart!.reach).toBeLessThan(1);
    // In its lines, it reads as reached.
    const inside = guideSetup(STAFFORD, BAND_1400, uciLine(...BC5, 'Bg5', 'Nxe4'), guide);
    expect(inside).toMatchObject({ key: guide.key, reach: 1, trapped: fromStart!.trapped });
  });
});
