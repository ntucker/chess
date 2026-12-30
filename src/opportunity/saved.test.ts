import { describe, expect, it } from '@jest/globals';
import { NED } from '@/profile/profile.fixture';

import { checkLesson } from '@/lesson/check';
import { thousandths } from '@/lesson/finds';
import { endedAt, gameGuides, goesOnIn, guideAlone, guidesAt, lessonsAt } from '@/lesson/guides';
import { personCount } from '@/lesson/share';
import { keyAfter, readShippedLesson, readShippedShared, uciLine } from '@/lesson/lesson.fixture';
import { mistakeLine } from '@/lesson/mistakes';
import { lessonOpportunities } from '@/lesson/opportunities';
import { opportunityRows } from '@/lesson/opportunityList';
import { guidePath } from '@/lesson/openings';
import { guidePlace, guideRows } from '@/lesson/opportunityGuide';
import { entryWithMoves, lineKeys } from '@/lesson/select';

import { LESSON_INDEX } from '@/resources/lesson';

import { at, START } from './opportunity.fixture';
import {
  bySource,
  estimatedSetup,
  MEASURE_REVISION,
  needsMeasure,
  ownSetups,
  parseSavedSetups,
  playedGuides,
  savedGuide,
  type SavedSetup,
  savedSetupsText,
  savedKey,
  savedOutline,
  sourceId,
  sourceShares,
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
    expect(steps.get(NXF7[6])).toMatchObject({
      among: [{ share: 1, ofGames: 1, sharedBy: NED }],
    });
  });

  it('reads a measure of no revision as one to do again, unless its lines hold no mistake', () => {
    const measured = { ...OFF_GUIDE, trapped: 0.33, measured: true };
    // Its lines won too little to count as a trap, which leaving repeated ones out can change.
    const cleared = { ...measured, trapped: 0, gain: 0 };
    const noMistake = { ...cleared, lines: [] };
    const current = { ...measured, revision: MEASURE_REVISION };
    const saved = [measured, cleared, OFF_GUIDE, noMistake, current];
    const read = parseSavedSetups(text(2, ...saved));
    expect(read).toEqual({ stafford: saved });
    expect(read.stafford.map(needsMeasure)).toEqual([true, true, true, false, false]);
  });

  it('reads every save back once a tab of the version before revisions saved among them', () => {
    const measured = { ...OFF_GUIDE, measured: true, revision: MEASURE_REVISION };
    const written = JSON.parse(savedSetupsText({ stafford: [measured] }));
    // Such a tab takes any version but 2 for no saves, and drops the fields it doesn't know.
    expect(written.version).toBe(2);
    expect(written.lessons.stafford[0].revision).toBe(MEASURE_REVISION);
    delete written.lessons.stafford[0].revision;
    written.lessons.slav = [OFF_GUIDE];
    const read = parseSavedSetups(JSON.stringify(written));
    expect(read).toEqual({ stafford: [{ ...measured, revision: undefined }], slav: [OFF_GUIDE] });
    expect(needsMeasure(read.stafford[0])).toBe(true);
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
    expect(parseSavedSetups(text(4, OFF_GUIDE))).toEqual({});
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
    expect(withoutSaved(again, savedKey(OFF_GUIDE))).toEqual({});
    expect(withoutSaved(again, 'elsewhere')).toEqual(again);
  });

  it('forgets a set-up in each lesson that has it', () => {
    const both = withSaved(withSaved({}, 'stafford', OFF_GUIDE), 'slav', COUNTED);
    expect(withoutSaved(both, savedKey(OFF_GUIDE))).toEqual({});
  });

  it('puts a measure only in place of the same set-up from the same source that needs one', () => {
    const saved = withSaved({}, 'stafford', OFF_GUIDE);
    const measured = { ...OFF_GUIDE, gain: 0.7, measured: true, revision: MEASURE_REVISION };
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

  it('keeps an outdated measure whole until a new one is, which takes its place', () => {
    const measured = withMeasure(estimatedSetup(from, setup!, MAIA), measure);
    const outdated = { ...measured, trapped: 0.8, revision: undefined };
    expect(withMeasure(outdated, { walked: measure.walked, whole: false })).toBe(outdated);
    const again = withMeasure(outdated, measure);
    expect(again).toEqual(measured);
    expect(withMeasured({ stafford: [outdated] }, 'stafford', again)).toEqual({
      stafford: [measured],
    });
  });

  it('keeps that how often a person gets there rests on one of their games', () => {
    const once = estimatedSetup(from, { ...setup!, reachOnce: true }, NED);
    const kept = (saved: SavedSetup) =>
      parseSavedSetups(savedSetupsText({ stafford: [saved] })).stafford?.[0].reachOnce;
    expect([once, withMeasure(once, measure)].map(kept)).toEqual([true, true]);
    expect(kept(estimatedSetup(from, setup!, NED))).toBeUndefined();
  });

  it("says whether its trap rests on one of a person's games, as its number does", () => {
    const [bg5] = setup!.mistakes;
    const played = (n: number) => ({ ...bg5, share: n / 3, ofGames: 3 });
    /** A set-up's Trapped, its Gain and the mark its guide and row have, also once the device kept it. */
    const says = (saved: SavedSetup) => {
      const [read] = parseSavedSetups(savedSetupsText({ stafford: [saved] })).stafford;
      const all = [saved, read].map((each) => [
        each.trapped,
        each.gain,
        savedOutline(each).once,
        savedGuide(each).once,
      ]);
      expect(all[1]).toEqual(all[0]);
      expect(all[0][2]).toBe(all[0][3]);
      return all[0].slice(0, 3);
    };
    const [once, twice] = [
      { ...setup!, trapped: 0.333, trappedOnce: true as const, gain: 0.4, mistakes: [played(1)] },
      { ...setup!, trapped: 0.667, gain: 0.5 },
    ];
    // The full searches find 6.h3 a mistake too: until they are done, Trapped is the estimate's.
    const reply = { ...bg5, weight: 0.5, then: { end: { kind: 'won', score: 0.9 } } } as const;
    const walked = { lines: { replies: [reply, { ...reply, uci: 'h2h3' }] } };
    const seed = estimatedSetup(from, once, NED);
    const walking = withMeasure(seed, { walked, whole: false });
    expect(walking.lines).toHaveLength(2);
    expect([seed, walking].map(says)).toEqual([
      [0.333, 0.4, true],
      [0.333, 0.4, true],
    ]);
    expect(says(withMeasure(walking, { setup: twice, walked, whole: true }))).toEqual([
      0.667,
      0.5,
      undefined,
    ]);
    const other = estimatedSetup(from, twice, NED);
    expect(says(other)).toEqual([0.667, 0.5, undefined]);
    expect(says(withMeasure(other, { setup: once, walked, whole: true }))).toEqual([
      0.333,
      0.4,
      true,
    ]);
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
    const none = {
      reach: 0.6,
      trapped: 0,
      gain: 0,
      measured: true,
      revision: MEASURE_REVISION,
    };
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
    const lesson = { id: 'stafford', title: 'Stafford Gambit' };
    const own = ownSetups([{ lesson, setups: [COUNTED] }], { lesson, setups: [OFF_GUIDE, other] });
    expect([...own.values()]).toEqual([
      { from: 'saved', lesson, setup: COUNTED },
      { from: 'found', lesson, setup: other },
    ]);
  });

  it('has a set-up saved in several lessons once, as the first has it', () => {
    const [first, second] = ['italian', 'evans-gambit'].map((id) => ({ id, title: id }));
    const own = ownSetups([
      { lesson: first, setups: [] },
      { lesson: second, setups: [COUNTED] },
      { lesson: first, setups: [OFF_GUIDE] },
    ]);
    expect([...own.values()]).toEqual([{ from: 'saved', lesson: second, setup: COUNTED }]);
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

describe('sourceShares', () => {
  it('tells apart two saves of one person with different accounts', () => {
    const joined = (name: string) => ({ ...NED, also: [{ site: 'chess.com', name }] }) as const;
    expect(sourceShares(NED)).toContain('in their own games on lichess.');
    expect(sourceShares(joined('ned_k'))).toContain('on lichess (Ned) and chess.com (ned_k).');
    expect(sourceShares(joined('ned2'))).toContain('on lichess (Ned) and chess.com (ned2).');
    const atRapid = { ...NED, speed: 'rapid' } as const;
    expect(new Set([NED, atRapid, joined('ned_k'), joined('ned2')].map(sourceId)).size).toBe(4);
    expect(sourceShares(atRapid)).toContain('in their own rapid games on lichess');
  });
});

describe('playedGuides', () => {
  it('gives each guide the same lesson as before, with the set-ups saved in it', () => {
    const vienna = readShippedLesson('vienna-gambit');
    const line = uciLine('e4', 'e5', 'Nc3');
    const saved = [OFF_GUIDE];
    const played = (moves: string[]) =>
      playedGuides(guideAlone(vienna, moves), (id) => (id === vienna.id ? saved : []));
    const { lessons } = played(line);
    expect(lessons[vienna.id]).not.toBe(vienna);
    // Another move of the game leaves what is worked out of the lesson as it was.
    expect(played([...line, 'g8f6']).lessons[vienna.id]).toBe(lessons[vienna.id]);
    expect(playedGuides(guideAlone(vienna, line), () => []).lessons[vienna.id]).toBe(vienna);
  });

  /** The guides White's game of `sans` goes through, with `saved` in the first of `ids`, all of whose lessons have `loaded` unless told. */
  const throughWith = (
    saved: SavedSetup,
    ids: readonly string[],
    sans: readonly string[],
    loaded = ids,
  ) => {
    const line = uciLine(...sans);
    const guides = gameGuides(
      LESSON_INDEX,
      guidePath(LESSON_INDEX, 'white', line),
      loaded.map(readShippedLesson),
      readShippedShared('white'),
    );
    const played = playedGuides(guides, (id) => (id === ids[0] ? [saved] : []));
    return { played, ended: endedAt(played, line, line.length) };
  };

  it("has the guides that saves bring in the index's order, whichever loaded first", () => {
    const line = uciLine('d4', 'Nf6', 'Bf4');
    const saved = {
      ...OFF_GUIDE,
      line: uciLine('d4', 'Nf6', 'Bf4', 'd5', 'a3'),
      lines: [{ uci: 'a7a6', share: 0.05, cost: 0.3, answer: 'a3a4' }],
    };
    const ids = ['queens-gambit', 'blackmar-diemer'];
    const setups = [saved];
    const path = guidePath(LESSON_INDEX, 'white', line);
    const guidesOf = (loaded: readonly string[]) => {
      const guides = gameGuides(LESSON_INDEX, path, loaded.map(readShippedLesson));
      const played = playedGuides(guides, (id) => (ids.includes(id) ? setups : []));
      return played.path.steps[line.length].guides;
    };
    expect(guidesOf(ids).slice(-2)).toEqual(ids);
    expect(guidesOf([...ids].reverse())).toEqual(guidesOf(ids));
    // A move before, where the Blackmar-Diemer's own guide is.
    const before = playedGuides(gameGuides(LESSON_INDEX, path), (id) =>
      ids.includes(id) ? setups : [],
    );
    expect(before.path.steps[2].guides.filter((id) => ids.includes(id))).toEqual(ids);
  });

  it('has a set-up saved in two guides as the first in the index has it, by whichever order of moves', () => {
    const save = (trapped: number, ...sans: string[]): SavedSetup => ({
      ...OFF_GUIDE,
      line: uciLine(...sans, 'a3'),
      lines: [{ uci: 'h7h6', share: trapped, cost: 0.3, answer: 'a3a4' }],
      trapped,
    });
    const saves: Record<string, readonly SavedSetup[]> = {
      'vienna-gambit': [save(0.2, 'e4', 'e5', 'Nc3', 'Nc6', 'Nf3', 'Nf6', 'Bc4', 'a6')],
      'bc4-system': [save(0.6, 'e4', 'e5', 'Bc4', 'Nf6', 'Nf3', 'a6', 'Nc3', 'Nc6')],
    };
    const [italian, ...others] = ['italian', ...Object.keys(saves)].map(readShippedLesson);
    for (const [second, third] of [
      ['Nf6', 'Nc6'],
      ['Nc6', 'Nf6'],
    ]) {
      const line = uciLine('e4', 'e5', 'Nf3', second, 'Bc4', third, 'Nc3', 'a6');
      const path = guidePath(LESSON_INDEX, 'white', line);
      const shipped = gameGuides(LESSON_INDEX, path, [italian, ...others]);
      const both = { shipped, played: playedGuides(shipped, (id) => saves[id] ?? []) };
      const lessons = lessonsAt(both, line.length, italian);
      const { saved } = opportunityRows(
        [],
        lessons.map((lesson) => ({ lesson, setups: saves[lesson.id] ?? [] })),
        { lesson: italian, setups: [] },
        lessons.map(({ id }) => id),
      );
      expect(saved.flatMap(({ rows }) => rows)).toMatchObject([
        { guide: { id: 'bc4-system' }, own: { setup: { trapped: 0.6 } } },
      ]);
    }
  });

  it('goes through a guide past its lines where a set-up saved in it goes on', () => {
    // The Boden-Kieseritzky ends with 3...Nc6, where the Italian goes on.
    const shared = ['e4', 'e5', 'Nf3', 'Nf6', 'Bc4', 'Nc6', 'Ng5'];
    const saved = {
      ...OFF_GUIDE,
      line: uciLine(...shared),
      lines: [{ uci: 'h7h6', share: 0.05, cost: 0.3, answer: 'g5f7' }],
    };
    const ids = ['boden-kieseritzky', 'italian'];
    // 3...Nc6 no longer ends its line, as the set-up goes on there: 4.Ng5 does, and so does the
    // set-up's answer.
    const { played: before, ended } = throughWith(saved, ids, shared.slice(0, 6));
    expect(ended).toEqual([]);
    const { key } = before.path.steps[6];
    expect(goesOnIn(gameGuides(LESSON_INDEX, before.path), 5, key, ids[0])).toBe('Italian Game');
    expect(goesOnIn(before, 5, key, ids[0])).toBeUndefined();
    expect(throughWith(saved, ids, shared).ended).toEqual(['boden-kieseritzky']);
    expect(throughWith(saved, ids, [...shared, 'h6', 'Nxf7']).ended).toEqual(['boden-kieseritzky']);
    // The guides with moves there, and the ends, before that guide has loaded and by the Italian's
    // order too.
    const byItalian = ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Nf6', 'Ng5'];
    for (const order of [shared, byItalian]) {
      const sans = [...order, 'h6', 'Nxf7'];
      const endsAt = (loaded: readonly string[]) =>
        sans.flatMap((_, n) =>
          throughWith(saved, ids, sans.slice(0, n + 1), loaded).ended.includes(ids[0])
            ? [n + 1]
            : [],
        );
      for (const loaded of [ids, ids.slice(1)]) {
        const { played } = throughWith(saved, ids, order, loaded);
        const withMoves = guidesAt(played, order.length).filter((guide) =>
          entryWithMoves(guide, played.path.steps[order.length].key),
        );
        expect(withMoves.map(({ id }) => id)).toEqual(ids.toReversed());
        expect(endsAt(loaded)).toEqual([7, 9]);
      }
    }
  });

  it('leaves each guide its line end where a set-up saved past it holds only a mistake', () => {
    const sans = ['d4', 'd5', 'c4', 'dxc4', 'Nf3', 'Nf6', 'e3', 'c5', 'Bxc4', 'cxd4', 'exd4'];
    const end = [...sans, 'Bg4', 'Bxf7+'];
    const saved = {
      ...OFF_GUIDE,
      line: uciLine(...end),
      lines: [{ uci: 'e8d7', share: 0.05, cost: 0.3, answer: 'f7e6' }],
    };
    const ids = ['queens-gambit', 'blackmar-diemer'];
    expect(throughWith(saved, ids, end).ended).toEqual(ids);
  });

  it('tells whether a saved set-up carries a line on, alike before and after its guide loads', () => {
    // 2...Nf6 ends the Albin's, which loads after the Anti-London's, in which the game goes on.
    const sans = ['d4', 'd5', 'Nf3', 'Nf6'];
    const line = uciLine(...sans);
    const past = {
      ...OFF_GUIDE,
      line: uciLine(...sans, 'Ng1', 'Bf5', 'Bf4', 'Ng8'),
      lines: [{ uci: 'g1f3', share: 0.05, cost: 0.3, answer: 'g8f6' }],
    };
    const inAnotherLine = { ...past, line: uciLine('d4', 'd5', 'c4', 'e5', 'dxe5', 'd4') };
    // Its own mistake alone goes on there, a trap past the end.
    const atTheEnd = {
      ...past,
      line,
      lines: [{ ...past.lines[0], uci: 'f3g1', answer: 'f6g8' }],
    };
    const unanswered = { ...past, lines: [{ ...past.lines[0], answer: undefined }] };
    const ended = (saved: readonly SavedSetup[], ...loaded: string[]) => {
      const guides = gameGuides(
        LESSON_INDEX,
        guidePath(LESSON_INDEX, 'black', line),
        loaded.map(readShippedLesson),
        readShippedShared('black'),
      );
      const played = playedGuides(guides, (id) => (id === 'albin' ? saved : []));
      return endedAt(played, line, line.length).includes('albin');
    };
    for (const loaded of [[], ['albin']]) {
      expect(ended([], ...loaded)).toBe(true);
      expect(ended([past], ...loaded)).toBe(false);
      expect(ended([inAnotherLine], ...loaded)).toBe(true);
      expect(ended([atTheEnd], ...loaded)).toBe(true);
      expect(ended([unanswered], ...loaded)).toBe(true);
    }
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
