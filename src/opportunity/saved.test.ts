import { describe, expect, it } from '@jest/globals';
import { NED } from '@/profile/profile.fixture';

import { checkLesson } from '@/lesson/check';
import { thousandths } from '@/lesson/finds';
import { personCount } from '@/lesson/share';
import { keyAfter, readShippedLesson, uciLine } from '@/lesson/lesson.fixture';
import { mistakeLine } from '@/lesson/mistakes';
import { lessonOpportunities } from '@/lesson/opportunities';
import { guidePlace, guideRows } from '@/lesson/opportunityGuide';
import { lineKeys } from '@/lesson/select';

import type { LineEnd } from './lines';
import { at, START } from './opportunity.fixture';
import {
  bySource,
  estimatedSetup,
  ownSetups,
  parseSavedSetups,
  savedGuide,
  type SavedSetup,
  savedSetupsText,
  savedKey,
  savedOutline,
  withMeasure,
  withMeasured,
  withoutSaved,
  withSaved,
  withSavedSetups,
} from './saved';
import { measureSetup } from './setups';
import { known, OPENING } from './setups.fixture';
import type { Answers } from './walk';

const STAFFORD = readShippedLesson('stafford');

/** Off the Stafford's guide: 3...d6 4.Nxf7? Kxf7 5.d4 Nxe4, as Maia 1500 measured it. */
const NXF7 = uciLine('e4', 'e5', 'Nf3', 'Nf6', 'Nxe5', 'd6', 'Nxf7', 'Kxf7', 'd4', 'Nxe4');
const MAIA = { from: 'maia', rating: 1500 } as const;

/** 3...d6 saved as a version-1 find: the mistake, its punishment and Maia's numbers. */
const VERSION_1 = {
  line: NXF7.slice(0, 6),
  mistake: NXF7[6],
  replies: [NXF7[7]],
  payoff: NXF7.slice(8),
  cost: 0.3,
  source: MAIA,
  reach: 0.4,
  share: 0.05,
  gain: 0.5,
};

/** The same, as version 2 reads it: the set-up 3...d6 enters, its one mistake answered, not yet measured. */
const OFF_GUIDE: SavedSetup = {
  line: NXF7.slice(0, 6),
  source: MAIA,
  reach: 0.4,
  trapped: 0.05,
  gain: 0.5,
  lines: [{ uci: NXF7[6], share: 0.05, cost: 0.3, answer: NXF7[7] }],
  measured: false,
};

/** The same set-up, counted in lichess's 1400 band. */
const COUNTED: SavedSetup = { ...OFF_GUIDE, source: { from: 'lichess', band: 1400 }, gain: 1 };

const text = (version: number, ...setups: readonly object[]) =>
  JSON.stringify({ version, lessons: { stafford: setups } });

