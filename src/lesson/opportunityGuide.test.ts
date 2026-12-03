import { describe, expect, it } from '@jest/globals';

import { keyTurn } from '@/game/replay';

import type { Lesson } from './lesson';
import { keyAfter, readShippedLesson, uciLine } from './lesson.fixture';
import { BC5, START, storingLines, withLines } from './opportunityGuide.fixture';
import { at, START as START_FEN } from '@/opportunity/opportunity.fixture';
import { measureSetup } from '@/opportunity/setups';
import { deeper, OPENING } from '@/opportunity/setups.fixture';

import {
  cueGuide,
  guideOf,
  walkedLines,
  rowLine,
  guideSetup,
  type GuideReply,
  guideRowPreview,
  guideRows,
  type OpportunityGuide,
  opportunityGuide,
} from './opportunityGuide';

const SHIPPED = readShippedLesson('stafford');
/** The 1400 band, the plan's example. */
const BAND_1400 = SHIPPED.popularity!.ratingBands.indexOf(1400);

/** Shipped Stafford with the fixture's lines at 5…Bc5, which walk past a mate the importer stops at. */
const STAFFORD = withLines(SHIPPED, BC5);

const lessonGuide = (lesson: Lesson, sans: string[], band: number | undefined) =>
  opportunityGuide(lesson, keyAfter(...sans), band)!;

/** The reply at the set-up named `san`. */
const reply = (guide: OpportunityGuide, san: string) =>
  guide.replies.find(({ move }) => move.san === san)!;

/** Every row of the tree, depth first. */
const rows = (replies: readonly GuideReply[]): GuideReply[] =>
  replies.flatMap((each) => [each, ...rows(each.replies)]);

