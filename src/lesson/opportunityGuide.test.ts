import { describe, expect, it } from '@jest/globals';

import type { Chess } from 'chessops/chess';
import { makeFen } from 'chessops/fen';
import { makeUci, parseUci } from 'chessops/util';

import { keyTurn, legalMoves, parsePosition } from '@/game/replay';

import { lineKeys } from './select';
import { bandShare } from './share';

import type { Lesson, PositionKey } from './lesson';
import { keyAfter, positionAfter, readShippedLesson, uci, uciLine } from './lesson.fixture';
import { BC5, START, storingLines, withLines } from './opportunityGuide.fixture';
import { at, START as START_FEN } from '@/opportunity/opportunity.fixture';
import { measureSetup } from '@/opportunity/setups';
import { deeper, OPENING } from '@/opportunity/setups.fixture';
import { personLesson } from '@/profile/lesson';
import { game } from '@/profile/profile.fixture';

import {
  cueGuide,
  guideName,
  guideOf,
  type GuideLine,
  type GuideLines,
  type GuideOutline,
  guideOutline,
  outlineOf,
  walkedLines,
  rowLine,
  guideSetup,
  type GuideReply,
  guideRowPreview,
  guideRows,
  type OpportunityGuide,
  opportunityGuide,
  opportunitySteps,
  guidePlace,
  sourcesBeside,
  trapOnce,
  type TrapStep,
  withOdds,
} from './opportunityGuide';
import { lessonOpportunities } from './opportunities';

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
    expect(guide.nested).toContain(keyAfter(...NXE4));
  });

  it("reads a set-up's own lines under a row that reaches it, so its answers match its own guide", () => {
    // 6.Be2 Ng4 7.O-O h5 8.h3 Qd6 is a set-up with lines walked deeper than 5…Bc5's.
    const qd6 = [...BC5, 'Be2', 'Ng4', 'O-O', 'h5', 'h3', 'Qd6'];
    const own = lessonGuide(SHIPPED, qd6, BAND_1400);
    const row = rows(lessonGuide(SHIPPED, BC5, BAND_1400).replies).find(
      ({ next }) => next === keyAfter(...qd6),
    )!;
    const bxg4 = row.replies.find(({ move }) => move.san === 'Bxg4')!;
    expect(bxg4.answer?.san).toBe('hxg4');
    expect(own.cause?.reply).toMatchObject({ move: { san: 'Bxg4' }, answer: { san: 'hxg4' } });
    // The same replies below as the set-up's own guide, but for where each row sits: its
    // id and path count from 5…Bc5, and only a guide's own set-up marks a best defence.
    const read = ({ id: _, path: __, best: ___, replies, ...rest }: GuideReply): unknown => ({
      ...rest,
      replies: replies.map(read),
    });
    expect(row.replies.map(read)).toEqual(own.replies.map(read));
    expect(bxg4.path).toEqual(uciLine(...qd6, 'Bxg4', 'hxg4').slice(BC5.length));
  });

  it('keeps to the stored node where a line comes back to a set-up whose lines it reads', () => {
    // 6.Nc3 Ng8 7.Nb1? Nf6 is 5…Bc5 again; 7.Nb1 is a mistake, so the guide shows its line.
    const [nc3, ng8, nb1, nf6] = uciLine(...BC5, 'Nc3', 'Ng8', 'Nb1', 'Nf6').slice(BC5.length);
    const lesson = storingLines(SHIPPED, BC5, {
      moves: [
        {
          uci: nc3,
          then: {
            moves: [
              {
                uci: ng8,
                then: { moves: [{ uci: nb1, cost: 0.2, then: { moves: [{ uci: nf6 }] } }] },
              },
            ],
          },
        },
      ],
    });
    const [back] = lessonGuide(lesson, BC5, BAND_1400).replies[0].replies;
    expect(back).toMatchObject({ next: keyAfter(...BC5), replies: [], setsUp: false });
  });

  it("carries the set-up's name and idea where the importer wrote them (plan, piece 8)", () => {
    const { setup } = SHIPPED.positions[keyAfter(...BC5)];
    const guide = lessonGuide(SHIPPED, BC5, BAND_1400);
    expect(guide.name).toBeDefined();
    expect([guide.name, guide.idea]).toEqual([setup!.name, setup!.idea]);
    // Called by its name, else by its entering move, as a saved set-up's guide is.
    expect(guideName(guide)).toBe(setup!.name);
    expect(guideName({ ...guide, name: undefined })).toBe('5…Bc5');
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

  it("shares the opponent move before it from the lesson's own start", () => {
    // The Stafford from 4...dxc6 on, where 5.d3 is the first move.
    const later: Lesson = { ...SHIPPED, start: makeFen(positionAfter(...START).toSetup()) };
    const entry = SHIPPED.positions[keyAfter(...START)];
    const d3 = entry.moves.find((move) => move.uci === uci(...START, 'd3'))!;
    const key = keyAfter(...BC5);
    expect(opportunityGuide(later, key, BAND_1400)!.before).toEqual({
      uci: d3.uci,
      san: 'd3',
      ply: 1,
      share: bandShare(entry, BAND_1400)(d3),
    });
  });

  it("shares every opponent move and none of the learner's", () => {
    const tree = rows(lessonGuide(SHIPPED, BC5, BAND_1400).replies);
    // White's moves are odd plies; the learner's answers carry no share field at all.
    expect(tree.every(({ move }) => move.ply % 2 === 1)).toBe(true);
    expect(tree.every(({ answer }) => !answer || answer.ply % 2 === 0)).toBe(true);
    expect(tree.filter(({ share }) => share !== undefined).length).toBeGreaterThan(tree.length / 2);
  });

  it("credits a thin position's shares to Maia, at any depth, and counted ones to no source", () => {
    const [bg5, h6, bh4] = uciLine(...BC5, 'Bg5', 'h6', 'Bh4').slice(BC5.length);
    const bands = SHIPPED.popularity!.ratingBands;
    const each = (value: number) => bands.map(() => value);
    /** 6.Bg5 h6 7.Bh4, with `games` at 5…Bc5 and `deeper` after 6…h6. */
    const guideWith = (games: number, deeper: number) =>
      lessonGuide(
        storingLines(SHIPPED, BC5, {
          games: each(games),
          moves: [
            {
              uci: bg5,
              games: each(games / 2),
              estimate: each(0.3),
              cost: 0.4,
              then: {
                moves: [
                  {
                    uci: h6,
                    then: {
                      games: each(deeper),
                      moves: [
                        { uci: bh4, games: each(deeper / 2), estimate: each(0.6), cost: 0.5 },
                      ],
                    },
                  },
                ],
              },
            },
          ],
        }),
        BC5,
        BAND_1400,
      );
    const credited = (guide: OpportunityGuide) =>
      rows(guide.replies).map(({ share, sharedBy }) => [share, sharedBy]);
    const maia = { from: 'maia', rating: 1500 };
    expect(credited(guideWith(1000, 40))).toEqual([
      [0.5, undefined],
      [0.6, maia],
    ]);
    expect(credited(guideWith(40, 0))).toEqual([
      [0.3, maia],
      [0.6, maia],
    ]);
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
    const shipped = { lesson: SHIPPED, band: BAND_1400 };
    const opens = (before: PositionKey, opened?: OpportunityGuide) =>
      cueGuide([shipped], before, opened)?.guide.key;
    expect(opens(bc5)).toBe(bc5);
    expect(opens(nxe4)).toBe(nxe4);
    const opened = lessonGuide(SHIPPED, BC5, BAND_1400);
    expect(opens(bc5, opened)).toBeUndefined();
    // 6.Bg5 Nxe4 is further down 5…Bc5's tree.
    expect(opens(nxe4, opened)).toBeUndefined();
    // Another set-up's cue opens its own guide.
    expect(opens(bc5, lessonGuide(SHIPPED, [...START, 'Nc3', 'Bc5'], BAND_1400))).toBe(bc5);
    // Of several lessons, the first that guides it.
    const other = { ...shipped, lesson: { ...SHIPPED, id: 'other' } };
    const unguided = { ...shipped, lesson: storingLines(SHIPPED, BC5, undefined) };
    expect(cueGuide([unguided, other, shipped], bc5, undefined)?.lesson).toBe('other');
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
    // At it and in its lines, it reads as reached, by the same numbers.
    const inside = guideSetup(STAFFORD, BAND_1400, uciLine(...BC5, 'Bg5', 'Nxe4'), guide);
    expect(inside).toMatchObject({ key: guide.key, reach: 1, trapped: fromStart!.trapped });
    expect(guideSetup(STAFFORD, BAND_1400, uciLine(...BC5), guide)).toEqual(inside);
  });

  it('reads as reached where the lines of its set-up lead back to it', () => {
    const checks = ['h3', 'Bxf2+', 'Kxf2', 'Nxe4+', 'Kg1', 'Qd4+', 'Kh2', 'Qe5+'];
    const guide = lessonGuide(SHIPPED, [...BC5, ...checks], BAND_1400);
    // 10.Kg1 lets Black repeat it, 10...Qd4+ 11.Kh2 Qe5+, so the list has a row for it again.
    const board = uciLine(...BC5, ...checks, 'Kg1');
    const { setups } = lessonOpportunities(SHIPPED, BAND_1400, board);
    expect(setups.find(({ key }) => key === guide.key)!.reach).toBeLessThan(1);
    expect(guideSetup(SHIPPED, BAND_1400, board, guide)!.reach).toBe(1);
  });

  it('has no measure on the way to a set-up that gains too little from the board', () => {
    const band = SHIPPED.popularity!.ratingBands.indexOf(1600);
    const games = [game('white', ...START, 'd3', 'Bd6'), game('white', ...START, 'a3')];
    const his = personLesson(SHIPPED, games);
    const guide = lessonGuide(his, BC5, band);
    const measured = (...sans: string[]) => guideSetup(his, band, uciLine(...sans), guide);
    expect(measured(...START)).toMatchObject({ reach: 0.5, reachOnce: true });
    // Black does better at 2...Nf6 than after 4...dxc6, so the list has no row for it there.
    expect(measured(...START.slice(0, 4))).toBeUndefined();
  });

  it('measures it from the board alike whichever order of moves led there', () => {
    const games = [game('white', ...START, 'd3', 'Bd6'), game('white', ...START, 'a3')];
    const his = personLesson(SHIPPED, games);
    const guide = lessonGuide(his, BC5, BAND_1400);
    const reached = (...sans: string[]) => {
      const { reach, reachOnce } = guideSetup(his, BAND_1400, uciLine(...sans), guide)!;
      return { reach, reachOnce };
    };
    const other = ['Nf3', 'e5', 'e4', ...START.slice(3)];
    for (const order of [START, other]) {
      expect(reached(...order)).toEqual({ reach: 0.5, reachOnce: true });
      expect(reached(...order, 'd3')).toEqual({ reach: 1, reachOnce: undefined });
      expect(reached(...order, 'd3', 'Bc5')).toEqual({ reach: 1, reachOnce: undefined });
    }
    // Their only game went another way: a chance of 0, not none.
    const passed = personLesson(SHIPPED, games.slice(1));
    expect(guideSetup(passed, BAND_1400, uciLine(...START), guide)).toMatchObject({
      reach: 0,
      left: { games: 1 },
    });
  });
});

