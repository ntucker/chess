import { describe, expect, it } from '@jest/globals';

import { checkLesson } from '@/lesson/check';
import { withBestPlay, writeSetups } from '@/lesson/finds';
import type { Lesson } from '@/lesson/lesson';
import { readShippedLesson } from '@/lesson/lesson.fixture';
import { lessonOpportunities, setupBoards } from '@/lesson/opportunities';
import { RATING_BANDS } from '@/lichess/explorer';
import { at as reached, repliesOf, search } from '@/opportunity/opportunity.fixture';
import { known, OPENING } from '@/opportunity/setups.fixture';
import { type Answers, type Request } from '@/opportunity/walk';

import { at, blackLine, testLesson } from './fixture';
import { fakeHost, setupStep } from './finderHost.fixture';
import {
  boardScores,
  lowestRows,
  measureSources,
  NEGLIGIBLE_SHARE,
  negligibleSetups,
} from './guideSetups';
import { setupSources } from './setupSources';

const uciOf = (sans: string) => reached(sans).line.at(-1)!;

/** The guide steps from the start: nothing shares its moves, so no pick parts from another. */
const picks = [[]];

/** Black's guide to `${OPENING} d3`, booking 5...Bc5 and 5...Be7 there; 5.Nc3 ends it. */
function staffordLesson(): Lesson {
  const positions = blackLine(`${OPENING} d3`);
  // 5.Nc3 leads past the guide's end.
  positions[reached(OPENING).key] = at(
    ['d3', 'Nc3'].map((san) => ({ uci: uciOf(`${OPENING} ${san}`) })),
  );
  positions[reached(`${OPENING} d3`).key] = at(
    ['Bc5', 'Be7'].map((san) => ({ uci: uciOf(`${OPENING} d3 ${san}`), book: true })),
  );
  return testLesson(positions);
}

/** The fixture's answers where `bg5` of 1000 games play 6.Bg5. */
const withBg5 = (bg5: number): Answers => ({
  ...known,
  replies: (spot) =>
    spot.key === reached(`${OPENING} d3 Bc5`).key
      ? repliesOf(spot.key, {
          [uciOf(`${OPENING} d3 Bc5 Be2`)]: 1000 - bg5,
          [uciOf(`${OPENING} d3 Bc5 Bg5`)]: bg5,
        })
      : known.replies(spot),
});

/** A host per band where 6% play 6.Bg5 and White's best after 5...Bc5 scores `white`. */
const scoredBc5 = (white: number) =>
  RATING_BANDS.map(() =>
    fakeHost({
      ...withBg5(60),
      analysis: (spot) =>
        spot.key === reached(`${OPENING} d3 Bc5`).key
          ? search(`${OPENING} d3 Bc5`, [['Be2', white]], true)
          : known.analysis(spot),
    }),
  );

/** 3% of games play 6.Bg5, under the share floor: no set-up. */
const rareBg5 = withBg5(30);

/**
 * A host per rating band: the first band's games play 6.Bg5 30% of the time,
 * the rest 3%; every request goes to `heard`.
 */
const hosts = (heard: Request[] = []) =>
  RATING_BANDS.map((_, band) => fakeHost(band ? rareBg5 : known, heard));

