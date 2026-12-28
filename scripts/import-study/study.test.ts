import { describe, expect, it } from '@jest/globals';

import { positionKey } from '@/game/replay';
import { keyAfter, uciLine } from '@/lesson/lesson.fixture';

import {
  chapterMoves,
  isDubious,
  mainLine,
  parseStudy,
  withNamedFrom,
  withoutLeadComments,
  trapPosition,
  videoMoment,
  withoutComments,
  withoutLines,
  withReplies,
  withTrapStarts,
} from './study';

const AFTER_NF6 = 'rnbqkb1r/ppp1pppp/5n2/3p4/3P1B2/8/PPP1PPPP/RN1QKBNR w KQkq - 2 3';

const chapter = (title: string, moves: string, fen?: string) =>
  [
    `[Event "Study: ${title}"]`,
    `[ChapterName "${title}"]`,
    ...(fen ? ['[SetUp "1"]', `[FEN "${fen}"]`] : []),
    '',
    moves,
    '',
  ].join('\n');

describe('videoMoment', () => {
  it.each([
    ['[%ts 5:12] The bishop eyes f7.', 312],
    ['The bishop eyes f7. [%ts 1:02:05]', 3725],
  ])('reads the time out of %s', (comment, at) => {
    expect(videoMoment(comment)).toEqual({ text: 'The bishop eyes f7.', at });
  });

  it.each(['[%ts 312] Too short.', '[%ts 5:72] No such second.', '[%ts 1:00] [%ts 2:00] Two.'])(
    'refuses a time it cannot read in %s, which the learner would see',
    (comment) => {
      expect(() => videoMoment(comment)).toThrow(/Cannot read the video time/);
    },
  );

  it('leaves a comment without one as it is', () => {
    expect(videoMoment('The bishop eyes f7.')).toEqual({
      text: 'The bishop eyes f7.',
      at: undefined,
    });
  });
});

