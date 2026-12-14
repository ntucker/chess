import { describe, expect, it } from '@jest/globals';

import { ADVANCE, SAMPLE, uciLine } from '@/lesson/lesson.fixture';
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
const ADVANCED = uciLine(...ADVANCE);
const viewAt = (line: string[]) =>
  lessonView({ lesson: SAMPLE, line, ply: line.length, opponent: 1500 });
const listAt = (line: string[], progress = {}) =>
  guideList({
    lesson: SAMPLE,
    index,
    view: viewAt(line),
    line,
    opponent: 1500,
    switches: SWITCHES,
    progress,
    verdicts: new Map(),
  });

describe('guideList', () => {
  it("lists what Explore lists at the position: the learner's candidates", () => {
    const view = viewAt(ADVANCED);
    const shown = guidance({
      view,
      mode: 'explore',
      switches: SWITCHES,
      picking: false,
      engine: { verdicts: new Map() },
    });
    const list = listAt(ADVANCED);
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

  it("marks its rows by the learner's progress in the lesson, as the lesson's list does", () => {
    const view = viewAt(ADVANCED);
    const seen = { seen: view.candidates.map(({ next }) => positionHash(next)), passed: [] };
    const { marks } = listAt(ADVANCED, { [SAMPLE.id]: seen });
    expect(marks).toEqual(rowMarks(SAMPLE, seen, view));
    expect(marks.size).toBeGreaterThan(0);
  });

  it('says where each row leads, as the lesson says it', () => {
    const view = viewAt(ADVANCED);
    const words = candidateWords({ lesson: SAMPLE, index, view, line: ADVANCED, picking: false });
    const list = listAt(ADVANCED);
    expect(list.candidates.map(list.leadsTo)).toEqual(list.candidates.map(words.leadsTo));
  });
});