describe('measureSources', () => {
  it('keeps a book move that sets up a mistake in some band, with its ends in every band', async () => {
    const { setups, bestPlay, skipped, asked } = await setupStep(staffordLesson(), hosts(), picks);
    expect(skipped).toEqual([]);
    expect(asked).toBeGreaterThan(0);
    const zeros = RATING_BANDS.slice(1).map(() => 0);
    expect(setups).toEqual([
      {
        line: reached(`${OPENING} d3 Bc5`).line,
        measure: {
          won: [0.3, ...zeros],
          score: [1, ...zeros],
          cost: [0, ...zeros],
          // Only the first band's walk measures a set-up, but every band's games are counted.
          lines: {
            games: RATING_BANDS.map(() => 1000),
            moves: [
              // The best defence, after which White's best-play score stands; its line stays open.
              {
                uci: uciOf(`${OPENING} d3 Bc5 Be2`),
                games: [700, 970, 970, 970, 970],
                then: { moves: [], bestPlay: 0.55 },
              },
              // 6...Nxe4 has a forced mate.
              {
                uci: uciOf(`${OPENING} d3 Bc5 Bg5`),
                games: [300, 30, 30, 30, 30],
                cost: 0.55,
                then: { end: 'mate', moves: [{ uci: uciOf(`${OPENING} d3 Bc5 Bg5 Nxe4`) }] },
              },
            ],
          },
        },
        // 6.Bg5 is punished by Stockfish's best, 6...Nxe4, where the guide has no move.
        mistakes: [
          {
            uci: uciOf(`${OPENING} d3 Bc5 Bg5`),
            cost: 0.55,
            reply: uciOf(`${OPENING} d3 Bc5 Bg5 Nxe4`),
          },
        ],
      },
    ]);
    // White's scores before 5...Bc5 and after it, from the full searches.
    expect(bestPlay[reached(`${OPENING} d3`).key]).toBeCloseTo(0.55);
    expect(bestPlay[reached(`${OPENING} d3 Bc5`).key]).toBeCloseTo(0.55);
  });

  it('keeps a set-up paying over a point, and not one paying under', async () => {
    // 6% play 6.Bg5: the set-up pays 0.06 × 1 + 0.94 × (1 - White's score after 5...Bc5) less
    // the 0.45 before it.
    const kept = async (white: number) =>
      (await setupStep(staffordLesson(), scoredBc5(white), picks)).setups.map(({ line }) => line);
    // 0.06 + 0.94 × 0.431 - 0.45: 1.5 points.
    expect(await kept(0.569)).toEqual([reached(`${OPENING} d3 Bc5`).line]);
    // 0.06 + 0.94 × 0.42 - 0.45: 0.5 points.
    expect(await kept(0.58)).toEqual([]);
  });

  it('keeps the set-up of a mistake the lesson marks, though it pays under a point in every band', async () => {
    // 5...Bc5 gives away 0.05: 0.06 + 0.94 × 0.4 - 0.45 pays less than nothing.
    const lesson = staffordLesson();
    expect((await setupStep(lesson, scoredBc5(0.6), picks)).setups).toEqual([]);
    // The lesson marks 6.Bg5 after 5...Bc5 (a study trap), so its set-up is kept whatever it pays.
    const key = reached(`${OPENING} d3 Bc5`).key;
    const bg5 = { uci: uciOf(`${OPENING} d3 Bc5 Bg5`), mistake: { cost: 0.55 } };
    const trapped = { ...lesson, positions: { ...lesson.positions, [key]: at([bg5]) } };
    const { setups } = await setupStep(trapped, scoredBc5(0.6), picks);
    expect(setups.map(({ line }) => line)).toEqual([reached(`${OPENING} d3 Bc5`).line]);
    expect(setups[0].measure.won).toEqual(RATING_BANDS.map(() => 0.06));
  });

  it("counts lichess's replies and full searches toward the budget, not sketches or Maia's estimates", async () => {
    const heard: Request[] = [];
    const on = hosts(heard);
    const sources = await setupSources(staffordLesson(), on, picks);
    // The replies asked for to order the sources aren't counted, nor asked for again.
    const ordering = heard.splice(0);
    expect(ordering.some(({ kind }) => kind === 'replies')).toBe(true);
    const { asked } = await measureSources(staffordLesson(), sources, on, { budget: Infinity });
    const kinds = new Set(heard.map(({ kind }) => kind));
    expect(kinds).toEqual(new Set(['replies', 'estimate', 'sketch', 'full']));
    expect(asked).toBe(heard.filter(({ kind }) => kind === 'replies' || kind === 'full').length);
  });

  it('measures the same with scouts, which ask ahead for every book move in every band', async () => {
    const heard: Request[] = [];
    const lesson = staffordLesson();
    const sources = await setupSources(lesson, hosts(), picks);
    const alone = await measureSources(lesson, sources, hosts(heard), { budget: Infinity });
    const scouted: Request[] = [];
    const signals: AbortSignal[] = [];
    const withScouts = await measureSources(lesson, sources, hosts(), {
      budget: Infinity,
      scouts: (signal) => {
        signals.push(signal);
        return hosts(scouted);
      },
    });
    expect(withScouts).toEqual(alone);
    // Once the step is done, its scouts are told to ask for nothing more.
    expect(signals.length).toBeGreaterThan(0);
    expect(signals.every(({ aborted }) => aborted)).toBe(true);
    // A scout asks what the measure does, so the measure reads what it fetched.
    const id = ({ kind, spot }: Request) => `${kind} ${spot.key}`;
    expect(new Set(scouted.map(id))).toEqual(new Set(heard.map(id)));
  });

  it('keeps each set-up position once', async () => {
    const lesson = staffordLesson();
    const into = (sans: string) => {
      const { line } = reached(sans);
      return { from: 'book' as const, line, reach: 1, entering: async () => [line] };
    };
    const twice = [into(`${OPENING} d3 Bc5`), into(`${OPENING} d3 Bc5`)];
    expect(
      (await measureSources(lesson, twice, hosts(), { budget: Infinity })).setups,
    ).toHaveLength(1);
  });

  it("keeps a book move's line over an exit's into the same position, whichever is measured first", async () => {
    const lesson = staffordLesson();
    const into = (from: 'book' | 'exit', sans: string) => {
      const { line } = reached(sans);
      return { from, line, reach: 1, entering: async () => [line] };
    };
    const book = into('book', `${OPENING} d3 Bc5`);
    const exit = into('exit', 'Nf3 Nf6 e4 e5 Nxe5 Nc6 Nxc6 dxc6 d3 Bc5');
    expect(reached('Nf3 Nf6 e4 e5 Nxe5 Nc6 Nxc6 dxc6 d3 Bc5').key).toBe(
      reached(`${OPENING} d3 Bc5`).key,
    );
    const measure = async (...sources: Parameters<typeof measureSources>[1]) =>
      (await measureSources(lesson, sources, hosts())).setups.map(({ line }) => line);
    expect(await measure(exit, book)).toEqual([book.line]);
    expect(await measure(book, exit)).toEqual([book.line]);
    expect(await measure(exit)).toEqual([exit.line]);
  });

  it('measures the most reached source first, and skips the rest once the budget is spent', async () => {
    const picked = [reached(OPENING).line];
    const sources = await setupSources(staffordLesson(), hosts(), picked);
    const { setups, skipped } = await measureSources(staffordLesson(), sources, hosts(), {
      budget: 1,
    });
    expect(setups).toEqual([]);
    // Every game plays the four book moves before the pick, then 60% get to each of ours after 5.d3.
    expect(sources.slice(0, 6).map(({ reach }) => reach)).toEqual([1, 1, 1, 1, 0.6, 0.6]);
    expect(skipped).toEqual(sources.slice(1));
  });
});

