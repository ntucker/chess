import { describe, expect, it } from '@jest/globals';

import { settledAnalysis } from '@/evaluation/evaluation';
import { checkLesson } from '@/lesson/check';
import { withBestPlay, writeSetups } from '@/lesson/finds';
import type { Lesson, LessonPosition, PositionKey } from '@/lesson/lesson';
import { RATING_BANDS } from '@/lichess/explorer';
import { at as reached, repliesOf } from '@/opportunity/opportunity.fixture';
import { answering, BE2, deeper, known, OPENING, stafford } from '@/opportunity/setups.fixture';
import { type Answers, maiaReplies, type Replies, type Request } from '@/opportunity/walk';

import type { Evaluate } from './engineCheck';
import { at, blackLine, testLesson } from './fixture';
import type { FinderHost } from './finderHost';
import { evenly, fakeHost, setupStep } from './finderHost.fixture';
import { boardScores } from './guideSetups';
import { setupSources } from './setupSources';

const uciOf = (sans: string) => reached(sans).line.at(-1)!;
const PICK = reached(OPENING).line;

/** Black's guide to `OPENING`, where White's only guide move is 5.Nc3: 5.d3 (60% of games) leaves it. */
function exitLesson(): Lesson {
  const positions = blackLine(OPENING);
  positions[reached(OPENING).key] = at([{ uci: uciOf(`${OPENING} Nc3`) }]);
  return testLesson(positions);
}

/** The fixture's answers where `d3` of 1000 White players play 5.d3, the rest 5.Nc3. */
const withD3 = (d3: number, base: Answers = known): Answers => ({
  ...base,
  replies: (spot) =>
    spot.key === reached(OPENING).key
      ? repliesOf(spot.key, { [uciOf(`${OPENING} d3`)]: d3, [uciOf(`${OPENING} Nc3`)]: 1000 - d3 })
      : base.replies(spot),
});

/** 3% of White players play 6.Bg5 after 5.d3 Bc5, under the share floor: no set-up. */
const rareBg5: Answers = {
  ...known,
  replies: (spot) =>
    spot.key === reached(`${OPENING} d3 Bc5`).key
      ? repliesOf(spot.key, {
          [uciOf(`${OPENING} d3 Bc5 Be2`)]: 970,
          [uciOf(`${OPENING} d3 Bc5 Bg5`)]: 30,
        })
      : known.replies(spot),
};

/** A host per rating band: only the first band's games play 6.Bg5 often; every request goes to `heard`. */
const hosts = (heard: Request[] = [], first: Answers = known) =>
  RATING_BANDS.map((_, band) => fakeHost(band ? rareBg5 : first, heard));

type Sources = Parameters<typeof setupSources>;

/** `setupSources`' exits alone, as their line and reach. */
const exitsOf = async (lesson: Lesson, on: readonly FinderHost[], picks: Sources[2]) =>
  (await setupSources(lesson, on, picks)).flatMap(({ from, line, reach }) =>
    from === 'exit' ? [{ line, reach }] : [],
  );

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
    return repliesOf(
      spot.key,
      Object.fromEntries(Object.entries(played).map(([san, n]) => [uciOf(`${before} ${san}`), n])),
    );
  },
});