describe('parseSavedSetups', () => {
  it('reads back what savedSetupsText writes', () => {
    const measured: SavedSetup = {
      ...OFF_GUIDE,
      lines: [
        {
          ...OFF_GUIDE.lines[0],
          end: 'won',
          then: [{ uci: NXF7[8], share: 1, estimated: true, answer: NXF7[9] }],
        },
        { uci: uciLine('e4', 'e5', 'Nf3', 'Nf6', 'Nxe5', 'd6', 'Nf3')[6], share: 0.9, best: true },
      ],
      measured: true,
    };
    const saved = { stafford: [measured], slav: [OFF_GUIDE] };
    expect(parseSavedSetups(savedSetupsText(saved))).toEqual(saved);
  });

  it("reads back a set-up found in a person's games, with how many each share is of", () => {
    const found: SavedSetup = {
      ...OFF_GUIDE,
      source: NED,
      lines: [{ ...OFF_GUIDE.lines[0], share: 1, ofGames: 1 }],
    };
    expect(parseSavedSetups(savedSetupsText({ stafford: [found] }))).toEqual({ stafford: [found] });
    // Its guide's candidate rows count them too, with nobody played against.
    const { steps } = guidePlace(savedGuide(found), lineKeys(found.line));
    expect(steps.get(NXF7[6])).toMatchObject({ share: 1, ofGames: 1, sharedBy: NED });
  });

  it('reads a version-1 find as the set-up its line enters, to be measured again', () => {
    expect(parseSavedSetups(text(1, VERSION_1))).toEqual({ stafford: [OFF_GUIDE] });
  });

  it('reads a version-1 find saved before finds kept their gain, its gain from the score it kept', () => {
    const { gain: _gain, ...older } = { ...VERSION_1, score: 0.02 };
    const [read] = parseSavedSetups(text(1, older)).stafford;
    expect(read.gain).toBeCloseTo(0.02 / (0.4 * 0.05));
    // At most all the winning chances.
    expect(parseSavedSetups(text(1, { ...older, score: 0.5 })).stafford[0].gain).toBe(1);
    // Not where reach × share leaves nothing to divide by.
    expect(parseSavedSetups(text(1, { ...older, share: 0 }))).toEqual({});
  });

  it("drops a version-1 find missing a field, whose moves don't play, or with no move into a set-up", () => {
    const { gain: _gain, ...unscored } = VERSION_1;
    const illegal = { ...VERSION_1, mistake: 'e1e8' };
    const unknownRating = { ...VERSION_1, source: { from: 'maia', rating: 1550 } };
    const atStart = { ...VERSION_1, line: [], mistake: 'e2e4', replies: ['e7e5'], payoff: [] };
    expect(parseSavedSetups(text(1, unscored, illegal, unknownRating, atStart, VERSION_1))).toEqual(
      { stafford: [OFF_GUIDE] },
    );
  });

  it("drops a set-up whose lines don't play, or hold no mistake, and keeps the rest", () => {
    const illegal = { ...OFF_GUIDE, lines: [{ ...OFF_GUIDE.lines[0], answer: 'e1e8' }] };
    const deepIllegal = {
      ...OFF_GUIDE,
      lines: [{ ...OFF_GUIDE.lines[0], then: [{ uci: 'a1a8' }] }],
    };
    const noMistake = { ...OFF_GUIDE, lines: [{ uci: NXF7[6], share: 0.05 }] };
    const unmarked = { ...OFF_GUIDE, measured: 'yes' };
    const misread = { ...OFF_GUIDE, lines: [{ ...OFF_GUIDE.lines[0], estimated: 'yes' }] };
    const damaged = [illegal, deepIllegal, noMistake, unmarked, misread];
    expect(parseSavedSetups(text(2, ...damaged, OFF_GUIDE))).toEqual({ stafford: [OFF_GUIDE] });
  });

  it('joins version-1 finds at one set-up under the first source, without mixing sources', () => {
    const nc4 = { ...VERSION_1, mistake: 'e5c4', replies: ['f6e4'], payoff: [], share: 0.1 };
    const lichess = {
      ...nc4,
      mistake: 'e5g4',
      replies: ['f6g4'],
      source: { from: 'lichess', band: 1400 },
    };
    const [joined, ...rest] = parseSavedSetups(
      text(1, VERSION_1, nc4, lichess, VERSION_1),
    ).stafford;
    expect(rest).toEqual([]);
    expect(joined).toMatchObject({ source: MAIA, measured: false });
    expect(joined.lines).toEqual([
      ...OFF_GUIDE.lines,
      { uci: 'e5c4', share: 0.1, cost: 0.3, answer: 'f6e4' },
      // Lichess's share isn't Maia's: its mistake joins without it.
      { uci: 'e5g4', cost: 0.3, answer: 'f6g4' },
    ]);
    // Trapped adds Maia's shares alone: 0.05 from the first save, 0.1 from e5c4.
    expect(joined.trapped).toBeCloseTo(0.15);
  });

  it("drops a set-up counting a person's games as no count could, and keeps the rest", () => {
    const [mistake] = OFF_GUIDE.lines;
    const counted = (line: object) => ({
      ...OFF_GUIDE,
      source: NED,
      lines: [{ ...mistake, ...line }],
    });
    const ofNone = counted({ ofGames: 0 });
    const ofPart = counted({ ofGames: 2.5 });
    const shareless = counted({ ofGames: 4, share: undefined });
    const guessed = counted({ ofGames: 4, estimated: true });
    const over = counted({ ofGames: 4, share: 1.25 });
    const once = counted({ ofGames: 4, share: 0.25 });
    expect(parseSavedSetups(text(2, ofNone, ofPart, shareless, guessed, over, once))).toEqual({
      stafford: [once],
    });
  });

  it("drops a set-up that counts a person's games under another source", () => {
    const once = { ...OFF_GUIDE.lines[0], ofGames: 4, share: 0.25 };
    const theirs = [
      { lines: [once] },
      { lines: [{ ...OFF_GUIDE.lines[0], then: [{ ...once, uci: NXF7[8], answer: NXF7[9] }] }] },
      { reachOnce: true },
      { trappedOnce: true },
    ].map((damaged) => ({ ...OFF_GUIDE, ...damaged }));
    expect(parseSavedSetups(text(2, ...theirs, OFF_GUIDE))).toEqual({ stafford: [OFF_GUIDE] });
    const ofNed = theirs.map((setup) => ({ ...setup, source: NED }));
    expect(parseSavedSetups(text(2, ...ofNed))).toEqual({ stafford: ofNed });
  });

  it('reads another version, or damaged text, as none', () => {
    expect(parseSavedSetups(text(3, OFF_GUIDE))).toEqual({});
    expect(parseSavedSetups(JSON.stringify({ stafford: [OFF_GUIDE] }))).toEqual({});
    expect(parseSavedSetups('{"version":2,')).toEqual({});
    expect(parseSavedSetups('')).toEqual({});
  });
});

