import { describe, expect, it } from '@jest/globals';

import { checkLesson } from '@/lesson/check';
import { withBestPlay, writeSetups } from '@/lesson/finds';
import type { Lesson, LessonPosition, PositionKey } from '@/lesson/lesson';
import { RATING_BANDS } from '@/lichess/explorer';
import { MIN_GAMES } from '@/opportunity/limits';
import { at as reached } from '@/opportunity/opportunity.fixture';
import { known, OPENING } from '@/opportunity/setups.fixture';
import {
  type Answers,
  maiaReplies,
  type Replies,
  repliesFrom,
  type Request,
} from '@/opportunity/walk';

import { exitSetups, exitsOf } from './exitSetups';
import { at, testLesson } from './fixture';
import { fakeHost } from './finderHost.fixture';
import { boardScores } from './guideSetups';

const uciOf = (sans: string) => reached(sans).line.at(-1)!;
const PICK = reached(OPENING).line;

/** Black's guide to `OPENING`, where White's only guide move is 5.Nc3: 5.d3 (60% of games) leaves it. */
function exitLesson(): Lesson {
  const sans = OPENING.split(' ');
  const positions: Record<PositionKey, LessonPosition> = {};
  sans.forEach((san, n) => {
    const before = sans.slice(0, n).join(' ');
    positions[reached(before).key] = at([
      { uci: uciOf(`${before} ${san}`), ...(n % 2 === 1 && { book: true }) },
    ]);
  });
  positions[reached(OPENING).key] = at([{ uci: uciOf(`${OPENING} Nc3`) }]);
  return testLesson(positions);
}

/** The fixture's answers where `d3` of 1000 White players play 5.d3, the rest 5.Nc3. */
const withD3 = (d3: number, base: Answers = known): Answers => ({
  ...base,
  replies: (spot) =>
    spot.key === reached(OPENING).key
      ? repliesFrom(
          spot.key,
          { [uciOf(`${OPENING} d3`)]: d3, [uciOf(`${OPENING} Nc3`)]: 1000 - d3 },
          MIN_GAMES,
        )
      : base.replies(spot),
});

/** 3% of White players play 6.Bg5 after 5.d3 Bc5, under the share floor: no set-up. */
const rareBg5: Answers = {
  ...known,
  replies: (spot) =>
    spot.key === reached(`${OPENING} d3 Bc5`).key
      ? repliesFrom(
          spot.key,
          { [uciOf(`${OPENING} d3 Bc5 Be2`)]: 970, [uciOf(`${OPENING} d3 Bc5 Bg5`)]: 30 },
          MIN_GAMES,
        )
      : known.replies(spot),
};

/** A host per rating band: only the first band's games play 6.Bg5 often; every request goes to `heard`. */
const hosts = (heard: Request[] = [], first: Answers = known) =>
  RATING_BANDS.map((_, band) => fakeHost(band ? rareBg5 : first, heard));

const asking = () => {};

/** `side`'s guide from the start, as [the moves before, a move, whether it is a book move]. */
function lessonFrom(
  lines: readonly (readonly [string, string, boolean?])[],
  side: Lesson['side'] = 'white',
): Lesson {
  const positions: Record<PositionKey, LessonPosition> = {};
  for (const [before, san, book] of lines) {
    const key = reached(before).key;
    const move = { uci: uciOf(`${before} ${san}`), ...(book && { book: true }) };
    positions[key] = at([...(positions[key]?.moves ?? []), move]);
  }
  return { ...testLesson(positions), side };
}

/** The fixture's answers with these games played after each line, and none elsewhere. */
const counted = (counts: Record<string, Record<string, number>>): Answers => ({
  ...known,
  replies: (spot) => {
    const before = Object.keys(counts).find((sans) => reached(sans).key === spot.key);
    const played = before === undefined ? {} : counts[before];
    return repliesFrom(
      spot.key,
      Object.fromEntries(Object.entries(played).map(([san, n]) => [uciOf(`${before} ${san}`), n])),
      MIN_GAMES,
    );
  },
});