describe('setupSources, the exits', () => {
  it('finds the opponent moves off the guide that some band plays often, past where the lesson is picked', async () => {
    const exits = await exitsOf(exitLesson(), hosts(), [PICK]);
    // 5.Nc3 is the guide's; 5.d3 leaves it in 60% of games.
    expect(exits).toEqual([{ line: reached(`${OPENING} d3`).line, reach: 0.6 }]);
  });

  it('leaves out a move under the share floor', async () => {
    // 4% play 5.d3, however many games reach it.
    const rare = RATING_BANDS.map(() => fakeHost(withD3(40)));
    expect(await exitsOf(exitLesson(), rare, [PICK])).toEqual([]);
  });

  it("reads Maia's estimate where too few games reach a position to judge by its counts", async () => {
    // Picked two plies earlier, the walk meets 4.Nxc6, whose replies no game counts.
    const before = PICK.slice(0, -2);
    expect(await exitsOf(exitLesson(), hosts(), [before])).toEqual([]);
    // Maia plays it every time, and past it, where the games along the way are too few too, 5.d3 60% of the time.
    const estimates: Record<string, Replies> = {
      [reached(OPENING.split(' ').slice(0, -2).join(' ')).key]: maiaReplies(
        { [PICK.at(-2)!]: 1 },
        1500,
      ),
      [reached(OPENING).key]: maiaReplies(
        {
          [uciOf(`${OPENING} d3`)]: 0.6,
          [uciOf(`${OPENING} Nc3`)]: 0.4,
        },
        1500,
      ),
    };
    const maia: Answers = {
      ...known,
      estimate: (spot) => estimates[spot.key] ?? known.estimate(spot),
    };
    expect(await exitsOf(exitLesson(), hosts([], maia), [before])).toEqual([
      { line: reached(`${OPENING} d3`).line, reach: 0.6 },
    ]);
  });

  it('leaves out an exit too few games reach, however often it is played there', async () => {
    // 5.d3 is played in 60% of games there, but only 1% get there by the guide's 4.Nxc6: 4.d4 leaves first.
    const few: Answers = {
      ...known,
      estimate: (spot) =>
        spot.key === reached(OPENING.split(' ').slice(0, -2).join(' ')).key
          ? maiaReplies({ [PICK.at(-2)!]: 0.01, [uciOf('e4 e5 Nf3 Nf6 Nxe5 Nc6 d4')]: 0.99 }, 1500)
          : known.estimate(spot),
    };
    expect(await exitsOf(exitLesson(), hosts([], few), [PICK.slice(0, -2)])).toEqual([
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
          1500,
        ),
    };
    const picks = [reached('Nf3').line, reached('d4').line];
    expect(await exitsOf(lesson, [fakeHost(answers)], picks)).toEqual([]);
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
    const exits = await exitsOf(lesson, [fakeHost(first), fakeHost(second)], [[]]);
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
    expect(await exitsOf(lesson, [fakeHost(answers)], [[]])).toEqual([]);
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
    const exits = await exitsOf(lesson, [fakeHost(answers)], [[]]);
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
    const exits = await exitsOf(lesson, [fakeHost(answers)], picks);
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
    const exits = await exitsOf(lesson, [fakeHost(answers)], [[]]);
    expect(exits.map(({ reach }) => reach)).toEqual([0.5]);
  });

  it('asks nothing before where the lesson is picked', async () => {
    const heard: Request[] = [];
    await exitsOf(exitLesson(), hosts(heard), [PICK]);
    expect(new Set(heard.map(({ kind, spot }) => `${kind} ${spot.key}`))).toEqual(
      new Set([`replies ${reached(OPENING).key}`]),
    );
  });
});

