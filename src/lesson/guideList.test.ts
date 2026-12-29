import { describe, expect, it } from '@jest/globals';

import { ADVANCE, MAIN, SAMPLE, uci, uciLine, WITH_RARE } from '@/lesson/lesson.fixture';
import { lessonIndex } from '@/lesson/openings';
import type { ProfileGames } from '@/profile/profile';
import { game, profileOf } from '@/profile/profile.fixture';
import { positionHash, UNTOUCHED } from '@/progress/progress';

import { candidateWords } from './candidateWords';
import { guidance, stepRows } from './guidance';
import { guideList, listProps } from './guideList';
import { rowMarks } from './marks';
import type { TrapStep } from './opportunityGuide';
import { engineCandidates, shareSource } from './select';
import { againstPerson, lessonView } from './view';

const EVEN = { score: 0.5, pawns: 0 };
const SWITCHES = { auto: false, showMoves: true, showTraps: true } as const;
const index = lessonIndex([SAMPLE]);
/** After 3.e5, where the learner picks Black's move. */
const ADVANCE_LINE = uciLine(...ADVANCE);
const viewAt = (line: string[], lesson = SAMPLE, profile?: ProfileGames) => {
  const at = { lesson, line, ply: line.length, opponent: 1500 } as const;
  return profile ? againstPerson(lessonView(at), at.opponent, profile) : lessonView(at);
};
const guideListAt = (
  line: string[],
  {
    lesson = SAMPLE,
    progress = UNTOUCHED,
    learner = SAMPLE.side,
    ...rest
  }: Partial<Parameters<typeof guideList>[0]> = {},
) =>
  guideList({
    lesson,
    index,
    view: viewAt(line, lesson),
    learner,
    opponent: 1500,
    picking: false,
    switches: SWITCHES,
    progress,
    verdicts: new Map(),
    book: new Map(),
    person: undefined,
    ...rest,
  });
/** The list where it has moves to list. */
const listAt = (...at: Parameters<typeof guideListAt>) => guideListAt(...at)!;

/** After 3.e5: 3...h6, no guide move, sets a trap, and 3...c5 leads to one. */
const C5 = uci(...ADVANCE, 'c5');
const H6 = uci(...ADVANCE, 'h6');
const STEPS = new Map<string, TrapStep>([
  [C5, { kind: 'leads', to: 'elsewhere' }],
  [H6, { kind: 'enters', to: 'elsewhere' }],
]);

describe('guideList', () => {
  it("lists what Explore lists at the position: the learner's candidates", () => {
    const view = viewAt(ADVANCE_LINE);
    const shown = guidance({
      view,
      mode: 'explore',
      switches: SWITCHES,
      picking: false,
      engine: { verdicts: new Map() },
    });
    const list = listAt(ADVANCE_LINE);
    expect(list.candidates).toEqual(shown.candidates);
    expect(list.rare).toEqual(shown.rare);
    expect(list).toMatchObject({ heading: 'Your candidates', position: view.key });
  });

  it("names the rival's moves as theirs", () => {
    expect(listAt(uciLine(...ADVANCE, 'Bf5'))).toMatchObject({
      heading: 'likely replies',
      owner: 'White',
    });
  });

  it("names a person's replies as theirs, saying which leave the guide in any list", () => {
    const line = uciLine(...MAIN);
    const ned = profileOf(...['e5', 'f3'].map((san) => game('white', ...MAIN, san)));
    const list = listAt(line, { view: viewAt(line, SAMPLE, ned) });
    expect(list).toMatchObject({ owner: 'Ned', theirs: { name: 'Ned', games: 2 } });
    const [e5, f3, unplayed] = list.candidates;
    expect([e5, f3].map(({ san }) => san)).toEqual(['e5', 'f3']);
    expect(list.main).toBe(e5);
    expect(list.leadsTo(f3)).toBe('Leaves the guide');
    expect([e5, f3, unplayed].map(list.leadsAlways)).toEqual([false, true, false]);
  });

  it("lists a person's moves past the guide, none said to leave it", () => {
    const line = [...ADVANCE_LINE, H6];
    const ned = profileOf(game('white', ...ADVANCE, 'h6', 'f4'));
    const list = listAt(line, { view: viewAt(line, SAMPLE, ned) });
    expect(list).toMatchObject({ heading: 'likely replies', owner: 'Ned' });
    expect(list.leadsTo(list.candidates[0])).toBeUndefined();
  });

  it("names the lesson side's candidates by colour for a learner of the other side", () => {
    expect(listAt(ADVANCE_LINE, { learner: 'white' })).toMatchObject({
      heading: 'candidates',
      owner: 'Black',
    });
  });

  it('lists a rare move played with the common rows, its rare mark kept', () => {
    // h3, a3, g3 and b3 are White's rare replies to 2...d5 there.
    const line = uciLine(...MAIN);
    const [rare, ...rarer] = listAt(line, { lesson: WITH_RARE }).rare;
    const list = listAt(line, { lesson: WITH_RARE, played: rare.move.uci });
    expect(list.candidates.at(-1)).toEqual(rare);
    expect(list.rare).toEqual(rarer);
    expect(list.played).toBe(rare.move.uci);
  });

  it("marks its rows by the learner's progress, as the lesson's list does", () => {
    const view = viewAt(ADVANCE_LINE);
    const seen = { seen: view.candidates.map(({ next }) => positionHash(next)), passed: [] };
    const { marks } = listAt(ADVANCE_LINE, { progress: seen });
    expect(marks).toEqual(rowMarks(SAMPLE.side, seen, view));
    expect(marks.size).toBeGreaterThan(0);
  });

  it("carries the opportunities' steps, and the rows only they list", () => {
    const view = viewAt(ADVANCE_LINE);
    const rows = stepRows(view.key, STEPS, view.candidates);
    const list = listAt(ADVANCE_LINE, { steps: STEPS, stepRows: rows });
    expect(list.steps).toEqual(STEPS);
    expect(list.stepRows.map(({ san }) => san)).toEqual(['h6']);
    expect(list.trapsBy).toBeUndefined();
    expect(listAt(ADVANCE_LINE, { learner: 'white' }).trapsBy).toBe('black');
  });

  it("past the guide's moves lists only the opportunities' rows, and nothing without any", () => {
    // 3...h6 leaves the guide; 4.Nf3 there.
    const line = uciLine(...ADVANCE, 'h6');
    const nf3 = uci(...ADVANCE, 'h6', 'Nf3');
    const steps = new Map<string, TrapStep>([
      [nf3, { kind: 'reply', among: [], mates: false, best: false }],
    ]);
    const rows = stepRows(viewAt(line).key, steps, []);
    const list = listAt(line, { steps, stepRows: rows });
    expect(list.candidates).toEqual([]);
    expect(list.stepRows).toEqual(rows);
    // Not "Leaves the guide", which it already has.
    expect(list.leadsTo(rows[0])).toBeUndefined();
    expect(list.leadsAlways(rows[0])).toBe(true);
    // Not "Black's likely replies": only the traps' moves.
    expect(list).toMatchObject({ heading: "Moves in the lesson's traps" });
    expect(list.owner).toBeUndefined();
    expect(guideListAt(line)).toBeUndefined();
  });

  it('says where each row leads, as the lesson says it', () => {
    const view = viewAt(ADVANCE_LINE);
    const words = candidateWords({
      lesson: SAMPLE,
      index,
      view,
      learner: SAMPLE.side,
      picking: false,
    });
    const list = listAt(ADVANCE_LINE);
    expect(list.candidates.map(list.leadsTo)).toEqual(list.candidates.map(words.inGuide.leadsTo));
  });
});

