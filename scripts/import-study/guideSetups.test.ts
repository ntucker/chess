import { describe, expect, it } from '@jest/globals';

import { checkLesson } from '@/lesson/check';
import { withBestPlay, writeSetups } from '@/lesson/finds';
import type { Lesson, LessonPosition, PositionKey } from '@/lesson/lesson';
import { setupBoards } from '@/lesson/opportunities';
import { RATING_BANDS } from '@/lichess/explorer';
import { MIN_GAMES } from '@/opportunity/limits';
import { at as reached } from '@/opportunity/opportunity.fixture';
import { known, OPENING } from '@/opportunity/setups.fixture';
import { type Answers, repliesFrom, type Request, type Spot } from '@/opportunity/walk';

import { at, testLesson } from './fixture';
import type { FinderHost } from './finderHost';
import { boardScores, guideSetups } from './guideSetups';

const uciOf = (sans: string) => reached(sans).line.at(-1)!;

/** Black's guide to `${OPENING} d3`, booking 5...Bc5 and 5...Be7 there; 5.Nc3 ends it. */
function staffordLesson(): Lesson {
  const sans = `${OPENING} d3`.split(' ');
  const positions: Record<PositionKey, LessonPosition> = {};
  sans.forEach((san, n) => {
    const before = sans.slice(0, n).join(' ');
    positions[reached(before).key] = at([
      { uci: uciOf(`${before} ${san}`), ...(n % 2 === 1 && { book: true }) },
    ]);
  });
  // 5.Nc3 leads past the guide's end.
  positions[reached(OPENING).key] = at(
    ['d3', 'Nc3'].map((san) => ({ uci: uciOf(`${OPENING} ${san}`) })),
  );
  positions[reached(`${OPENING} d3`).key] = at(
    ['Bc5', 'Be7'].map((san) => ({ uci: uciOf(`${OPENING} d3 ${san}`), book: true })),
  );
  return testLesson(positions);
}

/**
 * A host that knows `answers` once asked for them, as the importer's does
 * once it fetched them; each request it gets goes to `heard`.
 */
function fakeHost(answers: Answers, heard: Request[] = []): FinderHost {
  const asked = new Set<string>();
  const has = (kind: Request['kind'], { key }: Spot) => asked.has(`${kind} ${key}`);
  return {
    answers: {
      replies: (spot) => (has('replies', spot) ? answers.replies(spot) : undefined),
      estimate: (spot) => (has('estimate', spot) ? answers.estimate(spot) : undefined),
      analysis: (spot) =>
        has('full', spot) || has('sketch', spot) ? answers.analysis(spot) : undefined,
    },
    answer: async (requests) => {
      heard.push(...requests);
      for (const { kind, spot } of requests) asked.add(`${kind} ${spot.key}`);
    },
    stop: () => {},
  };
}

/** The fixture's answers where `bg5` of 1000 games play 6.Bg5. */
const withBg5 = (bg5: number): Answers => ({
  ...known,
  replies: (spot) =>
    spot.key === reached(`${OPENING} d3 Bc5`).key
      ? repliesFrom(
          spot.key,
          { [uciOf(`${OPENING} d3 Bc5 Be2`)]: 1000 - bg5, [uciOf(`${OPENING} d3 Bc5 Bg5`)]: bg5 },
          MIN_GAMES,
        )
      : known.replies(spot),
});

/** 3% of games play 6.Bg5, under the share floor: no set-up. */
const rareBg5 = withBg5(30);

/**
 * A host per rating band: the first band's games play 6.Bg5 30% of the time,
 * the rest 3%; every request goes to `heard`.
 */
const hosts = (heard: Request[] = []) =>
  RATING_BANDS.map((_, band) => fakeHost(band ? rareBg5 : known, heard));

describe('guideSetups', () => {
  it('keeps a book move that sets up a mistake in some band, with its ends in every band', async () => {
    const { setups, bestPlay, skipped, asked } = await guideSetups(staffordLesson(), hosts());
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

  it('keeps the set-up of a mistake the lesson marks, though it pays under the floor in every band', async () => {
    // 6% play 6.Bg5: a set-up, paying 0.06 × 1 + 0.94 × 0.45 less the 0.45 before 5...Bc5.
    const thin = () => RATING_BANDS.map(() => fakeHost(withBg5(60)));
    expect((await guideSetups(staffordLesson(), thin())).setups).toEqual([]);
    // The lesson marks 6.Bg5 after 5...Bc5 (a study trap), so its set-up is kept whatever it pays.
    const lesson = staffordLesson();
    const key = reached(`${OPENING} d3 Bc5`).key;
    const bg5 = { uci: uciOf(`${OPENING} d3 Bc5 Bg5`), mistake: { cost: 0.55 } };
    const trapped = { ...lesson, positions: { ...lesson.positions, [key]: at([bg5]) } };
    const { setups } = await guideSetups(trapped, thin());
    expect(setups.map(({ line }) => line)).toEqual([reached(`${OPENING} d3 Bc5`).line]);
    expect(setups[0].measure.won).toEqual(RATING_BANDS.map(() => 0.06));
  });

  it("counts lichess's replies and full searches toward the budget, not sketches or Maia's estimates", async () => {
    const heard: Request[] = [];
    const { asked } = await guideSetups(staffordLesson(), hosts(heard));
    const kinds = new Set(heard.map(({ kind }) => kind));
    expect(kinds).toEqual(new Set(['replies', 'estimate', 'sketch', 'full']));
    expect(asked).toBe(heard.filter(({ kind }) => kind === 'replies' || kind === 'full').length);
  });

  it('measures the same with scouts, which ask ahead for every book move in every band', async () => {
    const heard: Request[] = [];
    const alone = await guideSetups(staffordLesson(), hosts(heard));
    const scouted: Request[] = [];
    const signals: AbortSignal[] = [];
    const withScouts = await guideSetups(staffordLesson(), hosts(), {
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

  it('measures book moves nearest the start first, and skips the rest once the budget is spent', async () => {
    const { setups, skipped } = await guideSetups(staffordLesson(), hosts(), { budget: 1 });
    expect(setups).toEqual([]);
    // 1...e5 is measured; 2...Nf6, 3...Nc6, 4...dxc6, 5...Bc5 and 5...Be7 are not.
    expect(skipped.map((line) => line.length)).toEqual([4, 6, 8, 10, 10]);
  });
});

describe('boardScores', () => {
  it('searches in full each board a set-up lies ahead of that has no score yet, once', async () => {
    const found = await guideSetups(staffordLesson(), hosts());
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
