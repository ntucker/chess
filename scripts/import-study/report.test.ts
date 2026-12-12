import { describe, expect, it } from '@jest/globals';

import { keyAfter } from '@/lesson/lesson.fixture';

import { at, testLesson } from './fixture';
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
    const kept = {
      text: '2.c4 drops a pawn.',
      ideas: [{ type: 'mistake' as const, move: 'c2c4' }],
    };
    const page = reconsiderPage(
      // One kept note sits on 1...d5, the move into the trap's position, the other on that position.
      testLesson({
        [keyAfter('d4')]: at([{ uci: 'd7d5', notes: [kept] }]),
        [keyAfter('d4', 'd5')]: at([{ uci: 'c2c4' }], [{ ...kept, text: '2.c4 loses.' }]),
      }),
      [{ ...trap, board: { moves: ['d2d4', 'e7e5', 'd4e5'], ply: 2 } }],
      [
        {
          mark: `${keyAfter('d4', 'd5')} c2c4`,
          moves: ['d2d4', 'd7d5', 'c2c4'],
          said: 'equal',
          engine: 'blackClearly',
          droppedNotes: ['2.c4 is level.'],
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
        '### [1.d4 e5 2.dxe5](https://ntucker.github.io/chess/lesson/test?moves=d2d4+e7e5+d4e5&ply=2)',
        '',
        'Why its mark went: is good. A Guide says:',
        '',
        '> 1...e5? loses a pawn.',
        '>',
        '> White takes it.',
        '',
        '## Verdicts Stockfish corrected',
        '',
        "The trap holds; only the verdict written for where its line ends was wrong, so it takes Stockfish's.",
        '',
        '- [1.d4 d5 2.c4](https://ntucker.github.io/chess/lesson/test?moves=d2d4+d7d5+c2c4): the guide said equal, Stockfish Black clearly better.',
        '',
        '  A note the lesson keeps:',
        '',
        '  > 2.c4 loses.',
        '',
        '  A note the lesson keeps:',
        '',
        '  > 2.c4 drops a pawn.',
        '',
        "  A note that went for repeating the guide's side:",
        '',
        '  > 2.c4 is level.',
        '',
      ].join('\n'),
    );
  });

  it('names a trap no line of the lesson reaches without a link', () => {
    // Unreached, the trap has no line before it (settleMistakes writes '').
    expect(reconsiderPage(testLesson({}), [{ ...trap, line: '' }], [])).toContain(
      '### 1...e5 2.dxe5 (no line of the lesson reaches it)\n',
    );
  });

  it('lists only the corrected verdicts where no mark went', () => {
    const page = reconsiderPage(
      testLesson({}),
      [],
      [
        {
          mark: 'unused',
          moves: ['d2d4', 'e7e5'],
          said: 'equal',
          engine: 'whiteWinning',
          droppedNotes: [],
        },
      ],
    );
    expect(page).not.toContain('## Marks that went');
    expect(page).toContain(
      '- [1.d4 e5](https://ntucker.github.io/chess/lesson/test?moves=d2d4+e7e5): the guide said equal, Stockfish White winning.\n',
    );
  });

  it('is no page when nothing changed', () => {
    expect(reconsiderPage(testLesson({}), [], [])).toBeUndefined();
  });
});