describe('withSaved, withoutSaved and withMeasured', () => {
  it('keeps one set-up per position, and forgets it again', () => {
    const once = withSaved({}, 'stafford', OFF_GUIDE);
    const again = withSaved(once, 'stafford', COUNTED);
    expect(again).toEqual({ stafford: [COUNTED] });
    expect(withoutSaved(again, 'stafford', savedKey(OFF_GUIDE))).toEqual({});
    expect(withoutSaved(again, 'slav', savedKey(OFF_GUIDE))).toEqual(again);
  });

  it('puts a measure only in place of the same unmeasured set-up from the same source', () => {
    const saved = withSaved({}, 'stafford', OFF_GUIDE);
    const measured = { ...OFF_GUIDE, gain: 0.7, measured: true };
    expect(withMeasured(saved, 'stafford', measured)).toEqual({ stafford: [measured] });
    // Forgotten meanwhile, saved again from another source, or measured already: kept as it is.
    expect(withMeasured({}, 'stafford', measured)).toEqual({});
    expect(withMeasured(saved, 'stafford', { ...measured, source: COUNTED.source })).toBe(saved);
    const twice = withMeasured(saved, 'stafford', measured);
    expect(withMeasured(twice, 'stafford', { ...measured, gain: 0.1 })).toBe(twice);
  });
});

describe('savedGuide', () => {
  it("credits each share to the set-up's source, or to the Maia that estimated it, at any depth", () => {
    const deeper = (estimated?: true): SavedSetup => ({
      ...COUNTED,
      lines: [
        {
          ...COUNTED.lines[0],
          then: [{ uci: NXF7[8], share: 1, estimated, cost: 0.2, answer: NXF7[9] }],
        },
      ],
    });
    const credited = (setup: SavedSetup) =>
      guideRows(savedGuide(setup)).flatMap((row) => row?.sharedBy ?? []);
    expect(credited(deeper())).toEqual([COUNTED.source, COUNTED.source]);
    expect(credited(deeper(true))).toEqual([COUNTED.source, MAIA]);
    expect(credited({ ...deeper(true), source: MAIA })).toEqual([MAIA, MAIA]);
  });
});