describe('boardScores', () => {
  it('searches in full each board a set-up lies ahead of that has no score yet, once', async () => {
    const found = await setupStep(staffordLesson(), hosts(), picks);
    const lesson = writeSetups(staffordLesson(), found.setups, found.bestPlay);
    const heard: Request[] = [];
    const scores = await boardScores(lesson, fakeHost(known, heard));
    // The step scored the set-up and the position before 5...Bc5; the boards before it remain.
    const unscored = [...setupBoards(lesson)].filter((key) => !(key in found.bestPlay));
    expect(Object.keys(scores).sort()).toEqual(unscored.sort());
    expect(unscored).toContain(reached('').key);
    expect(heard.map(({ kind, spot }) => `${kind} ${spot.key}`).sort()).toEqual(
      unscored.map((key) => `full ${key}`).sort(),
    );
    const scored = withBestPlay(lesson, scores);
    expect(checkLesson(scored).filter(({ message }) => message.includes('best-play'))).toEqual([]);
    expect(await boardScores(scored, fakeHost(known))).toEqual({});
  });
});

describe('negligibleSetups', () => {
  // Berlin: 85 set-ups, most of them worth little next to its few big traps.
  const berlin = readShippedLesson('berlin');
  const negligible = negligibleSetups(berlin);

  it('leaves out set-ups that together add under the share in every band', () => {
    expect(negligible.size).toBeGreaterThan(0);
    for (const key of negligible) expect(berlin.positions[key].setup).toBeDefined();
    berlin.popularity!.ratingBands.forEach((_, band) => {
      const { setups, mistakes } = lessonOpportunities(berlin, band, []);
      const scores = (rows: readonly { key: string; score?: number }[]) =>
        rows.reduce((sum, { score }) => (Number.isFinite(score) ? sum + score! : sum), 0);
      const left = scores(setups.filter(({ key }) => negligible.has(key)));
      expect(left).toBeLessThan(NEGLIGIBLE_SHARE * scores([...setups, ...mistakes]));
    });
  });

  it('keeps a set-up the first band alone would leave out where another band needs it', () => {
    // A list of one rating keeps only the first band (an index of 0).
    const lowest = { ...berlin, popularity: { ...berlin.popularity!, ratingBands: [1000] } };
    const byLowest = negligibleSetups(lowest);
    // What every band leaves out, the lowest band leaves out too where it scores it.
    const scored = new Set(lessonOpportunities(berlin, 0, []).setups.map(({ key }) => key));
    expect([...negligible].filter((key) => scored.has(key) && !byLowest.has(key))).toEqual([]);
    expect([...byLowest].filter((key) => !negligible.has(key)).length).toBeGreaterThan(0);
  });
});

describe('lowestRows', () => {
  // Three set-ups paying 0.13, reached by `games` of 1,000: their sum's 1% is the floor.
  const rows = (...games: number[]) =>
    games.map((reached, i) => ({ key: `s${i}`, score: (reached / 1000) * 0.13, isSetup: true }));

  it('leaves out the lowest rows under 1% together, and keeps the row that reaches it', () => {
    expect(lowestRows(rows(991, 5, 4)).tail.sort()).toEqual(['s1', 's2']);
    expect(lowestRows(rows(990, 5, 5)).tail).toHaveLength(1);
    expect(lowestRows(rows(989, 6, 5)).tail).toEqual(['s2']);
    expect(lowestRows(rows(990, 9, 1)).tail).toEqual(['s2']);
  });

  it('leaves out the later of two tied rows, as the list ranks it lower', () => {
    expect(lowestRows(rows(990, 5, 5)).tail).toEqual(['s2']);
  });

  it('counts mistakes toward the total but never lists them', () => {
    const setups = [
      { key: 'big', score: 99, isSetup: true },
      { key: 'small', score: 1, isSetup: true },
    ];
    expect(lowestRows(setups).tail).toEqual([]);
    const mark = { key: 'mark', score: 2, isSetup: false };
    expect(lowestRows([...setups, mark])).toEqual({ tail: ['small'], rest: ['big'] });
  });
});