/** 1.f3 e5, where 2.g4 lets Black mate. */
const FOOLS = uciLine('f3', 'e5');

describe('guideOutline', () => {
  /** What a list row reads of `guide`, as an outline holds it. */
  const outline = ({ replies: _, enteringAt: __, cause, ...rest }: OpportunityGuide) => ({
    ...rest,
    cause: cause && {
      ...cause,
      reply: { move: cause.reply.move, share: cause.reply.share, answer: cause.reply.answer },
    },
  });
  /** Each set-up's outline in `bands` beside its guide's. */
  const both = (lesson: Lesson, bands: readonly (number | undefined)[]) =>
    bands.flatMap((band) =>
      lessonOpportunities(lesson, undefined, []).setups.map(({ key }) => {
        const guide = opportunityGuide(lesson, key, band);
        return [guideOutline(lesson, key, band), guide && outline(guide)] as const;
      }),
    );
  const expectAgree = (pairs: ReturnType<typeof both>) => {
    for (const [own, read] of pairs) expect<GuideOutline | undefined>(own).toEqual(read);
  };

  // The lesson with the most set-ups, in one band: a lesson's guides take a while to build.
  it("reads each of the Berlin's set-ups as its guide does", () => {
    const pairs = both(readShippedLesson('berlin'), [BERLIN_BAND]);
    expect(pairs.length).toBeGreaterThan(50);
    expectAgree(pairs);
  });

  it("reads a mate the board shows, past the importer's stop, as its guide does", () => {
    const pairs = both(STAFFORD, [undefined, BAND_1400]);
    expect(pairs.some(([own]) => own?.cause?.mates)).toBe(true);
    expectAgree(pairs);
  });

  // Lines that end on the board in every way, from a start with a quick mate, a queen
  // ending that mates or stalemates, and the opening: shares tie and go missing.
  it.each([
    ['the start', START_FEN, FOOLS],
    ['a queen ending', 'k7/8/2K5/8/8/8/8/1Q6 b - - 0 1', ['a8a7', 'b1b2']],
    ['an Italian', START_FEN, uciLine('e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5')],
  ])('reads random lines after %s as their guide does', (_, start, line) => {
    const random = seeded(line.length);
    const pos = parsePosition(start)!;
    for (const move of line) pos.play(parseUci(move)!);
    for (let tree = 0; tree < 100; tree++) {
      const lines = randomLines(pos, 3, random);
      expect<GuideOutline>(outlineOf(start, line, lines)).toEqual(
        outline(guideOf(start, line, lines)),
      );
    }
  });

  it('reads a stored win as no mate, though the answer mates on the board', () => {
    const lines: GuideLines = [
      { uci: uci('f3', 'e5', 'g4'), cost: 1, end: 'won', answer: uci('f3', 'e5', 'g4', 'Qh4#') },
    ];
    expect(outlineOf(START_FEN, FOOLS, lines).cause?.mates).toBe(false);
  });

  it('walks no replies under a reply the learner does not answer', () => {
    // 2.g4 d6 3.a3, which sets up 3...a6?, hung under 2.g4 with no answer to it.
    const d6 = uci('f3', 'e5', 'g4', 'd6');
    const a3 = uci('f3', 'e5', 'g4', 'd6', 'a3');
    const a6 = uci('f3', 'e5', 'g4', 'd6', 'a3', 'a6');
    const lines: GuideLines = [
      {
        uci: uci('f3', 'e5', 'g4'),
        cost: 1,
        then: [{ uci: d6, cost: 1, answer: a3, then: [{ uci: a6, cost: 2 }] }],
      },
    ];
    expect(outlineOf(START_FEN, FOOLS, lines).nested).toEqual([]);
    expect(guideOf(START_FEN, FOOLS, lines).nested).toEqual([]);
  });
});