describe('estimatedSetup and withMeasure', () => {
  const line = at(`${OPENING} d3 Bc5`).line;
  // A measure opens just before the entering move.
  const from = line.slice(0, -1);
  const measure = measureSetup({ start: START, line, side: 'black', answers: known });
  const { setup } = measure;

  it("keeps an estimate's likely mistakes from where it ran, then its measure's lines and numbers", () => {
    const seed = estimatedSetup(from, { ...setup!, reach: 0.6 }, MAIA);
    expect(seed.line).toEqual(line);
    expect(seed.lines).toEqual([
      { uci: setup!.mistakes[0].uci, share: 0.3, cost: expect.any(Number) },
    ]);
    expect(seed.measured).toBe(false);
    // While it runs: its lines as far as they go, its numbers the estimate's.
    const walking = withMeasure(seed, { walked: measure.walked, whole: false });
    expect(walking).toMatchObject({ reach: 0.6, trapped: seed.trapped, measured: false });
    expect(walking.lines.length).toBeGreaterThan(seed.lines.length);
    // The walk's lines to a thousandth, as a whole measure's: what a save mid-measure keeps.
    const rounded = (n?: number) => n === undefined || thousandths(n) === n;
    expect(walking.lines.every(({ share, cost }) => rounded(share) && rounded(cost))).toBe(true);
    const measured = withMeasure(seed, measure);
    expect(measured).toMatchObject({ reach: 0.6, trapped: 0.3, measured: true });
    // 6.Be2, the best defence, the walk plays too.
    expect(measured.lines.find(({ best }) => best)?.uci).toBe(
      at(`${OPENING} d3 Bc5 Be2`).line.at(-1),
    );
    const pending = { end: { kind: 'pending' } } as const;
    expect(withMeasure(measured, { walked: { lines: pending }, whole: false })).toBe(measured);
    expect(withMeasure(seed, { whole: false })).toBe(seed);
    expect(withMeasure(seed, { walked: { lines: pending }, whole: false })).toBe(seed);
    // Its best defence searched, its mistakes not yet judged: the seed's mistakes stay.
    const defence = at(`${OPENING} d3 Bc5 Be2`).line.at(-1)!;
    expect(withMeasure(seed, { walked: { lines: pending, defence }, whole: false })).toBe(seed);
  });

  it('keeps that how often a person gets there rests on one of their games', () => {
    const once = estimatedSetup(from, { ...setup!, reachOnce: true }, NED);
    const kept = (saved: SavedSetup) =>
      parseSavedSetups(savedSetupsText({ stafford: [saved] })).stafford?.[0].reachOnce;
    expect([once, withMeasure(once, measure)].map(kept)).toEqual([true, true]);
    expect(kept(estimatedSetup(from, setup!, NED))).toBeUndefined();
  });

  it('says whether its trap rests on a move a person played once, measured or not', () => {
    const [bg5] = setup!.mistakes;
    /** 6.Bg5 and 6.h3 as played in this many of their 3 games. */
    const mistakes = (...games: number[]) =>
      games.map((n, i) => ({ ...bg5, uci: ['c1g5', 'h2h3'][i], share: n / 3, ofGames: 3 }));
    const estimate = (...games: number[]) =>
      estimatedSetup(from, { ...setup!, mistakes: mistakes(...games) }, NED);
    /** `seed` with a measure's lines after both mistakes, which end this way. */
    const walk = (seed: SavedSetup, games: number[], ends: LineEnd[], whole = true) => {
      const replies = mistakes(...games).map((mistake, i) => ({
        ...mistake,
        weight: 1,
        then: { uci: 'f6e4', end: ends[i] },
      }));
      return withMeasure(seed, { setup, walked: { lines: { replies } }, whole });
    };
    const once = (saved: SavedSetup) => {
      const says = savedOutline(saved).once;
      expect(savedGuide(saved).once).toBe(says);
      // The device keeps it.
      const [read] = parseSavedSetups(savedSetupsText({ stafford: [saved] })).stafford;
      expect(savedOutline(read).once).toBe(says);
      return says;
    };
    expect(once(estimate(1))).toBe(true);
    expect(once(estimate(2))).toBeUndefined();
    expect(once(estimate(1, 1))).toBeUndefined();

    const [won, open, pending]: LineEnd[] = [
      { kind: 'won', score: 0.9 },
      { kind: 'open' },
      { kind: 'pending' },
    ];
    // The full searches find 6.h3 a mistake too: until they are done, Trapped is the estimate's.
    const walking = walk(estimate(1), [1, 2], [won, pending], false);
    expect(walking.lines).toHaveLength(2);
    expect([walking.trapped, once(walking)]).toEqual([estimate(1).trapped, true]);
    expect(once(walk(walking, [1, 2], [won, won]))).toBeUndefined();
    // A line that stays open traps nobody.
    expect(once(walk(estimate(1, 2), [1, 2], [won, open]))).toBe(true);
    expect(once(walk(estimate(1, 2), [1, 2], [won, pending], false))).toBeUndefined();
  });

  it("keeps the count behind a person's share", () => {
    const [mistake] = setup!.mistakes;
    const once = { ...mistake, share: 1 / 1600, ofGames: 1600 };
    const { lines } = estimatedSetup(from, { ...setup!, reach: 0.6, mistakes: [once] }, NED);
    expect(personCount(lines[0])).toEqual({ games: 1, of: 1600 });
    const lineOnce = { ...once, weight: 1, then: { end: { kind: 'won', score: 0.9 } } } as const;
    const walked = { lines: { replies: [lineOnce] } };
    const seed = estimatedSetup(from, setup!, NED);
    for (const whole of [false, true]) {
      const measured = withMeasure(seed, { walked, whole });
      expect(personCount(measured.lines[0])).toEqual({ games: 1, of: 1600 });
      const [reply] = savedGuide(measured).replies;
      expect([personCount(reply), reply.sharedBy]).toEqual([{ games: 1, of: 1600 }, NED]);
    }
  });

  it("keeps which shares Maia estimated, in the estimate's mistakes and the measure's lines", () => {
    // As lichess's counts found it, with every reply too rare to count.
    const thin: Answers = {
      ...known,
      replies: (spot) => known.replies(spot) && { shares: {}, games: 0, thin: true },
      estimate: (spot) => {
        const counted = known.replies(spot);
        return counted && { shares: counted.shares };
      },
    };
    const found = measureSetup({ start: START, line, side: 'black', answers: thin });
    const seed = estimatedSetup(from, found.setup!, COUNTED.source);
    const credited = (saved: SavedSetup) =>
      new Set(guideRows(savedGuide(saved)).flatMap((row) => row?.sharedBy?.from ?? []));
    expect(credited(seed)).toEqual(new Set(['maia']));
    expect(credited(withMeasure(seed, found))).toEqual(new Set(['maia']));
    const counted = estimatedSetup(from, setup!, COUNTED.source);
    expect(credited(withMeasure(counted, measure))).toEqual(new Set(['lichess']));
  });

  it('is measured where the measure finds no set-up: trapping nothing, or with no mistake', () => {
    const seed = estimatedSetup(from, { ...setup!, reach: 0.6 }, MAIA);
    const none = { reach: 0.6, trapped: 0, gain: 0, measured: true };
    // Its mistakes hold, but its lines trap nothing (`setupTrapped`): they stay.
    const { lines } = withMeasure(seed, measure);
    const trapless = withMeasure(seed, { walked: measure.walked, whole: true });
    expect(trapless).toEqual({ ...seed, ...none, lines });
    // Its guide lists the replies, none the cause of a trap.
    expect(savedGuide(trapless).replies).toEqual(savedGuide(withMeasure(seed, measure)).replies);
    expect(savedGuide(trapless).cause).toBeUndefined();
    expect(savedOutline(trapless).cause).toBeUndefined();
    // The full searches find no mistake where the estimate did: 5...Be7's one reply gives nothing away.
    const be7 = at(`${OPENING} d3 Be7`).line;
    const refuted = measureSetup({ start: START, line: be7, side: 'black', answers: known });
    expect(refuted).toEqual({ whole: true, requests: [] });
    const kept = withMeasure(seed, refuted);
    expect(kept).toEqual({ ...seed, ...none, lines: [] });
    // Beside it, a save that still counts a trap or a gain without the mistake that springs it is damaged.
    const damaged = { ...OFF_GUIDE, measured: true, lines: [] };
    expect(parseSavedSetups(text(2, kept, damaged, { ...damaged, trapped: 0 }))).toEqual({
      stafford: [kept],
    });
    expect(savedGuide(kept)).toMatchObject({ replies: [], cause: undefined });
  });
});

