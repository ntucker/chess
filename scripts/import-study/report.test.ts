import { describe, expect, it } from '@jest/globals';

import { testLesson } from './fixture';
import { reconsiderPage } from './report';

describe('reconsiderPage', () => {
  const trap = {
    mark: 'unused',
    line: '1.d4',
    study: '1...e5 2.dxe5',
    reason: 'is good',
    guide: 'A Guide',
    words: '1...e5? loses a pawn.\n\nWhite takes it.',
  };

  it("links each trap to the live lesson at its mistake, with why it went and the guide's words, and each corrected verdict", () => {
    const page = reconsiderPage(
      testLesson({}),
      [{ ...trap, board: { moves: ['d2d4', 'e7e5', 'd4e5'], ply: 2 } }],
      [
        {
          mark: 'unused',
          line: '1.d4 d5',
          move: 'c4',
          moves: ['d2d4', 'd7d5', 'c2c4'],
          said: 'equal',
          engine: 'blackClearly',
        },
      ],
    );
    expect(page).toBe(
      [
        '# Test: traps to reconsider',
        '',
        'What the importer changed in the traps the guides draw, for a person to judge. Each import of the lesson writes this page again.',
        '',
        '## Marks that went',
        '',
        "With the guide's words that draw each.",
        '',
        '### [1.d4 1...e5 2.dxe5](https://ntucker.github.io/chess/lesson/test?moves=d2d4+e7e5+d4e5&ply=2)',
        '',
        'Why its mark went: is good. A Guide says:',
        '',
        '> 1...e5? loses a pawn.',
        '>',
        '> White takes it.',
        '',
        '## Verdicts Stockfish corrected',
        '',
        'The trap holds; only how far ahead it leaves the punishing side was wrong.',
        '',
        '- [1.d4 d5 c4](https://ntucker.github.io/chess/lesson/test?moves=d2d4+d7d5+c2c4): the guide said equal, Stockfish blackClearly.',
        '',
      ].join('\n'),
    );
  });

  it('names a trap no line of the lesson reaches without a link', () => {
    // Unreached, the trap has no line before it (settleMistakes writes '').
    expect(reconsiderPage(testLesson({}), [{ ...trap, line: '' }], [])).toContain(
      '### 1...e5 2.dxe5\n',
    );
  });

  it('is no page when nothing changed', () => {
    expect(reconsiderPage(testLesson({}), [], [])).toBeUndefined();
  });
});