describe('listProps', () => {
  const stepsHeading = { heading: 'Their traps', owner: undefined };
  /** What Explore lists after `line`, with `top` as Stockfish's moves, `marked` in place of what `guidance` marks. */
  const propsAt = (
    line: string[],
    top: string[],
    rest: Partial<Parameters<typeof guidance>[0]> = {},
    marked: Partial<ReturnType<typeof guidance>> = {},
  ) => {
    const view = viewAt(line);
    const words = candidateWords({
      lesson: SAMPLE,
      index,
      view,
      learner: SAMPLE.side,
      picking: false,
    });
    const best = top.at(0);
    const rows = engineCandidates(
      view.key,
      top.map((uci) => ({ uci, evaluation: EVEN })),
    );
    return listProps({
      shown: {
        ...guidance({
          view,
          mode: 'explore',
          switches: SWITCHES,
          picking: false,
          engine: { best, final: true, top: rows, verdicts: new Map() },
          ...rest,
        }),
        ...marked,
      },
      words,
      stepsHeading,
      book: new Map(),
      person: undefined,
      lesson: SAMPLE,
      learner: SAMPLE.side,
      opponent: 1500,
      view,
      marks: new Map(),
    });
  };
  const OFF = uciLine(...ADVANCE, 'h6');
  const NF3 = uci(...ADVANCE, 'h6', 'Nf3');

  it("lists Stockfish's best after the guide's moves", () => {
    const line = uciLine(...ADVANCE, 'Bf5');
    const list = propsAt(line, [uci(...ADVANCE, 'Bf5', 'h3')])!;
    expect(list).toMatchObject({ heading: 'likely replies', engineBest: { san: 'h3' } });
  });

  it("past the guide's moves lists Stockfish's alone, its best the main one", () => {
    const list = propsAt(OFF, [NF3, uci(...ADVANCE, 'h6', 'Bd3')])!;
    expect(list).toMatchObject({ heading: 'top moves', owner: 'Stockfish' });
    expect(list.leadsAlways(list.candidates[0])).toBe(true);
    expect(list.candidates.map(({ san }) => san)).toEqual(['Nf3', 'Bd3']);
    expect(list.main).toBe(list.candidates[0]);
    expect(list.engineBest).toBeUndefined();
  });

  it("carries what `guidance` marks among the guide's moves, and whose games their shares count", () => {
    const { candidates } = viewAt(ADVANCE_LINE);
    // Not the list's first move, which it could be by its order alone.
    const shown = {
      main: candidates[1],
      opportunities: new Set([candidates[0].move.uci]),
    };
    const list = propsAt(ADVANCE_LINE, [], {}, shown)!;
    expect(list.main).toBe(shown.main);
    expect(list.opportunities).toBe(shown.opportunities);
    expect(list.shareTip).toBe(shareSource(SAMPLE, 1500));
    expect(list.shareTip).toBeDefined();
  });

  it("heads the opportunities' rows alone with `stepsHeading`, and lists nothing without any", () => {
    const steps = new Map<string, TrapStep>([
      [NF3, { kind: 'reply', among: [], mates: false, best: false }],
    ]);
    const rows = stepRows(viewAt(OFF).key, steps, []);
    expect(propsAt(OFF, [], { steps, stepRows: rows })).toMatchObject({
      ...stepsHeading,
      candidates: [],
      stepRows: rows,
    });
    expect(propsAt(OFF, [])).toBeUndefined();
  });
});