describe('setupSources', () => {
  /** White's guide 1.Nf3 {d5, Nf6}: 2.g3 after 1...d5 (then 2...Nf6 3.Bg2), or 2.c4 after 1...Nf6. */
  const guide = () =>
    lessonFrom([
      ['', 'Nf3', true],
      ['Nf3', 'Nf6'],
      ['Nf3', 'd5'],
      ['Nf3 Nf6', 'c4', true],
      ['Nf3 d5', 'g3', true],
      ['Nf3 d5 g3', 'Nf6'],
      ['Nf3 d5 g3 Nf6', 'Bg2', true],
    ]);
  const ordered = async (lesson: Lesson, on: readonly FinderHost[], picks: Sources[2] = [[]]) =>
    (await setupSources(lesson, on, picks)).map(({ from, line, reach }) => [
      from,
      line.join(' '),
      Number(reach.toFixed(4)),
    ]);
  const line = (sans: string) => reached(sans).line.join(' ');

  it('puts book moves and exits in one order, most reached first', async () => {
    const games = counted({
      Nf3: { d5: 700, Nf6: 100, c5: 200 },
      'Nf3 d5 g3': { Nf6: 600, c6: 400 },
    });
    expect(await ordered(guide(), [fakeHost(games)])).toEqual([
      ['book', line('Nf3'), 1],
      ['book', line('Nf3 d5 g3'), 0.7],
      // Two moves deeper than 2.c4, but four times as many games get there.
      ['book', line('Nf3 d5 g3 Nf6 Bg2'), 0.42],
      ['exit', line('Nf3 d5 g3 c6'), 0.28],
      ['exit', line('Nf3 c5'), 0.2],
      ['book', line('Nf3 Nf6 c4'), 0.1],
    ]);
  });

  it('counts a source by the band that reaches it most', async () => {
    const band = (d5: number) => fakeHost(counted({ Nf3: { d5, Nf6: 1000 - d5 } }));
    const reaches = await ordered(guide(), [band(900), band(300)]);
    expect(reaches).toContainEqual(['book', line('Nf3 d5 g3'), 0.9]);
    expect(reaches).toContainEqual(['book', line('Nf3 Nf6 c4'), 0.7]);
  });

  it('puts the more common way into a position first where two book moves enter it', async () => {
    // 1.Nf3 d5 2.g3 Nf6 3.d4 and 1.Nf3 Nf6 2.d4 d5 3.g3 meet, and 90% of games come by 1...Nf6.
    const lesson = lessonFrom([
      ['', 'Nf3', true],
      ['Nf3', 'd5'],
      ['Nf3', 'Nf6'],
      ['Nf3 d5', 'g3', true],
      ['Nf3 Nf6', 'd4', true],
      ['Nf3 d5 g3', 'Nf6'],
      ['Nf3 Nf6 d4', 'd5'],
      ['Nf3 d5 g3 Nf6', 'd4', true],
      ['Nf3 Nf6 d4 d5', 'g3', true],
    ]);
    const games = counted({
      Nf3: { d5: 100, Nf6: 900 },
      'Nf3 d5 g3': { Nf6: 1000 },
      'Nf3 Nf6 d4': { d5: 1000 },
    });
    expect((await ordered(lesson, [fakeHost(games)])).slice(-2)).toEqual([
      ['book', line('Nf3 d5 g3'), 0.1],
      ['book', line('Nf3 d5 g3 Nf6 d4'), 0.1],
    ]);
    expect(await ordered(lesson, [fakeHost(games)])).toContainEqual([
      'book',
      line('Nf3 Nf6 d4 d5 g3'),
      0.9,
    ]);
  });

  it("takes Maia's share of the only reply listed where too few games count it, not a whole one", async () => {
    // After 2.g3 the guide lists only 2...Nf6, and no games are counted there.
    const uncounted: Answers = {
      ...counted({ Nf3: { d5: 500, Nf6: 500 } }),
      estimate: ({ key }) =>
        maiaReplies(
          key === reached('Nf3 d5 g3').key ? { [uciOf('Nf3 d5 g3 Nf6')]: 0.3 } : {},
          1500,
        ),
    };
    expect(await ordered(guide(), [fakeHost(uncounted)])).toContainEqual([
      'book',
      line('Nf3 d5 g3 Nf6 Bg2'),
      0.15,
    ]);
  });

  it('goes nearest the start first, then by line, where as many games get there', async () => {
    const none = fakeHost(counted({}));
    // Nobody is seen to answer 1.Nf3, so nothing past it is reached.
    expect(await ordered(guide(), [none])).toEqual([
      ['book', line('Nf3'), 1],
      ['book', line('Nf3 d5 g3'), 0],
      ['book', line('Nf3 Nf6 c4'), 0],
      ['book', line('Nf3 d5 g3 Nf6 Bg2'), 0],
    ]);
  });

  it('counts the book moves before the picks part as reached by every game', async () => {
    const games = counted({ 'Nf3 d5 g3': { Nf6: 600, c6: 400 } });
    // Picked by 2...Nf6 or 2...c6 after 1.Nf3 d5 2.g3: 1.Nf3 and 2.g3 come before.
    const picks = ['Nf3 d5 g3 Nf6', 'Nf3 d5 g3 c6'].map((sans) => reached(sans).line);
    expect(await ordered(guide(), [fakeHost(games)], picks)).toEqual([
      ['book', line('Nf3'), 1],
      ['book', line('Nf3 d5 g3'), 1],
      ['book', line('Nf3 d5 g3 Nf6 Bg2'), 0.6],
      ['book', line('Nf3 Nf6 c4'), 0],
    ]);
  });
});