/** The Berlin's middle band. */
const BERLIN_BAND = 2;

/** Numbers from 0 to 1, the same each run for one `seed` (mulberry32). */
function seeded(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Up to three of the replies at `pos`, each with random numbers, an answer and lines after it, `depth` deep. */
function randomLines(pos: Chess, depth: number, random: () => number): GuideLines {
  const pick = <T>(from: readonly T[]) => from[Math.floor(random() * from.length)];
  const moves = legalMoves(pos);
  return Array.from({ length: moves.length && Math.floor(random() * 4) }, () => {
    const uci = makeUci(pick(moves));
    const after = pos.clone();
    after.play(parseUci(uci)!);
    const answers = legalMoves(after);
    const answer = answers.length && random() < 0.75 ? makeUci(pick(answers)) : undefined;
    const answered = after.clone();
    if (answer) answered.play(parseUci(answer)!);
    return {
      uci,
      share: pick([undefined, 0.1, 0.3, 0.3, 0.5]),
      cost: random() < 0.4 ? pick([1, 2, 3]) : undefined,
      end: random() < 0.15 ? pick(['mate', 'won'] as const) : undefined,
      answer,
      then:
        answer && depth > 0 && random() < 0.6
          ? randomLines(answered, depth - 1, random)
          : undefined,
    };
  }).filter((line, i, all) => all.findIndex(({ uci }) => uci === line.uci) === i);
}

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
    expect(guide.nested).toEqual([be2.next]);
  });

  it('ends a line where no reply leads to a trap, else shows each reply, and every one at the set-up', () => {
    const at = (...sans: string[]) => uci(...BC5, ...sans);
    const guide = guideOf(START_FEN, line, [
      // 7.a3 shows beside 7.Bg5?, as an alternative on a trap's line.
      {
        uci: at('h3'),
        answer: at('h3', 'h6'),
        then: [{ uci: at('h3', 'h6', 'Bg5'), cost: 0.2 }, { uci: at('h3', 'h6', 'a3') }],
      },
      { uci: at('a3'), answer: at('a3', 'h6'), then: [{ uci: at('a3', 'h6', 'h3') }] },
      // A line that ends won leads somewhere too.
      {
        uci: at('Nc3'),
        answer: at('Nc3', 'h6'),
        then: [{ uci: at('Nc3', 'h6', 'Nd5'), end: 'won' }, { uci: at('Nc3', 'h6', 'a3') }],
      },
    ]);
    expect(
      guide.replies.map(({ move, replies }) => [move.san, replies.map(({ move }) => move.san)]),
    ).toEqual([
      ['h3', ['Bg5', 'a3']],
      ['a3', []],
      ['Nc3', ['Nd5', 'a3']],
    ]);
  });

  it('adds a best defence the walk never played, without lines', () => {
    const [, bg5] = walkedLines(walked!.lines);
    const lines = walkedLines({ replies: [] }, bg5.uci);
    expect(lines).toEqual([{ uci: bg5.uci, best: true }]);
  });
});

