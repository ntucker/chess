import { describe, expect, it } from '@jest/globals';

import { ADVANCE, SAMPLE, uciLine } from '@/lesson/lesson.fixture';
import { lessonIndex } from '@/lesson/openings';

import { guidance } from './guidance';
import { guideList } from './guideList';
import { lessonView } from './view';

const SWITCHES = { auto: false, showMoves: true, showTraps: true } as const;
const index = lessonIndex([SAMPLE]);
const listAt = (line: string[]) =>
  guideList({ lesson: SAMPLE, index, line, opponent: 1500, switches: SWITCHES, progress: {} });

describe('guideList', () => {
  it("lists what Explore lists at the position: the learner's candidates", () => {
    const line = uciLine(...ADVANCE);
    const view = lessonView({ lesson: SAMPLE, line, ply: line.length, opponent: 1500 });
    const shown = guidance({ view, mode: 'explore', switches: SWITCHES, picking: false });
    const list = listAt(line);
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
});