describe('the set-up step past an exit', () => {
  it('measures the set-ups past an exit as the guide step measures a book move', async () => {
    const lesson = exitLesson();
    const { setups, skipped, asked } = await setupStep(lesson, hosts(), [PICK]);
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
    const { setups, bestPlay } = await setupStep(lesson, hosts(), [PICK]);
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

  it('passes over a set-up past an exit that needs a blunder of ours on the way or to enter it', async () => {
    const entering = async (evaluate: Evaluate) => {
      const on = RATING_BANDS.map(() => fakeHost(deeper, [], evaluate));
      const sources = await setupSources(exitLesson(), on, [PICK]);
      return sources.find(({ from }) => from === 'exit')!.entering(on, () => {}, false);
    };
    // 5...Bc5 enters one set-up, and 6...h5 another past it.
    const [bc5, h5] = [reached(`${OPENING} d3 Bc5`), reached(`${BE2} h5`)];
    const both = await entering(evenly);
    expect(new Set(both)).toEqual(new Set([bc5.line, h5.line]));
    /** Black's move into `key` gives away `loss` of its expected score. */
    const losing =
      (key: PositionKey, loss: number): Evaluate =>
      async (_, at) =>
        settledAnalysis({ score: at === key ? 0.5 + loss : 0.5, pawns: 0 });
    expect(await entering(losing(h5.key, 0.21))).toEqual([bc5.line]);
    expect(await entering(losing(bc5.key, 0.21))).toEqual([]);
    // A mistake stays: a sacrifice may cost that much for its trap.
    expect(await entering(losing(bc5.key, 0.19))).toEqual(both);
    // So does a line past a blunder in the guide, before the exit: the engine check judges those.
    expect(await entering(losing(reached(OPENING).key, 0.21))).toEqual(both);
  });

  it('takes the next best set-up past an exit in place of one a blunder enters', async () => {
    // 5...Bc5 enters one set-up, 6...h5 another, and past it 7...Qd6 and the worse 7...Qe7 one each.
    const four = answering(stafford);
    const castlesIntoMate = (line: string, best: string) => {
      four.games(line, { [best]: 600, 'O-O': 400 });
      four.lines(line, [[best, 0.55]]);
      four.lines(`${line} O-O`, [['Ng4', '#-4']]);
    };
    const c3 = `${BE2} h5 c3`;
    four.lines(BE2, [['h5', 0.55]]);
    castlesIntoMate(`${BE2} h5`, 'c3');
    four.lines(c3, [
      ['Qd6', 0.55],
      ['Qe7', 0.6],
    ]);
    for (const queen of ['Qd6', 'Qe7']) castlesIntoMate(`${c3} ${queen}`, 'Nd2');
    const entering = async (evaluate: Evaluate) => {
      const on = [fakeHost(four.answers, [], evaluate)];
      const sources = await setupSources(exitLesson(), on, [PICK]);
      return sources.find(({ from }) => from === 'exit')!.entering(on, () => {}, false);
    };
    const [bc5, h5, qd6, qe7] = [`${OPENING} d3 Bc5`, `${BE2} h5`, `${c3} Qd6`, `${c3} Qe7`].map(
      reached,
    );
    expect(await entering(evenly)).toEqual([bc5.line, h5.line, qd6.line]);
    const blunderingQd6: Evaluate = async (_, at) =>
      settledAnalysis({ score: at === qd6.key ? 1 : 0.5, pawns: 0 });
    expect(await entering(blunderingQd6)).toEqual([bc5.line, h5.line, qe7.line]);
  });

  it('measures the same with scouts, which ask ahead in every band', async () => {
    const alone = await setupStep(exitLesson(), hosts(), [PICK]);
    const scouted: Request[] = [];
    const withScouts = await setupStep(exitLesson(), hosts(), [PICK], {
      scouts: () => hosts(scouted),
    });
    expect(withScouts).toEqual(alone);
    // The scouts asked for the estimate past the exit before the measure did.
    expect(scouted.some(({ kind }) => kind === 'sketch')).toBe(true);
  });
});