describe('trapOnce', () => {
  /** A reply their games play, `games` of `of`, that ends as `rest` says. */
  const reply = (games: number, of: number, rest: Partial<GuideLine> = {}): GuideLine => ({
    uci: 'c1g5',
    share: games / of,
    ofGames: of,
    ...rest,
  });
  const WON = { cost: 0.2, answer: 'f6e4', end: 'won' } as const;

  it('says whether every line that traps goes through a move a person played once', () => {
    expect(trapOnce([reply(1, 2, WON)])).toBe(true);
    expect(trapOnce([reply(2, 2, WON)])).toBe(false);
    // A band's half is of no one's games.
    expect(trapOnce([{ uci: 'c1g5', share: 0.5, ...WON }])).toBe(false);
    // Two mistakes, once each, are two games.
    expect(trapOnce([reply(1, 2, WON), reply(1, 2, WON)])).toBe(false);
    // Further down: by the way there, or by the mistake.
    const after = (way: GuideLine, trap: GuideLine) => trapOnce([{ ...way, then: [trap] }]);
    expect(after(reply(1, 2), { uci: 'c1g5', share: 0.4, ...WON })).toBe(true);
    expect(after(reply(2, 2), reply(1, 2, WON))).toBe(true);
    expect(after(reply(2, 2), reply(2, 2, WON))).toBe(false);
  });

  it('leaves out what traps nobody: a line that stays open, or that nobody plays', () => {
    const open = reply(2, 3, { cost: 0.3 });
    expect(trapOnce([open])).toBeUndefined();
    expect(trapOnce([reply(1, 3, WON), open, reply(0, 3, WON)])).toBe(true);
    expect(trapOnce([reply(1, 3, WON), reply(2, 3, { then: [open] })])).toBe(true);
  });
});

