import { describe, expect, it } from '@jest/globals';

import { testLesson } from './fixture';
import { reconsiderPage } from './report';

describe('reconsiderPage', () => {
  it("links each trap to the live lesson at its mistake, with why it went and the guide's words", () => {
    const page = reconsiderPage(testLesson({}), [
      {
        mark: 'unused',
        line: '1.d4',
        study: '1...e5 2.dxe5',
        moves: ['d2d4', 'e7e5', 'd4e5'],
        ply: 2,
        reason: 'is good',
        guide: 'A Guide',
        words: '1...e5? loses a pawn.\n\nWhite takes it.',
      },
    ]);
    expect(page).toBe(
      [
        '# Test: traps to reconsider',
        '',
        "Traps a guide draws whose mark the importer took off, with the guide's words, for a person to judge. Each import of the lesson writes this page again.",
        '',
        '## [1.d4 1...e5 2.dxe5](https://ntucker.github.io/chess/lesson/test?moves=d2d4%20e7e5%20d4e5&ply=2)',
        '',
        'Stockfish: is good. A Guide says:',
        '',
        '> 1...e5? loses a pawn.',
        '>',
        '> White takes it.',
        '',
      ].join('\n'),
    );
  });
});