describe('opportunityGuide', () => {
  it('flags 6.Bg5 and 6.Nc3 after 5.d3 Bc5, with a best defence and 6.Bg5 Nxe4 nested (plan, piece 6)', () => {
    const guide = lessonGuide(SHIPPED, BC5, BAND_1400);
    const flagged = guide.replies
      .filter(({ cost }) => cost !== undefined)
      .map(({ move }) => move.san);
    expect(flagged).toEqual(expect.arrayContaining(['Bg5', 'Nc3']));
    expect(guide.replies.filter(({ best }) => best).map(({ move }) => move.san)).toEqual(['Be2']);
    const bg5 = reply(guide, 'Bg5');
    expect(bg5.answer?.san).toBe('Nxe4');
    expect(bg5.setsUp).toBe(true);
    expect(guide.nested.map(({ next }) => next)).toContain(keyAfter(...BC5, 'Bg5', 'Nxe4'));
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
    expect(lessonGuide(stripped, BC5, BAND_1400)).toEqual(lessonGuide(SHIPPED, BC5, BAND_1400));
  });

  it('gets there by the opponent move before the entering move, with its share, and ours with none', () => {
    const guide = lessonGuide(SHIPPED, BC5, BAND_1400);
    expect(guide.line).toEqual(uciLine(...BC5));
    expect(guide.before).toMatchObject({ san: 'd3', ply: 9 });
    expect(guide.before?.share).toBeGreaterThan(0);
    expect(guide.entering).toEqual({ uci: uciLine(...BC5).at(-1), san: 'Bc5', ply: 10 });
  });

  it("shares every opponent move and none of the learner's", () => {
    const tree = rows(lessonGuide(SHIPPED, BC5, BAND_1400).replies);
    // White's moves are odd plies; the learner's answers carry no share field at all.
    expect(tree.every(({ move }) => move.ply % 2 === 1)).toBe(true);
    expect(tree.every(({ answer }) => !answer || answer.ply % 2 === 0)).toBe(true);
    expect(tree.filter(({ share }) => share !== undefined).length).toBeGreaterThan(tree.length / 2);
  });

  it('lists the replies most played in the band first, each walked to its end', () => {
    const guide = lessonGuide(STAFFORD, BC5, BAND_1400);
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
    const { cause, replies } = lessonGuide(STAFFORD, BC5, BAND_1400);
    const mistakes = replies.filter(({ cost }) => cost !== undefined);
    // 6.Bg5? Nxe4!, whose likeliest line goes on 7.Bxd8 Bxf2+ 8.Ke2 Bg4#.
    expect(cause).toEqual({ reply: mistakes[0], mates: true, more: mistakes.length - 1 });
    expect(cause?.reply.move.san).toBe('Bg5');
  });

  it('takes a stored end over the board', () => {
    const lesson = storingLines(SHIPPED, BC5, {
      moves: [{ uci: uciLine(...BC5, 'Bg5').at(-1)!, then: { moves: [], end: 'won' } }],
    });
    const [only, ...rest] = lessonGuide(lesson, BC5, BAND_1400).replies;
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

  it("opens a cue's set-up, unless the opened guide's tree holds it", () => {
    const bc5 = keyAfter(...BC5);
    const nxe4 = keyAfter(...BC5, 'Bg5', 'Nxe4');
    expect(cueGuide(SHIPPED, bc5, BAND_1400, undefined)?.key).toBe(bc5);
    expect(cueGuide(SHIPPED, nxe4, BAND_1400, undefined)?.key).toBe(nxe4);
    const opened = lessonGuide(SHIPPED, BC5, BAND_1400);
    expect(cueGuide(SHIPPED, bc5, BAND_1400, opened)).toBeUndefined();
    // 6.Bg5 Nxe4 is further down 5…Bc5's tree.
    expect(cueGuide(SHIPPED, nxe4, BAND_1400, opened)).toBeUndefined();
    // Another set-up's cue opens its own guide.
    expect(
      cueGuide(SHIPPED, bc5, BAND_1400, lessonGuide(SHIPPED, [...START, 'Nc3', 'Bc5'], BAND_1400))
        ?.key,
    ).toBe(bc5);
  });

  it('works without a band, with no shares', () => {
    const guide = lessonGuide(STAFFORD, BC5, undefined);
    expect(guide.replies.length).toBeGreaterThan(0);
    expect(rows(guide.replies).every(({ share }) => share === undefined)).toBe(true);
  });

  it("goes to a row through the set-up the way the game went, else by the guide's line", () => {
    const guide = lessonGuide(STAFFORD, BC5, BAND_1400);
    const path = uciLine(...BC5, 'Bg5', 'Nxe4').slice(BC5.length);
    expect(rowLine(guide, [], path)).toEqual(uciLine(...BC5, 'Bg5', 'Nxe4'));
    // Past the set-up: its own moves to it, then the row's.
    const played = uciLine(...BC5, 'Be2', 'h5');
    expect(rowLine(guide, played, path)).toEqual(uciLine(...BC5, 'Bg5', 'Nxe4'));
  });

  it('measures its set-up from the board on the way there, else from just before the entering move', () => {
    const guide = lessonGuide(STAFFORD, BC5, BAND_1400);
    const fromStart = guideSetup(STAFFORD, BAND_1400, uciLine(...START), guide);
    expect(fromStart?.key).toBe(guide.key);
    expect(fromStart!.reach).toBeLessThan(1);
    // In its lines, it reads as reached.
    const inside = guideSetup(STAFFORD, BAND_1400, uciLine(...BC5, 'Bg5', 'Nxe4'), guide);
    expect(inside).toMatchObject({ key: guide.key, reach: 1, trapped: fromStart!.trapped });
  });
});

describe('guideOf a measure (walkedLines)', () => {
  const sans = `${OPENING} d3 Bc5`;
  const line = at(sans).line;
  const { walked } = measureSetup({ start: START_FEN, line, side: 'black', answers: deeper });
  const guide = guideOf(START_FEN, line, walkedLines(walked!.lines, walked!.defence));

  it('reads as the lesson guide does: the mistake, its answer, the mate and the best defence', () => {
    expect(guide.key).toBe(at(sans).key);
    expect(guide.entering.san).toBe('Bc5');
    expect(guide.replies.map(({ move, share }) => [move.san, share])).toEqual([
      ['Be2', 0.7],
      ['Bg5', 0.3],
    ]);
    const [be2, bg5] = guide.replies;
    expect(be2.best).toBe(true);
    expect(bg5).toMatchObject({ cost: expect.any(Number), answer: { san: 'Nxe4' }, end: 'mate' });
    expect(guide.cause).toMatchObject({ reply: bg5, mates: true, more: 0 });
    // 6.Be2 h5 7.O-O?, a set-up further down.
    expect(be2.setsUp).toBe(true);
    expect(guide.nested).toEqual([be2]);
  });

  it('adds a best defence the walk never played, without lines', () => {
    const [, bg5] = walkedLines(walked!.lines);
    const lines = walkedLines({ replies: [] }, bg5.uci);
    expect(lines).toEqual([{ uci: bg5.uci, best: true }]);
  });
});

describe('guideRows', () => {
  it('lists "Get there", then every reply depth first', () => {
    const guide = lessonGuide(STAFFORD, BC5, BAND_1400);
    expect(guideRows(guide)).toEqual([undefined, ...rows(guide.replies)]);
  });
});

describe('guideRowPreview', () => {
  const guide = lessonGuide(STAFFORD, BC5, BAND_1400);
  const bg5 = reply(guide, 'Bg5');

  it("draws a reply's row from before the learner's move that led there (plan, piece 7)", () => {
    expect(guideRowPreview(guide, bg5)).toEqual({
      kind: 'guideRow',
      at: keyAfter(...BC5.slice(0, -1)),
      led: uciLine(...BC5).at(-1),
      reply: uciLine(...BC5, 'Bg5').at(-1),
      mistake: true,
      answer: uciLine(...BC5, 'Bg5', 'Nxe4').at(-1),
    });
  });

  it("keeps each row's preview, since every row asks at each render", () => {
    expect(guideRowPreview(guide, bg5)).toBe(guideRowPreview(guide, bg5));
    expect(guideRowPreview(guide)).toBe(guideRowPreview(guide));
    expect(guideRowPreview(guide)).not.toBe(guideRowPreview(guide, bg5));
  });

  it('carries the line further on a deeper row, and draws no answer where the line stops', () => {
    const deeper = bg5.replies.find(({ move }) => move.san === 'Bxd8')!;
    const line = uciLine(...BC5, 'Bg5', 'Nxe4', 'Bxd8');
    expect(guideRowPreview(guide, deeper)).toMatchObject({
      at: keyAfter(...BC5, 'Bg5'),
      led: line.at(-2),
      reply: line.at(-1),
      mistake: true,
    });
    const be2 = uciLine(...BC5, 'Be2').at(-1)!;
    const stopping = storingLines(SHIPPED, BC5, { moves: [{ uci: be2 }] });
    const short = lessonGuide(stopping, BC5, BAND_1400);
    expect(guideRowPreview(short, short.replies[0])).toMatchObject({
      reply: be2,
      mistake: false,
      answer: undefined,
    });
  });

  it('draws "Get there" as the move before the opponent\'s, theirs, then the entering move', () => {
    const line = uciLine(...BC5);
    expect(guideRowPreview(guide)).toEqual({
      kind: 'guideRow',
      at: keyAfter(...BC5.slice(0, -3)),
      led: line.at(-3),
      reply: line.at(-2),
      mistake: false,
      answer: line.at(-1),
    });
  });
});