describe('ownSetups', () => {
  it('has a set-up both saved and found once, as saved', () => {
    const other: SavedSetup = { ...OFF_GUIDE, line: OFF_GUIDE.line.slice(0, 4) };
    expect([...ownSetups([COUNTED], [OFF_GUIDE, other]).values()]).toEqual([
      { from: 'saved', setup: COUNTED },
      { from: 'found', setup: other },
    ]);
  });
});

describe('bySource', () => {
  it("groups lichess's bands first, then Maia's, each best first", () => {
    const other = { ...OFF_GUIDE, line: uciLine('e4', 'e5', 'Nf3', 'd6') };
    const better = { ...other, gain: 0.9 };
    expect(bySource([OFF_GUIDE, COUNTED, better])).toEqual([
      { source: COUNTED.source, setups: [COUNTED] },
      { source: OFF_GUIDE.source, setups: [better, OFF_GUIDE] },
    ]);
  });
});

describe('withSavedSetups', () => {
  it('is the lesson itself with none, or with mistakes not yet answered', () => {
    expect(withSavedSetups(STAFFORD, [])).toBe(STAFFORD);
    const { answer: _, ...unanswered } = OFF_GUIDE.lines[0];
    expect(withSavedSetups(STAFFORD, [{ ...OFF_GUIDE, lines: [unanswered] }])).toBe(STAFFORD);
  });

  it("marks a set-up's answered mistakes off the guide, its line ending at the answer", () => {
    const lesson = withSavedSetups(STAFFORD, [OFF_GUIDE]);
    const d6 = lesson.positions[keyAfter('e4', 'e5', 'Nf3', 'Nf6', 'Nxe5')].moves.find(
      ({ uci }) => uci === NXF7[5],
    );
    expect(d6).toEqual({ uci: NXF7[5] });
    const mark = lesson.positions[savedKey(OFF_GUIDE)].moves.find(({ uci }) => uci === NXF7[6])!;
    // The cost alone: a source's numbers never rank beside the lesson's counted ones.
    expect(mark.mistake).toEqual({ cost: 0.3 });
    expect(mistakeLine(lesson, savedKey(OFF_GUIDE), mark)).toEqual(NXF7.slice(6, 8));
    expect(checkLesson(lesson)).toEqual([]);
  });

  it("leaves a mistake the lesson already marks to the lesson's own mark", () => {
    const [first] = lessonOpportunities(STAFFORD, 2, []).setups;
    const { move, reply } = first.cues[0];
    const marked = {
      ...OFF_GUIDE,
      line: first.line,
      lines: [{ uci: move.uci, cost: 0.3, answer: reply! }],
    };
    expect(withSavedSetups(STAFFORD, [marked])).toBe(STAFFORD);
  });
});