describe('exitsOf', () => {
  it('finds the opponent moves off the guide that some band plays often, past where the lesson is picked', async () => {
    const exits = await exitsOf(exitLesson(), hosts(), [PICK], asking);
    // 5.Nc3 is the guide's; 5.d3 leaves it in 60% of games.
    expect(exits).toEqual([{ line: reached(`${OPENING} d3`).line, reach: 0.6 }]);
  });

  it('leaves out a move under the share floor', async () => {
    // 4% play 5.d3, however many games reach it.
    const rare = RATING_BANDS.map(() => fakeHost(withD3(40)));
    expect(await exitsOf(exitLesson(), rare, [PICK], asking)).toEqual([]);
  });

  it("reads Maia's estimate where too few games reach a position to judge by its counts", async () => {
    // Picked two plies earlier, the walk meets 4.Nxc6, whose replies no game counts.
    const before = PICK.slice(0, -2);
    expect(await exitsOf(exitLesson(), hosts(), [before], asking)).toEqual([]);
    // Maia plays it every time, and past it, where the games along the way are too few too, 5.d3 60% of the time.
    const estimates: Record<string, Replies> = {
      [reached(OPENING.split(' ').slice(0, -2).join(' ')).key]: maiaReplies({ [PICK.at(-2)!]: 1 }),
      [reached(OPENING).key]: maiaReplies({
        [uciOf(`${OPENING} d3`)]: 0.6,
        [uciOf(`${OPENING} Nc3`)]: 0.4,
      }),
    };
    const maia: Answers = {
      ...known,
      estimate: (spot) => estimates[spot.key] ?? known.estimate(spot),
    };
    expect(await exitsOf(exitLesson(), hosts([], maia), [before], asking)).toEqual([
      { line: reached(`${OPENING} d3`).line, reach: 0.6 },
    ]);
  });

  it('leaves out an exit too few games reach, however often it is played there', async () => {
    // 5.d3 is played in 60% of games there, but only 1% get there by the guide's 4.Nxc6: 4.d4 leaves first.
    const few: Answers = {
      ...known,
      estimate: (spot) =>
        spot.key === reached(OPENING.split(' ').slice(0, -2).join(' ')).key
          ? maiaReplies({ [PICK.at(-2)!]: 0.01, [uciOf('e4 e5 Nf3 Nf6 Nxe5 Nc6 d4')]: 0.99 })
          : known.estimate(spot),
    };
    expect(await exitsOf(exitLesson(), hosts([], few), [PICK.slice(0, -2)], asking)).toEqual([
      { line: reached('e4 e5 Nf3 Nf6 Nxe5 Nc6 d4').line, reach: 0.99 },
    ]);
  });

  it("drops a reply of Maia's that the counts play rarely once another way in lifts the position", async () => {
    // Black's guide 1.Nf3 d5 2.d4 Nf6, which 1.d4 d5 2.Nf3 transposes to, where it lists 3.c4.
    const lesson = lessonFrom(
      [
        ['', 'Nf3'],
        ['', 'd4'],
        ['Nf3', 'd5', true],
        ['d4', 'd5', true],
        ['Nf3 d5', 'd4'],
        ['Nf3 d5', 'c4'],
        ['d4 d5', 'Nf3'],
        ['Nf3 d5 d4', 'Nf6', true],
        ['Nf3 d5 d4 Nf6', 'c4'],
      ],
      'black',
    );
    // 60 games play 2.d4 after 1.Nf3 d5, too few to read the counts after 2...Nf6, so Maia's
    // 3.e3, half the time, is walked first; then 2,000 games of 1.d4 d5 2.Nf3 lift it, where
    // 3% play 3.e3, under the share an exit needs.
    const games = counted({
      '': { Nf3: 900, d4: 100 },
      'Nf3 d5': { d4: 60, c4: 60 },
      'd4 d5': { Nf3: 2000 },
      'Nf3 d5 d4 Nf6': { c4: 970, e3: 30 },
    });
    const nf6 = reached('Nf3 d5 d4 Nf6');
    const answers: Answers = {
      ...games,
      estimate: ({ key }) =>
        maiaReplies(
          key === nf6.key
            ? { [uciOf('Nf3 d5 d4 Nf6 e3')]: 0.5, [uciOf('Nf3 d5 d4 Nf6 c4')]: 0.5 }
            : {},
        ),
    };
    const picks = [reached('Nf3').line, reached('d4').line];
    expect(await exitsOf(lesson, [fakeHost(answers)], picks, asking)).toEqual([]);
  });

  it('keeps the share a band was asked for, and the first line, when a later move order walks an exit again', async () => {
    // White's guide 1.Nf3 {Nf6, g6} 2.g3 {g6, Nf6} 3.Bg2, after which 3...d5 leaves it.
    const lesson = lessonFrom([
      ['', 'Nf3', true],
      ['Nf3', 'Nf6'],
      ['Nf3', 'g6'],
      ['Nf3 Nf6', 'g3', true],
      ['Nf3 g6', 'g3', true],
      ['Nf3 Nf6 g3', 'g6'],
      ['Nf3 g6 g3', 'Nf6'],
      ['Nf3 Nf6 g3 g6', 'Bg2', true],
      ['Nf3 Nf6 g3 g6 Bg2', 'Bg7'],
    ]);
    const exit = 'Nf3 Nf6 g3 g6 Bg2';
    // The first band gets to 3.Bg2 most by 1...Nf6, the second by 1...g6, which it
    // reaches by 1...Nf6 too rarely to be asked there: half its games play 3...d5.
    const first = counted({
      Nf3: { Nf6: 500, g6: 500 },
      'Nf3 Nf6 g3': { g6: 1000 },
      'Nf3 g6 g3': { Nf6: 500, d6: 500 },
      [exit]: { Bg7: 990, d5: 10 },
    });
    const second = counted({
      Nf3: { Nf6: 500, g6: 500 },
      'Nf3 Nf6 g3': { g6: 10, d6: 990 },
      'Nf3 g6 g3': { Nf6: 1000 },
      [exit]: { Bg7: 500, d5: 500 },
    });
    const exits = await exitsOf(lesson, [fakeHost(first), fakeHost(second)], [[]], asking);
    const d5 = exits.find(({ line }) => line.at(-1) === uciOf(`${exit} d5`));
    // By the first move order the walk met, 1...g6.
    expect(d5?.line).toEqual(reached('Nf3 g6 g3 Nf6 Bg2 d5').line);
    // 50.5% of the second band's games get to 3.Bg2, by either move order.
    expect(d5?.reach).toBeCloseTo(0.505 * 0.5);
  });

  it('leaves out a move into a position the guide reaches by another move order', async () => {
    // 2...g6 isn't listed after 1...Nf6 2.g3, but the guide gets there by 1...g6 2.g3 Nf6.
    const lesson = lessonFrom([
      ['', 'Nf3', true],
      ['Nf3', 'Nf6'],
      ['Nf3', 'g6'],
      ['Nf3 Nf6', 'g3', true],
      ['Nf3 g6', 'g3', true],
      ['Nf3 Nf6 g3', 'd6'],
      ['Nf3 g6 g3', 'Nf6'],
    ]);
    const answers = counted({
      Nf3: { Nf6: 500, g6: 500 },
      'Nf3 Nf6 g3': { g6: 500, d6: 500 },
      'Nf3 g6 g3': { Nf6: 1000 },
    });
    expect(await exitsOf(lesson, [fakeHost(answers)], [[]], asking)).toEqual([]);
  });

  it('walks on past a move into a position only a guide line nobody plays reaches', async () => {
    // As above, but nobody plays the guide's 2...Nf6, so the walk meets 3.Bg2 only by 2...g6.
    const lesson = lessonFrom([
      ['', 'Nf3', true],
      ['Nf3', 'Nf6'],
      ['Nf3', 'g6'],
      ['Nf3 Nf6', 'g3', true],
      ['Nf3 g6', 'g3', true],
      ['Nf3 Nf6 g3', 'd6'],
      ['Nf3 g6 g3', 'Nf6'],
      ['Nf3 Nf6 g3 g6', 'Bg2', true],
      ['Nf3 Nf6 g3 g6 Bg2', 'Bg7'],
    ]);
    const answers = counted({
      Nf3: { Nf6: 500, g6: 500 },
      'Nf3 Nf6 g3': { g6: 500, d6: 500 },
      'Nf3 g6 g3': { Bg7: 1000 },
      'Nf3 Nf6 g3 g6 Bg2': { Bg7: 500, d5: 500 },
    });
    const exits = await exitsOf(lesson, [fakeHost(answers)], [[]], asking);
    expect(exits.map(({ line }) => line)).toEqual([
      reached('Nf3 g6 g3 Bg7').line,
      reached('Nf3 Nf6 g3 g6 Bg2 d5').line,
    ]);
  });

  it('measures reach from where the picks part, so a rarely played pick counts little', async () => {
    // Two picks, 2.g3 after 1...Nf6 (99%) or 1...g6 (1%), each with 2...d5 off the guide.
    const lesson = lessonFrom([
      ['', 'Nf3', true],
      ['Nf3', 'Nf6'],
      ['Nf3', 'g6'],
      ['Nf3 Nf6', 'g3', true],
      ['Nf3 g6', 'g3', true],
      ['Nf3 Nf6 g3', 'g6'],
      ['Nf3 g6 g3', 'Bg7'],
    ]);
    const answers = counted({
      Nf3: { Nf6: 990, g6: 10 },
      'Nf3 Nf6 g3': { g6: 800, d5: 200 },
      'Nf3 g6 g3': { Bg7: 500, d5: 500 },
    });
    const picks = [reached('Nf3 Nf6 g3').line, reached('Nf3 g6 g3').line];
    const exits = await exitsOf(lesson, [fakeHost(answers)], picks, asking);
    expect(exits.map(({ line }) => line)).toEqual([reached('Nf3 Nf6 g3 d5').line]);
    expect(exits[0].reach).toBeCloseTo(0.99 * 0.2);
  });

  it('counts our two book moves into one position once, since we play one of them', async () => {
    // 2.g3 and 2.d4 meet again after 2...Nf6 3.d4 or 3.g3, where 3...e6 leaves the guide.
    const lesson = lessonFrom([
      ['', 'Nf3', true],
      ['Nf3', 'd5'],
      ['Nf3 d5', 'g3', true],
      ['Nf3 d5', 'd4', true],
      ['Nf3 d5 g3', 'Nf6'],
      ['Nf3 d5 d4', 'Nf6'],
      ['Nf3 d5 g3 Nf6', 'd4', true],
      ['Nf3 d5 d4 Nf6', 'g3', true],
      ['Nf3 d5 g3 Nf6 d4', 'Bg4'],
    ]);
    const answers = counted({
      Nf3: { d5: 1000 },
      'Nf3 d5 g3': { Nf6: 1000 },
      'Nf3 d5 d4': { Nf6: 1000 },
      'Nf3 d5 g3 Nf6 d4': { Bg4: 500, e6: 500 },
    });
    const exits = await exitsOf(lesson, [fakeHost(answers)], [[]], asking);
    expect(exits.map(({ reach }) => reach)).toEqual([0.5]);
  });

  it('asks nothing before where the lesson is picked', async () => {
    const heard: Request[] = [];
    await exitsOf(exitLesson(), hosts(heard), [PICK], asking);
    expect(new Set(heard.map(({ kind, spot }) => `${kind} ${spot.key}`))).toEqual(
      new Set([`replies ${reached(OPENING).key}`]),
    );
  });
});

