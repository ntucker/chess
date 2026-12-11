import { describe, expect, it } from '@jest/globals';

import { checkLesson } from '@/lesson/check';
import { withBestPlay, writeSetups } from '@/lesson/finds';
import type { Lesson, LessonPosition, PositionKey } from '@/lesson/lesson';
import { RATING_BANDS } from '@/lichess/explorer';
import { MIN_GAMES } from '@/opportunity/limits';
import { at as reached } from '@/opportunity/opportunity.fixture';
import { known, OPENING } from '@/opportunity/setups.fixture';
import { type Answers, maiaReplies, repliesFrom, type Request } from '@/opportunity/walk';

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
    // Maia plays it every time.
    const maia: Answers = {
      ...known,
      estimate: (spot) =>
        spot.key === reached(OPENING.split(' ').slice(0, -2).join(' ')).key
          ? maiaReplies({ [PICK.at(-2)!]: 1 })
          : known.estimate(spot),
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

  it('skips a set-up already measured, and the exits past its budget', async () => {
    const lesson = exitLesson();
    const known = new Set([reached(`${OPENING} d3 Bc5`).key]);
    expect((await exitSetups(lesson, hosts(), { picks: [PICK], known })).setups).toEqual([]);
    const spent = await exitSetups(lesson, hosts(), { picks: [PICK], budget: 0 });
    expect(spent.setups).toEqual([]);
    expect(spent.skipped).toEqual([reached(`${OPENING} d3`).line]);
  });
});