describe('parseStudy', () => {
  it("keeps a comment's video time apart from its words", () => {
    const [{ moves }] = parseStudy('1. e4 { [%ts 0:38] White takes the centre. } *', () => true);
    expect(moves[0]).toMatchObject({ comment: 'White takes the centre.', watch: 38 });
  });

  it('writes castling in a comment with letters', () => {
    const [{ moves }] = parseStudy(
      '1. e4 { Later 5.0-0 and 6.0-0-0 are both fine. } *',
      () => true,
    );
    expect(moves[0].comment).toBe('Later 5.O-O and 6.O-O-O are both fine.');
  });

  it("joins a chapter set up where an earlier one's moves reach to those moves, without their comments", () => {
    const pgn = [
      chapter('London', '1. d4 d5 2. Bf4 { The London. } Nf6 *'),
      chapter('Main line', '3. e3 { Solid. } c5 *', AFTER_NF6),
    ].join('\n');
    const [first, joined] = parseStudy(pgn, () => true);
    expect(positionKey(joined.start)).toBe(positionKey(first.start));
    const line = [...mainLine(joined.moves[0])];
    expect(line.map(({ uci }) => uci)).toEqual(uciLine('d4', 'd5', 'Bf4', 'Nf6', 'e3', 'c5'));
    expect(line.map(({ comment }) => comment)).toEqual(['', '', '', '', 'Solid.', '']);
    expect(line.map(({ ply }) => ply)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(line[4].parent).toBe(line[3]);
    // The earlier chapter keeps its own moves and comments.
    expect([...mainLine(first.moves[0])][2].comment).toBe('The London.');
  });

  it('keeps a dubious move dubious in the moves it joins through', () => {
    const pgn = [
      chapter('London', '1. d4 d5 2. Bf4?! Nf6 *'),
      chapter('Main line', '3. e3 c5 *', AFTER_NF6),
    ].join('\n');
    const [, joined] = parseStudy(pgn, () => true);
    expect(isDubious([...mainLine(joined.moves[0])][2])).toBe(true);
  });

  it('joins a chapter set up where only a later chapter goes, keeping study order', () => {
    const pgn = [
      chapter('London', '1. d4 d5 *'),
      chapter('Main line', '3. e3 { Solid. } c5 *', AFTER_NF6),
      chapter('Bf4', '1. d4 d5 2. Bf4 Nf6 *'),
    ].join('\n');
    const chapters = parseStudy(pgn, () => true);
    expect(chapters.map(({ title }) => title)).toEqual(['London', 'Main line', 'Bf4']);
    const joined = chapters[1];
    expect(positionKey(joined.start)).toBe(positionKey(chapters[0].start));
    expect([...mainLine(joined.moves[0])].map(({ uci }) => uci)).toEqual(
      uciLine('d4', 'd5', 'Bf4', 'Nf6', 'e3', 'c5'),
    );
  });

  it('joins a chapter that waits on another waiting chapter, or comes first in the study', () => {
    const AFTER_E3 = 'rnbqkb1r/ppp1pppp/5n2/3p4/3P1B2/4P3/PPP2PPP/RN1QKBNR b KQkq - 0 3';
    const pgn = [
      chapter('After e3', '3... c5 *', AFTER_E3),
      chapter('Main line', '3. e3 { Solid. } e6 *', AFTER_NF6),
      chapter('London', '1. d4 d5 *'),
      chapter('Bf4', '1. d4 d5 2. Bf4 Nf6 *'),
    ].join('\n');
    const chapters = parseStudy(pgn, () => true);
    expect(chapters.map(({ title }) => title)).toEqual(['After e3', 'Main line', 'London', 'Bf4']);
    for (const one of chapters) expect(one.start.fullmoves).toBe(1);
    expect([...mainLine(chapters[0].moves[0])].map(({ uci }) => uci)).toEqual(
      uciLine('d4', 'd5', 'Bf4', 'Nf6', 'e3', 'c5'),
    );
  });

  it('never reads the position of a chapter it leaves out', () => {
    const pgn = [
      chapter('London', '1. d4 d5 *'),
      chapter('Thanks', '*', '8/8/8/8/8/8/8/8 w - - 0 1'),
    ].join('\n');
    expect(parseStudy(pgn, (title) => title !== 'Thanks').map(({ title }) => title)).toEqual([
      'London',
    ]);
  });

  it('keeps a chapter set up where no earlier chapter goes', () => {
    const pgn = [
      chapter('London', '1. d4 d5 *'),
      chapter('Elsewhere', '3. e3 c5 *', AFTER_NF6),
    ].join('\n');
    const [, kept] = parseStudy(pgn, () => true);
    expect(kept.start.fullmoves).toBe(3);
    expect(kept.moves[0].uci).toBe('e2e3');
  });
});

describe('side-line introductions', () => {
  const commentOn = (pgn: string, sans: string[], title?: string) => {
    const chapters = parseStudy(pgn, () => true);
    const chapter =
      title === undefined ? chapters.at(-1) : chapters.find((one) => one.title === title);
    if (!chapter) throw new Error(`No chapter ${title}`);
    return [...chapterMoves(chapter)]
      .filter((move) => sans.includes(move.san))
      .map(({ san, comment }) => [san, comment]);
  };

  it("moves a side line's comment to the move it names where the line leaves earlier chapters", () => {
    const pgn = [
      chapter('Main line', '1. d4 d5 2. Bf4 e6 *'),
      chapter(
        'c5',
        '1. d4 Nf6 (1... d5 { Before Nf6 c5, its little brother. } 2. Bf4 c5 3. e3) 2. Bf4 *',
      ),
    ].join('\n');
    expect(commentOn(pgn, ['d5', 'c5'])).toEqual([
      ['d5', ''],
      ['c5', 'Before Nf6 c5, its little brother.'],
    ]);
  });

  it("moves a side line's video time with its comment", () => {
    const pgn = [
      chapter('Main line', '1. d4 d5 2. Bf4 e6 *'),
      chapter(
        'c5',
        '1. d4 Nf6 (1... d5 { [%ts 1:05] Before Nf6 c5, its little brother. } 2. Bf4 c5 3. e3) 2. Bf4 *',
      ),
    ].join('\n');
    const chapters = parseStudy(pgn, () => true);
    const moves = [...chapterMoves(chapters.at(-1)!)].filter(({ san }) =>
      ['d5', 'c5'].includes(san),
    );
    expect(moves.map(({ san, watch }) => [san, watch])).toEqual([
      ['d5', undefined],
      ['c5', 65],
    ]);
  });

  it('reads a named move numbered up to two off, as studies often are, but not three', () => {
    const intro = (number: string) =>
      [
        chapter('Main line', '1. d4 d5 2. Bf4 e6 *'),
        chapter('c5', `1. d4 Nf6 (1... d5 { Then ${number}...c5 comes. } 2. Bf4 c5) 2. Bf4 *`),
      ].join('\n');
    // c5 is 2...c5: "4...c5" is two off, "5...c5" three.
    expect(commentOn(intro('4'), ['c5'])).toEqual([['c5', 'Then 4...c5 comes.']]);
    expect(commentOn(intro('5'), ['c5'])).toEqual([['c5', '']]);
  });

  it('leaves a comment that does not name that move, or opens no side line', () => {
    const pgn = [
      chapter('Main line', '1. d4 d5 2. Bf4 e6 *'),
      chapter('c5', '1. d4 Nf6 (1... d5 { A solid reply. } 2. Bf4 c5) 2. Bf4 *'),
      chapter('Again', '1. d4 d5 { Before Nf6 c5. } 2. Bf4 c5 *'),
    ].join('\n');
    const chapters = parseStudy(pgn, () => true);
    const comments = chapters
      .slice(1)
      .map((one) =>
        [...chapterMoves(one)]
          .filter((move) => move.comment)
          .map(({ san, comment }) => [san, comment]),
      );
    expect(comments).toEqual([[['d5', 'A solid reply.']], [['d5', 'Before Nf6 c5.']]]);
  });

  it('reads intros against earlier chapters in the study, even in a chapter that waited', () => {
    const pgn = [
      chapter('London', '1. d4 d5 *'),
      chapter('Main line', '3. e3 e6 (3... c5 { Before e6, c5 and Nc6. } 4. c3 Nc6) *', AFTER_NF6),
      chapter('Later', '1. d4 d5 2. Bf4 Nf6 3. e3 c5 4. c3 *'),
    ].join('\n');
    expect(commentOn(pgn, ['c5', 'Nc6'], 'Main line')).toEqual([
      ['c5', 'Before e6, c5 and Nc6.'],
      ['Nc6', ''],
    ]);
  });
});

describe('withReplies', () => {
  const pgn = chapter(
    'Main line',
    '1. d4 d5 2. Bf4 Nf6 3. Nf3 c5 4. dxc5 { You play e6. } (4. e3 Nc6) *',
  );

  it('adds a reply the study names in words after its line, as its own move', () => {
    const [main] = withReplies(
      parseStudy(pgn, () => true),
      { 'd4 d5 Bf4 Nf6 Nf3 c5 dxc5': 'e6' },
    );
    const dxc5 = [...chapterMoves(main)].find((move) => move.san === 'dxc5')!;
    const [e6] = dxc5.children;
    expect([e6.san, e6.uci, e6.ply, e6.comment]).toEqual(['e6', 'e7e6', 8, '']);
    expect(e6.parent).toBe(dxc5);
    expect(dxc5.comment).toBe('You play e6.');
  });

  it('refuses a line no chapter plays, or an illegal reply', () => {
    const chapters = parseStudy(pgn, () => true);
    expect(() => withReplies(chapters, { 'd4 d5 c4': 'e6' })).toThrow('No chapter plays d4 d5 c4');
    expect(() => withReplies(chapters, { 'd4 d5 Bf4 Nf6 Nf3 c5 dxc5': 'Qxc5' })).toThrow(
      'Qxc5 is not legal',
    );
  });
});

describe('withTrapStarts', () => {
  const pgn = chapter('Italian', '1. e4 e5 2. Nf3 Nc6 3. Bc4 { Watch out for ...Nd4. } *');
  const line = 'e4 e5 Nf3 Nc6 Bc4';

  it('gives the commented move where its trap starts, and the position before that move', () => {
    const [italian] = withTrapStarts(
      parseStudy(pgn, () => true),
      { [line]: 'Nd4 Nxe5' },
    );
    const bc4 = [...chapterMoves(italian)].find((move) => move.san === 'Bc4')!;
    expect(bc4.trapStart).toEqual(['Nd4', 'Nxe5']);
    expect(bc4.comment).toBe('Watch out for ...Nd4.');
    expect(positionKey(trapPosition(bc4)!)).toBe(keyAfter(...line.split(' '), 'Nd4'));
  });

  it('refuses a line no chapter plays, or moves that are not legal after it', () => {
    const chapters = parseStudy(pgn, () => true);
    expect(() => withTrapStarts(chapters, { 'e4 c5': 'Nf3' })).toThrow('No chapter plays e4 c5');
    expect(() => withTrapStarts(chapters, { [line]: 'Nd4 Qxe5' })).toThrow('Nd4 Qxe5 is not legal');
    expect(() => withTrapStarts(chapters, { 'e4 e5 Nf3': 'Nc6' })).toThrow(
      'e4 e5 Nf3 has no comment',
    );
  });
});

describe('withoutLines', () => {
  const pgn = chapter(
    'Intro',
    '1. d4 (1. b3 { You found the Easter Egg }) d5 2. c4 (2. Nf3 Nf6) *',
  );

  it('drops a side line and the moves after it, keeping the rest', () => {
    const [kept] = withoutLines(
      parseStudy(pgn, () => true),
      ['b3', 'd4 d5 Nf3'],
    );
    expect([...chapterMoves(kept)].map(({ san }) => san)).toEqual(['d4', 'd5', 'c4']);
    expect(kept.moves[0].children[0].parent).toBe(kept.moves[0]);
  });

  it('drops it from every chapter that plays it', () => {
    const two = [pgn, chapter('Again', '1. d4 (1. b3 { Again. }) d5 *')].join('\n');
    const chapters = withoutLines(
      parseStudy(two, () => true),
      ['b3'],
    );
    for (const kept of chapters)
      expect([...chapterMoves(kept)].map(({ san }) => san)).not.toContain('b3');
  });

  it('refuses a line no chapter plays', () => {
    expect(() =>
      withoutLines(
        parseStudy(pgn, () => true),
        ['e4'],
      ),
    ).toThrow('No chapter plays e4');
  });
});

describe('withoutComments', () => {
  const pgn = [
    chapter('Opening', '1. d4 { The first move. } d5 { Solid. } *'),
    chapter('Game', '1. d4 { A famous game. } d5 2. c4 { Space. } *'),
  ].join('\n');

  it('drops the comment wherever a chapter has one there, keeping the moves and the rest', () => {
    const chapters = withoutComments(
      parseStudy(pgn, () => true),
      ['d4'],
    );
    expect(
      chapters.map((kept) => [...chapterMoves(kept)].map(({ san, comment }) => [san, comment])),
    ).toEqual([
      [
        ['d4', ''],
        ['d5', 'Solid.'],
      ],
      [
        ['d4', ''],
        ['d5', ''],
        ['c4', 'Space.'],
      ],
    ]);
  });

  it('drops a comment in a side line only, keeping the same move elsewhere', () => {
    const [kept] = withoutComments(
      parseStudy(
        chapter('Lines', '1. e4 e5 ( 1... c5 2. Nf3 { Open. } ) 2. Nf3 { Calm. } *'),
        () => true,
      ),
      ['e4 c5 Nf3'],
    );
    const said = [...chapterMoves(kept)].filter(({ san }) => san === 'Nf3');
    expect(said.map(({ parent, comment }) => [parent?.san, comment])).toEqual(
      expect.arrayContaining([
        ['e5', 'Calm.'],
        ['c5', ''],
      ]),
    );
    expect(said).toHaveLength(2);
  });

  it.each(['d4 d5 c4 c6', 'd4 d5 c4'])('refuses %s, which no chapter comments on', (line) => {
    const uncommented = pgn.replace('{ Space. }', '');
    expect(() =>
      withoutComments(
        parseStudy(uncommented, () => true),
        [line],
      ),
    ).toThrow(`No chapter comments on ${line}`);
  });
});

describe('withNamedFrom', () => {
  it("names each chapter from the source's ply, unless its own header names a later one", () => {
    const pgn = [
      chapter('Giuoco Piano', '1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. c3 h6 *'),
      '[ChapterName "Greco Attack"]\n[NamedFrom "13"]\n\n1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. c3 Nf6 *\n',
    ].join('\n');
    const named = withNamedFrom(
      parseStudy(pgn, () => true),
      6,
    );
    expect(named.map(({ title, namedFrom, cut }) => [title, namedFrom, cut])).toEqual([
      ['Giuoco Piano', 6, true],
      ['Greco Attack', 13, true],
    ]);
  });
});

describe('withoutLeadComments', () => {
  it("drops the comments on moves before a chapter's named position, keeping the rest", () => {
    const pgn = chapter(
      'KG',
      "1. e4 { Center. } e5 { White pushes f4 next. } 2. f4 { The King's Gambit. } exf4 *",
    );
    const [kg] = withoutLeadComments(
      parseStudy(pgn, () => true),
      3,
    );
    expect([...chapterMoves(kg)].map(({ san, comment }) => [san, comment])).toEqual([
      ['e4', ''],
      ['e5', ''],
      ['f4', "The King's Gambit."],
      ['exf4', ''],
    ]);
  });
});