describe('guideRows', () => {
  it('lists "Get there", then every reply depth first', () => {
    const guide = lessonGuide(STAFFORD, BC5, BAND_1400);
    expect(guideRows(guide)).toEqual([undefined, ...rows(guide.replies)]);
  });
});

describe('guidePlace', () => {
  const guide = lessonGuide(SHIPPED, BC5, BAND_1400);
  const placeAfter = (...sans: string[]) => guidePlace(guide, lineKeys(uciLine(...BC5, ...sans)));
  const bg5 = reply(guide, 'Bg5');
  const bxd8 = bg5.replies.find(({ move }) => move.san === 'Bxd8')!;

  it("opens a row's branch once the board plays its answer, and the rows above it", () => {
    expect([...placeAfter().reached]).toEqual([]);
    expect([...placeAfter('Bg5').reached]).toEqual([]);
    expect([...placeAfter('Bg5', 'Nxe4').reached]).toEqual([bg5.id]);
    expect([...placeAfter('Bg5', 'Nxe4', 'Bxd8', bxd8.answer!.san).reached]).toEqual([
      bxd8.id,
      bg5.id,
    ]);
  });

  it('follows the board by position, so another move order opens the same rows', () => {
    // The guide plays 6.Be2 Ng4 7.O-O h5; the book, 6.Be2 h5 7.O-O Ng4.
    const be2 = reply(guide, 'Be2');
    const castles = be2.replies.find(({ move }) => move.san === 'O-O')!;
    expect(castles.answer?.san).toBe('h5');
    const place = placeAfter('Be2', 'h5', 'O-O', 'Ng4');
    expect([...place.reached]).toEqual([castles.id, be2.id]);
    expect([...place.playing]).toEqual([castles.id]);
  });

  it('marks the row being played from the opponent\'s move on, and "Get there" from the entering move\'s', () => {
    expect([...placeAfter('Bg5').playing]).toEqual([bg5.id]);
    expect([...placeAfter('Bg5', 'Nxe4').playing]).toEqual([bg5.id]);
    expect(guidePlace(guide, lineKeys(uciLine(...BC5.slice(0, -1)))).route).toBe(true);
    expect(placeAfter().route).toBe(true);
    expect(placeAfter('Bg5').route).toBe(false);
  });

  it("names each candidate's step in the trap: set-up, the replies' shares, costs and answers, the punishment", () => {
    const entering = uciLine(...BC5).at(-1)!;
    const before = guidePlace(guide, lineKeys(uciLine(...BC5.slice(0, -1))));
    expect(before.steps.get(entering)).toEqual({ kind: 'enters', to: guide.key });
    const replies = placeAfter().steps;
    expect(bg5.share).toBeGreaterThan(0);
    expect(replies.get(bg5.move.uci)).toEqual({
      kind: 'reply',
      among: guide.replies,
      cost: bg5.cost,
      mates: false,
      best: false,
      answer: bg5.answer,
    });
    expect(replies.get(reply(guide, 'Be2').move.uci)).toMatchObject({
      best: true,
      cost: undefined,
    });
    expect(placeAfter('Bg5').steps.get(bg5.answer!.uci)).toEqual({
      kind: 'answer',
      punishes: bg5.move,
      mates: false,
    });
    // 7.Bxd8 Bxf2+ mates.
    expect(placeAfter('Bg5', 'Nxe4').steps.get(bxd8.move.uci)).toMatchObject({ mates: true });
    expect(placeAfter('Bg5', 'Nxe4', 'Bxd8').steps.get(bxd8.answer!.uci)).toEqual({
      kind: 'answer',
      punishes: bxd8.move,
      mates: true,
    });
  });

  it('names no trap to enter or keep where a measure found none, but still what a mistake gives away', () => {
    const none = { ...guide, cause: undefined };
    const stepAfter = (...sans: string[]) => {
      const move = uciLine(...sans).at(-1)!;
      return [guide, none].map(
        (each) => guidePlace(each, lineKeys(uciLine(...sans.slice(0, -1)))).steps.get(move)?.kind,
      );
    };
    expect(stepAfter(...BC5)).toEqual(['enters', undefined]);
    expect(stepAfter(...BC5, 'Be2', reply(guide, 'Be2').answer!.san)).toEqual([
      'answer',
      undefined,
    ]);
    expect(stepAfter(...BC5, 'Bg5')).toEqual(['reply', 'reply']);
    expect(stepAfter(...BC5, 'Bg5', bg5.answer!.san)).toEqual(['answer', 'answer']);
  });

  it('keeps the first step the walk meets for a move, as where two rows reach the board', () => {
    // A second row that reaches the same position, its move no mistake there.
    const twice = { ...guide, replies: [bg5, { ...bg5, id: 'again', cost: undefined }] };
    const steps = guidePlace(twice, lineKeys(uciLine(...BC5))).steps;
    expect(steps.get(bg5.move.uci)).toMatchObject({ kind: 'reply', cost: bg5.cost });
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
      ideas: guide.idea!.ideas,
    });
  });

  it("carries the set-up's idea on a reply to it, answered or not", () => {
    // The board marks an answered mistake's trap instead where it can (`lessonDrawings`).
    expect(guideRowPreview(guide, bg5).ideas).toBe(guide.idea!.ideas);
    const quiet = guide.replies.find(({ cost }) => cost === undefined)!;
    expect(guideRowPreview(guide, quiet).ideas).toBe(guide.idea!.ideas);
    // A mistake without an answer has no trap to mark.
    const unanswered = lessonGuide(
      storingLines(SHIPPED, BC5, { moves: [{ uci: uci(...BC5, 'Be2'), cost: 0.3 }] }),
      BC5,
      BAND_1400,
    );
    expect(guideRowPreview(unanswered, unanswered.replies[0])).toMatchObject({
      mistake: true,
      answer: undefined,
      ideas: guide.idea!.ideas,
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
    // Its board no longer holds the set-up's pieces where the idea names them.
    expect(guideRowPreview(guide, deeper).ideas).toBeUndefined();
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

describe('withOdds', () => {
  const nc6 = START.slice(0, -2);
  const nxc6 = uci(...nc6, 'Nxc6');
  const stepsAt = (sans: readonly string[]) =>
    opportunitySteps(
      { lesson: SHIPPED, band: BAND_1400, guides: [] },
      lineKeys(uciLine(...sans)),
      undefined,
    );
  const aheadAt = (sans: readonly string[]) =>
    lessonOpportunities(SHIPPED, BAND_1400, uciLine(...sans)).ahead;

  it('puts what follows on each move that leads to a trap or sets one', () => {
    // After 3...Nc6, 4.Nxc6 leads to the traps past Black's one recapture.
    const steps = stepsAt(nc6);
    const step = withOdds(steps, aheadAt(nc6)).get(nxc6);
    expect(step).toEqual({ ...steps.get(nxc6), odds: expect.anything() });
    const odds = (step as Extract<TrapStep, { kind: 'leads' }>).odds!;
    expect(odds).toMatchObject({ next: '...dxc6', branches: [] });
    expect(odds.traps.map(({ name }) => name)).toContain('Pin that backfires');
    expect(odds.traps.reduce((sum, { chance }) => sum + chance, 0)).toBeCloseTo(odds.chance);
    // 5...Bc5 sets the trap.
    const entering = BC5.slice(0, -1);
    expect(withOdds(stepsAt(entering), aheadAt(entering)).get(uci(...BC5))).toEqual({
      kind: 'enters',
      to: keyAfter(...BC5),
      odds: expect.objectContaining({ chance: expect.any(Number) }),
    });
  });

  it('leaves a step the odds that a lesson before told of it', () => {
    const told = withOdds(stepsAt(nc6), aheadAt(nc6));
    const { traps, odds } = aheadAt(nc6);
    const other = new Map([[nxc6, { ...odds.get(nxc6)!, chance: 0.99 }]]);
    expect(withOdds(told, { traps, odds: other })).toEqual(told);
  });

  it("gives none without a band's counts, or on the way to a set-up off the lesson's guide", () => {
    const steps = stepsAt(nc6);
    expect(withOdds(steps, { traps: new Set(), odds: new Map() })).toBe(steps);
    const off = new Map([[nxc6, { kind: 'leads', to: 'elsewhere' } as const]]);
    expect(withOdds(off, aheadAt(nc6)).get(nxc6)).not.toHaveProperty('odds');
  });
});

describe('opportunitySteps', () => {
  /** The steps at the end of `sans` in the shipped Stafford, with `guides` saved or found and `opened` open. */
  const stepsAfter = (
    sans: string[],
    {
      lesson = SHIPPED,
      guides = [],
      cue,
      opened,
    }: Partial<Parameters<typeof opportunitySteps>[0]> & {
      cue?: Parameters<typeof opportunitySteps>[2];
      opened?: OpportunityGuide;
    } = {},
  ) => {
    const keys = lineKeys(uciLine(...sans));
    const sources = { lesson, band: BAND_1400, guides };
    const first = opened && guidePlace(opened, keys).steps;
    return opportunitySteps(
      opened ? sourcesBeside(sources, opened) : sources,
      keys,
      cue,
      first,
      opened,
    );
  };
  /** Off the Stafford's guide: 3...d6, where 4.Nxf7? Kxf7 gives a knight away. */
  const NXF7 = ['e4', 'e5', 'Nf3', 'Nf6', 'Nxe5', 'd6', 'Nxf7', 'Kxf7'];
  const found = guideOf(START_FEN, uciLine(...NXF7.slice(0, 6)), [
    { uci: uci(...NXF7.slice(0, 7)), share: 0.05, cost: 0.3, answer: uci(...NXF7) },
  ]);

  it("names no trap from the lesson's own set-up while an open guide found none in it", () => {
    const opened = { ...lessonGuide(SHIPPED, BC5, BAND_1400), cause: undefined };
    const steps = (...sans: string[]) => {
      const before = sans.slice(0, -1);
      const closed = stepsAfter(before).get(uci(...sans));
      return { closed, open: stepsAfter(before, { opened }).get(uci(...sans)) };
    };
    const bc5 = steps(...BC5);
    expect(bc5.closed).toEqual({ kind: 'enters', to: keyAfter(...BC5) });
    // It still leads on to the lesson's next marked mistake, 7.Bxd8 after 6.Bg5 Nxe4.
    expect(bc5.open).toMatchObject({ kind: 'leads', to: keyAfter(...BC5, 'Bg5', 'Nxe4') });
    const quiet = steps(...BC5, 'Be2', reply(opened, 'Be2').answer!.san);
    expect(quiet.closed).toMatchObject({ kind: 'answer', punishes: undefined });
    expect(quiet.open).toBeUndefined();
    const punishing = steps(...BC5, 'Bg5', 'Nxe4');
    expect(punishing.closed).toMatchObject({ kind: 'answer', punishes: { san: 'Bg5' } });
    expect(punishing.open).toEqual(punishing.closed);
  });

  it("drops another guide's quiet answer into a set-up the open guide found no trap in", () => {
    // The Stafford's own 5...Bc5 guide goes on through 6.Be2 Ng4, a set-up further down.
    const ng4 = [...BC5, 'Be2', 'Ng4'];
    const opened = guideOf(START_FEN, uciLine(...ng4), []);
    expect(opened.cause).toBeUndefined();
    const parent = lessonGuide(SHIPPED, BC5, BAND_1400);
    expect(parent.nested).toContain(opened.key);
    const at = (sans: string[], open?: OpportunityGuide, guides = [parent]) =>
      stepsAfter(sans.slice(0, -1), { guides, opened: open }).get(uci(...sans));
    expect(at(ng4)?.kind).toBe('answer');
    expect(at(ng4, opened)?.kind).not.toBe('answer');
    expect(at(ng4, opened, [])?.kind).not.toBe('answer');
    const punishing = [...BC5, 'Bg5', 'Nxe4'];
    expect(at(punishing)).toMatchObject({ punishes: { san: 'Bg5' } });
    expect(at(punishing, opened)).toEqual(at(punishing));
    // One into it that punishes a mistake stays.
    expect(at(punishing, guideOf(START_FEN, uciLine(...punishing), []))).toEqual(at(punishing));
  });

  it("answers from the tree of a lesson's set-up the line went through, with no guide opened", () => {
    const bg5 = [...BC5, 'Bg5'];
    expect(stepsAfter(bg5).get(uci(...bg5, 'Nxe4'))).toEqual({
      kind: 'answer',
      punishes: { uci: uci(...bg5), san: 'Bg5', ply: bg5.length },
      mates: false,
    });
  });

  it("enters and leads along the lesson's routes, then a saved or found set-up's", () => {
    const d3 = [...START, 'd3'];
    expect(stepsAfter(d3).get(uci(...d3, 'Bc5'))).toEqual({
      kind: 'enters',
      to: keyAfter(...d3, 'Bc5'),
    });
    // 3...d6 is no move of the lesson's: the found set-up's way in sets its trap.
    const nxe5 = NXF7.slice(0, 5);
    expect(stepsAfter(nxe5, { guides: [found] }).get(uci(...nxe5, 'd6'))).toEqual({
      kind: 'enters',
      to: found.key,
    });
    expect(stepsAfter(nxe5).has(uci(...nxe5, 'd6'))).toBe(false);
    // A farther set-up listed first, whose way goes through 3...d6, doesn't hide the nearer.
    const farther = [...NXF7.slice(0, 6), 'Nf3', 'Nxe4'];
    const later = guideOf(START_FEN, uciLine(...farther), [
      {
        uci: uci(...farther, 'Qe2'),
        cost: 0.3,
        answer: uci(...farther, 'Qe2', 'Qe7'),
      },
    ]);
    expect(stepsAfter(nxe5, { guides: [later, found] }).get(uci(...nxe5, 'd6'))).toEqual({
      kind: 'enters',
      to: found.key,
    });
    expect(stepsAfter(nxe5, { guides: [later] }).get(uci(...nxe5, 'd6'))).toMatchObject({
      kind: 'leads',
    });
    // A set-up measured to trap nothing is no trap to enter, opened, whatever its estimate says.
    const none = { ...found, replies: [], cause: undefined };
    expect(stepsAfter(nxe5, { guides: [none] }).has(uci(...nxe5, 'd6'))).toBe(false);
    for (const sans of [nxe5, NXF7.slice(0, 6)]) {
      const steps = stepsAfter(sans, { guides: [found], opened: none });
      expect([...steps.keys()]).not.toContain(uciLine(...NXF7)[sans.length]);
    }
    // A line that passes the position twice enters from its last pass.
    const around = ['e4', 'Nf6', 'Nf3', 'Ng8', 'Ng1', 'Nf6'];
    const repeated = guideOf(START_FEN, uciLine(...around), [
      { uci: uci(...around, 'Nc3'), share: 0.05, cost: 0.3, answer: uci(...around, 'Nc3', 'e5') },
    ]);
    expect(stepsAfter(['e4'], { guides: [repeated] }).get(uci('e4', 'Nf6'))).toEqual({
      kind: 'enters',
      to: repeated.key,
    });
    // Before it, where the lesson's route goes too, the lesson's names the move.
    const nf3 = NXF7.slice(0, 3);
    expect(stepsAfter(nf3, { guides: [found] }).get(uci(...nf3, 'Nf6'))).toEqual(
      stepsAfter(nf3).get(uci(...nf3, 'Nf6')),
    );
    // Past its set-up, the answer in its lines punishes the mistake.
    expect(stepsAfter(NXF7.slice(0, 7), { guides: [found] }).get(uci(...NXF7))).toMatchObject({
      kind: 'answer',
      punishes: { san: 'Nxf7' },
    });
  });

  it("steps the opponent's moves too: the way to a set-up, and its mistakes", () => {
    // The lesson's route: White's 4.Nxc6 leads to its nearest set-up.
    const nc6 = START.slice(0, -2);
    expect(stepsAfter(nc6).get(uci(...nc6, 'Nxc6'))).toEqual({
      kind: 'leads',
      to: keyAfter(...BC5),
      name: 'Pin that backfires',
    });
    // At the lesson's set-up, 6.Bg5 is a mistake 6...Nxe4 answers.
    expect(stepsAfter(BC5).get(uci(...BC5, 'Bg5'))).toMatchObject({
      kind: 'reply',
      cost: expect.any(Number),
      answer: { san: 'Nxe4' },
    });
    // A reply there that is no mistake isn't named as one.
    expect(stepsAfter(BC5).get(uci(...BC5, 'Be2'))?.kind).not.toBe('reply');
    // At a found set-up, the mistake it waits for.
    expect(stepsAfter(NXF7.slice(0, 6), { guides: [found] }).get(uci(...NXF7.slice(0, 7)))).toEqual(
      {
        kind: 'reply',
        among: [expect.objectContaining({ share: 0.05 })],
        cost: 0.3,
        mates: false,
        best: false,
        answer: expect.objectContaining({ san: 'Kxf7' }),
      },
    );
  });

  it("names a move on the opened guide's way for it first", () => {
    // 4.Nxc6 leads to the lesson's nearest set-up, unless a guide opened past it names it;
    // its set-up is off the lesson's guide, so no chance is counted.
    const nc6 = START.slice(0, -2);
    const opened = { ...found, line: uciLine(...BC5), name: 'Opened' };
    const keys = lineKeys(uciLine(...nc6));
    expect(
      opportunitySteps(
        { lesson: SHIPPED, band: BAND_1400, guides: [] },
        keys,
        undefined,
        new Map(),
        opened,
      ).get(uci(...nc6, 'Nxc6')),
    ).toEqual({ kind: 'leads', to: found.key, name: 'Opened' });
    // 5.d3 leaves Black the move that enters it.
    const dxc6 = BC5.slice(0, -2);
    expect(
      opportunitySteps(
        { lesson: SHIPPED, band: BAND_1400, guides: [] },
        lineKeys(uciLine(...dxc6)),
        undefined,
        new Map(),
        opened,
      ).get(uci(...dxc6, 'd3')),
    ).toEqual({ kind: 'leads', to: found.key, name: 'Opened', next: true });
  });

  it("answers the cue of a lesson's marked mistake that no set-up's tree holds", () => {
    // The Stafford without its set-ups: its marks are cues alone.
    const lesson = {
      ...SHIPPED,
      positions: Object.fromEntries(
        Object.entries(SHIPPED.positions).map(([key, { setup: _, ...entry }]) => [key, entry]),
      ),
    };
    const bg5 = [...BC5, 'Bg5'];
    const keys = lineKeys(uciLine(...bg5));
    const cue = {
      before: keys.at(-2)!,
      key: keys.at(-1)!,
      line: [uci(...bg5), uci(...bg5, 'Nxe4')],
      ply: bg5.length,
    };
    // Without the cue it only heads for the next mark.
    expect(stepsAfter(bg5, { lesson }).get(uci(...bg5, 'Nxe4'))?.kind).not.toBe('answer');
    expect(stepsAfter(bg5, { lesson, cue }).get(uci(...bg5, 'Nxe4'))).toMatchObject({
      kind: 'answer',
      punishes: { san: 'Bg5', ply: bg5.length },
    });
  });
});
