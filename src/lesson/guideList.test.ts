import { describe, expect, it } from '@jest/globals';

import { ADVANCE, MAIN, SAMPLE, uciLine, WITH_RARE } from '@/lesson/lesson.fixture';
import { lessonIndex } from '@/lesson/openings';
import { positionHash } from '@/progress/progress';

import { candidateWords } from './candidateWords';
import { guidance } from './guidance';
import { guideList } from './guideList';
import { rowMarks } from './marks';
import { lessonView } from './view';

const SWITCHES = { auto: false, showMoves: true, showTraps: true } as const;
const index = lessonIndex([SAMPLE]);
/** After 3.e5, where the learner picks Black's move. */
const ADVANCE_LINE = uciLine(...ADVANCE);
const viewAt = (line: string[], lesson = SAMPLE) =>
  lessonView({ lesson, line, ply: line.length, opponent: 1500 });
const listAt = (
  line: string[],
  {
    lesson = SAMPLE,
    progress = {},
    learner = SAMPLE.side,
    played,
  }: Partial<Parameters<typeof guideList>[0]> = {},
) =>
  guideList({
    lesson,
    index,
    view: viewAt(line, lesson),
    line,
    learner,
    opponent: 1500,
    switches: SWITCHES,
    progress,
    verdicts: new Map(),
    played,
  });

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

  it("marks its rows by the learner's progress in the lesson, as the lesson's list does", () => {
    const view = viewAt(ADVANCE_LINE);
    const seen = { seen: view.candidates.map(({ next }) => positionHash(next)), passed: [] };
    const { marks } = listAt(ADVANCE_LINE, { progress: { [SAMPLE.id]: seen } });
    expect(marks).toEqual(rowMarks(SAMPLE, seen, view));
    expect(marks.size).toBeGreaterThan(0);
  });

  it('says where each row leads, as the lesson says it', () => {
    const view = viewAt(ADVANCE_LINE);
    const words = candidateWords({
      lesson: SAMPLE,
      index,
      view,
      line: ADVANCE_LINE,
      learner: SAMPLE.side,
      picking: false,
    });
    const list = listAt(ADVANCE_LINE);
    expect(list.candidates.map(list.leadsTo)).toEqual(list.candidates.map(words.leadsTo));
  });
});