describe('exitSetups', () => {
  it('measures the set-ups past an exit as the guide step measures a book move', async () => {
    const lesson = exitLesson();
    const { setups, exits, skipped, asked } = await exitSetups(lesson, hosts(), { picks: [PICK] });
    expect(exits.map(({ line }) => line)).toEqual([reached(`${OPENING} d3`).line]);
    expect(skipped).toEqual([]);
    expect(asked).toBeGreaterThan(0);
    // 5...Bc5 sets up 6.Bg5?, which 30% of the first band's games play.
    expect(setups.map(({ line }) => line)).toEqual([reached(`${OPENING} d3 Bc5`).line]);
    const zeros = RATING_BANDS.slice(1).map(() => 0);
    expect(setups[0].measure.won).toEqual([0.3, ...zeros]);
    expect(setups[0].mistakes).toEqual([
      {
        uci: uciOf(`${OPENING} d3 Bc5 Bg5`),
        cost: 0.55,
        reply: uciOf(`${OPENING} d3 Bc5 Bg5 Nxe4`),
      },
    ]);
  });

  it('writes only the trap lines: the exit, and our moves to the set-up booked as found', async () => {
    const lesson = exitLesson();
    const { setups, bestPlay } = await exitSetups(lesson, hosts(), { picks: [PICK] });
    const written = writeSetups(lesson, setups, bestPlay);
    const exit = written.positions[reached(OPENING).key].moves;
    expect(exit.map(({ uci, book }) => [uci, !!book])).toEqual([
      [uciOf(`${OPENING} Nc3`), false],
      [uciOf(`${OPENING} d3`), false],
    ]);
    const ours = written.positions[reached(`${OPENING} d3`).key].moves;
    expect(ours).toEqual([
      expect.objectContaining({ uci: uciOf(`${OPENING} d3 Bc5`), book: true, found: true }),
    ]);
    expect(written.positions[reached(`${OPENING} d3 Bc5`).key].setup?.won[0]).toBe(0.3);
    // The importer then scores the boards before it (`boardScores`), as for the guide's set-ups.
    const scored = withBestPlay(written, await boardScores(written, fakeHost(known)));
    // The test lesson has no counts, which the popularity step adds.
    const problems = checkLesson(scored).filter(({ message }) => !message.includes('popularity'));
    expect(problems).toEqual([]);
  });

  it('measures the same with scouts, which ask ahead in every band', async () => {
    const alone = await exitSetups(exitLesson(), hosts(), { picks: [PICK] });
    const scouted: Request[] = [];
    const withScouts = await exitSetups(exitLesson(), hosts(), {
      picks: [PICK],
      scouts: () => hosts(scouted),
    });
    expect(withScouts).toEqual(alone);
    // The scouts asked for the estimate past the exit before the measure did.
    expect(scouted.some(({ kind }) => kind === 'sketch')).toBe(true);
  });

  it('counts every lichess reply and full search it asks for, the walk to the exits too', async () => {
    const heard: Request[] = [];
    const { asked } = await exitSetups(exitLesson(), hosts(heard), { picks: [PICK] });
    expect(asked).toBe(heard.filter(({ kind }) => kind === 'replies' || kind === 'full').length);
  });

  it('skips a set-up already measured, and the exits past its budget', async () => {
    const lesson = exitLesson();
    const known = new Set([reached(`${OPENING} d3 Bc5`).key]);
    expect((await exitSetups(lesson, hosts(), { picks: [PICK], known })).setups).toEqual([]);
    const spent = await exitSetups(lesson, hosts(), { picks: [PICK], budget: 0 });
    expect(spent.setups).toEqual([]);
    expect(spent.skipped).toEqual([reached(`${OPENING} d3`).line]);
  });
});
