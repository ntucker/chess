import { describe, expect, it } from '@jest/globals';
import type { Color } from 'chessops/types';

import { positionKey } from '@/game/replay';
import type { AiModel, Evaluation } from '@/lesson/lesson';

import { extractChapter } from '../extract';
import { STUDY_PGN } from '../fixture';
import { chapterMoves, parseStudy, trapPosition, withTrapStarts } from '../study';
import type { AnswerNote } from './answer';
import { MODELS, type Ask } from './ask';
import { noteComment, type Comment } from './comments';
import {
  DRAW_MISTAKES,
  REWORD,
  SHORTEN,
  STANDALONE,
  TRAP_START,
  RESULT_CLAIMS,
  WRITTEN_FOR_OPPONENT,
} from './prompt';
import { convertChapters } from '.';

const [advance] = parseStudy(STUDY_PGN, () => true);
const extracted = [extractChapter(advance, 'black')];

type Answers = Partial<Record<AiModel, Record<string, AnswerNote[]>>>;

/**
 * An `Ask` answering each comment by its move, per model, and recording what
 * was asked. A comment asked again for refused text is answered from `reworded`.
 */
function fakeAsk(answers: Answers, reworded: Answers = {}) {
  const asked: [AiModel, string[]][] = [];
  const refused: (readonly string[] | undefined)[] = [];
  const addenda: (string | undefined)[] = [];
  const seen: Comment[] = [];
  const ask: Ask<Comment> = async (model, comments, addendum) => {
    asked.push([model, comments.map((comment) => comment.move)]);
    refused.push(...comments.map((comment) => comment.refusedText));
    addenda.push(addendum);
    seen.push(...comments);
    return new Map(
      comments.flatMap((comment) => {
        const again = comment.refusedText ?? comment.mistakes ?? comment.cutText;
        const notes = (again ? reworded : answers)[model]?.[comment.move];
        return notes ? [[comment.id, { id: comment.id, notes }]] : [];
      }),
    );
  };
  return { ask, asked, refused, addenda, seen };
}

const notesOn = (
  chapter: Awaited<ReturnType<typeof convertChapters>>['extracted'][number],
  san: string,
) => chapter.moveNotes.filter(({ move }) => move.san === san).map(({ note }) => note);

describe('convertChapters', () => {
  it('rewrites a note, keeps the importer’s ideas, and turns SAN into checked UCI', async () => {
    const { ask } = fakeAsk({
      [MODELS.convert]: {
        Nf3: [
          {
            about: 'move',
            text: 'Plan: Develop with e6 and c5, then bring your knight to c6.',
            ideas: [
              { type: 'threat', side: 'white', move: 'Nh4', answer: 'e6' },
              // Black is to move, so this is no threat; and an evaluation was already read from the glyph.
              { type: 'threat', side: 'black', move: 'e6' },
              { type: 'evaluation', value: 'equal' },
              // d6 is empty: the checker refuses it.
              { type: 'purpose', from: 'e5', relation: 'attacks', targets: ['d6'] },
            ],
          },
        ],
      },
    });
    const {
      extracted: [chapter],
      report,
    } = await convertChapters(extracted, ask);
    const [note] = notesOn(chapter, 'Nf3');
    expect(note.text).toBe('Develop with e6 and c5, then bring your knight to c6.');
    expect(note.original).toBe('You plan ...e6, ...c5 and ...Nc6.');
    expect(note.ideas?.map((idea) => idea.type)).toEqual(['plan', 'evaluation', 'threat']);
    expect(note.ideas?.at(-1)).toEqual({
      type: 'threat',
      side: 'white',
      move: 'f3h4',
      answer: 'e7e6',
    });
    expect(report.rejected.map(({ why }) => why)).toEqual([
      'a threat is never a move by the side to move',
      'an evaluation was already extracted',
      'no enemy piece on d6 (use controls for a square)',
    ]);
  });

  it('puts a note about the position before the move on that position', async () => {
    const { ask } = fakeAsk({
      [MODELS.convert]: {
        Nf3: [
          { about: 'move', text: 'You develop next.', ideas: [] },
          {
            about: 'before',
            text: 'White can bring the knight out to f3.',
            ideas: [{ type: 'purpose', from: 'g1', relation: 'controls', targets: ['f3'] }],
          },
        ],
      },
    });
    const {
      extracted: [chapter],
    } = await convertChapters(extracted, ask);
    const nf3 = chapter.moveNotes.find(({ move }) => move.san === 'Nf3')!.move;
    expect(
      chapter.positionNotes.filter(({ pos }) => pos === nf3.before).map(({ note }) => note),
    ).toContainEqual({
      text: 'White can bring the knight out to f3.',
      original: 'You plan ...e6, ...c5 and ...Nc6.',
      model: MODELS.convert,
      ideas: [{ type: 'purpose', from: 'g1', relation: 'controls', targets: ['f3'] }],
    });
  });

  it('asks Opus again when every idea was refused, and keeps the answer with more ideas', async () => {
    const wrong: AnswerNote[] = [
      {
        about: 'move',
        text: 'Your bishop hits e4.',
        ideas: [{ type: 'purpose', from: 'c8', relation: 'attacks', targets: ['e4'] }],
      },
    ];
    const right: AnswerNote[] = [
      {
        about: 'move',
        text: 'Your bishop eyes the c2 pawn.',
        ideas: [{ type: 'purpose', from: 'f5', relation: 'attacks', targets: ['c2'] }],
      },
    ];
    const { ask, asked } = fakeAsk({
      [MODELS.convert]: { Be2: wrong },
      [MODELS.retry]: { Be2: right },
    });
    const {
      extracted: [chapter],
      report,
    } = await convertChapters(extracted, ask);
    expect(asked.at(-1)).toEqual([MODELS.retry, ['Be2']]);
    expect(report.retried).toBe(1);
    expect(notesOn(chapter, 'Be2')[0]).toMatchObject({
      text: 'Your bishop eyes the c2 pawn.',
      model: MODELS.retry,
    });
  });

  it.each([
    {
      which: 'the writer it names',
      says: { model: 'gpt-6.3-astra', effort: 'medium' },
      credit: { model: 'gpt-6.3-astra', effort: 'medium' },
    },
    { which: 'no model where its writer is unknown', says: { writerUnknown: true }, credit: {} },
    { which: 'the model asked otherwise', says: {}, credit: { model: MODELS.convert } },
  ] as const)('credits a stored answer to $which', async ({ says, credit }) => {
    const text = 'White gets ready to castle.';
    const { ask } = fakeAsk({
      [MODELS.convert]: { Be2: [{ about: 'move', text, ideas: [] }] },
    });
    const stored: Ask<Comment> = async (...question) =>
      new Map([...(await ask(...question))].map(([id, answer]) => [id, { ...answer, ...says }]));
    const {
      extracted: [chapter],
    } = await convertChapters(extracted, stored);
    const { model, effort } = notesOn(chapter, 'Be2')[0];
    expect({ model, effort }).toEqual(credit);
  });

  describe('a note written in notation', () => {
    const notation: AnswerNote[] = [
      { about: 'move', text: 'You follow up with e6 Nf3 c5 Be2 next.', ideas: [] },
    ];
    const words: AnswerNote[] = [
      { about: 'move', text: 'Your bishop is out, so build the chain and hit d4.', ideas: [] },
    ];

    it('is asked again of Opus with the refused text, and the answer in words replaces it', async () => {
      const { ask, asked, refused, addenda } = fakeAsk(
        { [MODELS.convert]: { Be2: notation } },
        { [MODELS.retry]: { Be2: words } },
      );
      const {
        extracted: [chapter],
        report,
      } = await convertChapters(extracted, ask);
      expect(asked.at(-1)).toEqual([MODELS.retry, ['Be2']]);
      expect(refused.at(-1)).toEqual([notation[0].text]);
      expect(addenda.at(-1)).toBe(REWORD);
      expect(report.reworded).toBe(1);
      expect(notesOn(chapter, 'Be2')[0].text).toBe(words[0].text);
    });

    it('is replaced by the answer in words even when it draws less, and the report says so', async () => {
      const drawn: AnswerNote = {
        ...notation[0],
        ideas: [{ type: 'purpose', from: 'f5', relation: 'attacks', targets: ['c2'] }],
      };
      const { ask } = fakeAsk(
        { [MODELS.convert]: { Be2: [drawn] } },
        { [MODELS.retry]: { Be2: words } },
      );
      const {
        extracted: [chapter],
        report,
      } = await convertChapters(extracted, ask);
      expect(notesOn(chapter, 'Be2')[0].text).toBe(words[0].text);
      expect(report.rewordedIdeas).toEqual({ before: 1, after: 0 });
    });

    it('stays when Opus writes notation too, so the lesson checker refuses the import', async () => {
      const { ask } = fakeAsk(
        { [MODELS.convert]: { Be2: notation } },
        { [MODELS.retry]: { Be2: [{ ...notation[0], text: 'Then e6 c5 Nc6 Qb6.' }] } },
      );
      const {
        extracted: [chapter],
      } = await convertChapters(extracted, ask);
      expect(notesOn(chapter, 'Be2')[0].text).toBe(notation[0].text);
    });

    it('is not asked again when the text is in words', async () => {
      const { ask, refused } = fakeAsk({ [MODELS.convert]: { Be2: words } });
      const { report } = await convertChapters(extracted, ask);
      expect(refused.every((text) => text === undefined)).toBe(true);
      expect(report.reworded).toBe(0);
    });
  });

  describe('a note that points to the study', () => {
    const pointing: AnswerNote[] = [
      { about: 'move', text: 'Your bishop is out; later chapters cover the rest.', ideas: [] },
    ];
    const plain: AnswerNote[] = [
      { about: 'move', text: 'Your bishop is out, so build the chain and hit d4.', ideas: [] },
    ];

    it('is asked again of Opus with the refused text, and the plain answer replaces it', async () => {
      const { ask, asked, refused, addenda } = fakeAsk(
        { [MODELS.convert]: { Be2: pointing } },
        { [MODELS.retry]: { Be2: plain } },
      );
      const {
        extracted: [chapter],
        report,
      } = await convertChapters(extracted, ask);
      expect(asked.at(-1)).toEqual([MODELS.retry, ['Be2']]);
      expect(refused.at(-1)).toEqual([pointing[0].text]);
      expect(addenda.at(-1)).toBe(STANDALONE);
      expect(report.unmoored).toBe(1);
      expect(notesOn(chapter, 'Be2')[0].text).toBe(plain[0].text);
    });

    it('stays when Opus points to the study too', async () => {
      const again = { ...pointing[0], text: 'As the study shows, your bishop is out.' };
      const { ask } = fakeAsk(
        { [MODELS.convert]: { Be2: pointing } },
        { [MODELS.retry]: { Be2: [again] } },
      );
      const {
        extracted: [chapter],
      } = await convertChapters(extracted, ask);
      expect(notesOn(chapter, 'Be2')[0].text).toBe(pointing[0].text);
    });

    it('is asked again for a button the study names', async () => {
      const text = 'Press the heart button if this line helped.';
      const { ask, asked, addenda } = fakeAsk({
        [MODELS.convert]: { Be2: [{ ...plain[0], text }] },
      });
      await convertChapters(extracted, ask);
      expect(asked.at(-1)).toEqual([MODELS.retry, ['Be2']]);
      expect(addenda.at(-1)).toBe(STANDALONE);
    });

    it('is not asked again for "study" as a verb', async () => {
      const text = 'Study this position: the next moves are forced.';
      const { ask } = fakeAsk({ [MODELS.convert]: { Be2: [{ ...plain[0], text }] } });
      const { report } = await convertChapters(extracted, ask);
      expect(report.unmoored).toBe(0);
    });
  });

  it('keeps the importer’s note where the model gave no answer', async () => {
    const { ask } = fakeAsk({});
    const {
      extracted: [chapter],
      report,
    } = await convertChapters(extracted, ask);
    expect(chapter.moveNotes).toEqual(extracted[0].moveNotes);
    expect(report.unconverted).toBe(report.comments);
  });

  it('keeps the importer’s note when the answer has no note at all', async () => {
    const { ask } = fakeAsk({ [MODELS.convert]: { Be2: [] } });
    const {
      extracted: [chapter],
    } = await convertChapters(extracted, ask);
    expect(notesOn(chapter, 'Be2')).toEqual(notesOn(extracted[0], 'Be2'));
  });

  it('joins the importer’s note on the position before the move to the model’s note there', async () => {
    const [trapped] = parseStudy(
      '1. e4 c6 2. d4 d5 3. e5 Bf5 4. Nf3 e6 { Trap: 4...Qb6? 5.Nc3 e6 6.Na4 and Black is clearly worse. } *',
      () => true,
    );
    const chapters = [extractChapter(trapped, 'black')];
    const e6 = chapters[0].moveNotes.find(({ move }) => move.san === 'e6')!.move;
    const { ask } = fakeAsk({
      [MODELS.convert]: {
        e6: [
          { about: 'move', text: 'You build your chain calmly.', ideas: [] },
          { about: 'before', text: 'Grabbing b2 with the queen here gets her chased.', ideas: [] },
        ],
      },
    });
    const {
      extracted: [chapter],
    } = await convertChapters(chapters, ask);
    const before = chapter.positionNotes.filter(
      ({ pos }) => positionKey(pos) === positionKey(e6.before),
    );
    expect(before.map(({ note }) => note.text)).toEqual([
      'Grabbing b2 with the queen here gets her chased.',
    ]);
    expect(before[0].note.ideas?.map((idea) => idea.type)).toEqual(['trap']);
  });

  it('cuts a sentence over the word limit', async () => {
    const long =
      'one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty twentyone.';
    const { ask } = fakeAsk({
      [MODELS.convert]: { Be2: [{ about: 'move', text: long, ideas: [] }] },
    });
    const {
      extracted: [chapter],
    } = await convertChapters(extracted, ask);
    expect(notesOn(chapter, 'Be2')[0].text.split(' ')).toHaveLength(20);
  });

  it('asks again of Opus for a note cut at the word limit, keeping a whole sentence', async () => {
    const long =
      'With the knight check on g5, retreating the king to g8 or h8 loses at once, and taking on g5 is bad.';
    const whole = 'With the knight check on g5, every king move loses at once.';
    const { ask, asked, addenda, seen } = fakeAsk(
      { [MODELS.convert]: { Be2: [{ about: 'move', text: long, ideas: [] }] } },
      { [MODELS.retry]: { Be2: [{ about: 'move', text: whole, ideas: [] }] } },
    );
    const {
      extracted: [chapter],
      report,
    } = await convertChapters(extracted, ask);
    expect(asked.at(-1)).toEqual([MODELS.retry, ['Be2']]);
    expect(addenda.at(-1)).toBe(SHORTEN);
    expect(seen.at(-1)?.cutText?.[0]).toMatch(/taking on g5…$/);
    expect(report.shortened).toBe(1);
    expect(notesOn(chapter, 'Be2')[0].text).toBe(whole);
  });
  describe('a comment marking a move as a mistake', () => {
    // After 2...h5 White is to move: the comment says 3.e3? walks into ...e5.
    const [h5] = parseStudy(
      '[Event "h5"]\n\n1. d4 d5 2. Bf4 h5 { 3.e3? e5 4.Bxe5 f6 traps the bishop. } *\n',
      () => true,
    );
    const mistake = [extractChapter(h5, 'white')];
    const claim: AnswerNote[] = [
      { about: 'move', text: 'Careful: e3 now lets Black trap your bishop.', ideas: [] },
    ];
    const drawn: AnswerNote[] = [
      {
        about: 'move',
        text: 'Careful: e3 now lets Black trap your bishop.',
        ideas: [{ type: 'trap', moves: ['e3', 'e5', 'Bxe5', 'f6'], verdict: 'blackSlightly' }],
      },
    ];

    it('is asked again of Opus until a note draws how the mistake is punished', async () => {
      const { ask, asked, addenda, seen } = fakeAsk(
        { [MODELS.convert]: { h5: claim } },
        { [MODELS.retry]: { h5: drawn } },
      );
      const {
        extracted: [chapter],
        report,
      } = await convertChapters(mistake, ask);
      expect(asked.at(-1)).toEqual([MODELS.retry, ['h5']]);
      expect(addenda.at(-1)).toBe(DRAW_MISTAKES);
      expect(seen.at(-1)?.mistakes).toEqual(['e3']);
      expect(report.punished).toBe(1);
      expect(notesOn(chapter, 'h5')[0].ideas).toEqual([
        { type: 'trap', moves: ['e2e3', 'e7e5', 'f4e5', 'f7f6'], verdict: 'blackSlightly' },
      ]);
    });

    it('keeps the first notes when the retry draws nothing more, or has no answer', async () => {
      for (const retry of [{ h5: claim }, {}] as Record<string, AnswerNote[]>[]) {
        const { ask } = fakeAsk({ [MODELS.convert]: { h5: claim } }, { [MODELS.retry]: retry });
        const {
          extracted: [chapter],
        } = await convertChapters(mistake, ask);
        expect(notesOn(chapter, 'h5')).toEqual([
          { text: claim[0].text, original: expect.any(String), model: MODELS.convert },
        ]);
      }
    });

    it('asks a cut note to keep drawing its mistakes, and refuses a shorter one that drops them', async () => {
      const long =
        'Careful: e3 now lets Black push e5, and after taking it your bishop is trapped by f6 and lost for a pawn or two.';
      const wordy: AnswerNote[] = [{ ...drawn[0], text: long }];
      const short: AnswerNote[] = [
        { about: 'move', text: 'Careful: e3 now traps your bishop.', ideas: [] },
      ];
      for (const [retry, kept] of [
        [drawn, drawn[0].text],
        [short, `${long.split(' ').slice(0, 20).join(' ')}…`],
      ] as const) {
        const { ask, addenda, seen } = fakeAsk(
          { [MODELS.convert]: { h5: wordy } },
          { [MODELS.retry]: { h5: [...retry] } },
        );
        const {
          extracted: [chapter],
        } = await convertChapters(mistake, ask);
        expect(addenda.at(-1)).toBe(DRAW_MISTAKES + SHORTEN);
        expect(seen.at(-1)?.mistakes).toEqual(['e3']);
        expect(notesOn(chapter, 'h5')[0].text).toBe(kept);
      }
    });

    it('reads only mistakes numbered as the next move, by the side to move', async () => {
      // White is to move at move 3: 4.e3 lies deeper in a line, and 3...Nc3 is Black's.
      const [later] = parseStudy(
        '[Event "later"]\n\n1. d4 d5 2. Bf4 h5 { 3.Nf3 e6 4.e3? Bd6, or 3.c4 and 3...Nc3?, are other stories. } *\n',
        () => true,
      );
      const { ask, asked } = fakeAsk({ [MODELS.convert]: { h5: claim } });
      const { report } = await convertChapters([extractChapter(later, 'white')], ask);
      expect(asked).toEqual([[MODELS.convert, ['h5']]]);
      expect(report.punished).toBe(0);
    });

    it('reads ? and ?? as mistakes, but not ?! or a move with no number to place it', async () => {
      for (const [text, mistakes] of [
        ['3.e3? e5 traps the bishop.', ['e3']],
        ['3.e3?? e5 traps the bishop.', ['e3']],
        ['3.e3?! e5 traps the bishop.', undefined],
        ['e3? e5 traps the bishop.', undefined],
      ] as const) {
        const [chapter] = parseStudy(
          `[Event "h5"]\n\n1. d4 d5 2. Bf4 h5 { ${text} } *\n`,
          () => true,
        );
        const { ask, seen } = fakeAsk({ [MODELS.convert]: { h5: claim } });
        await convertChapters([extractChapter(chapter, 'white')], ask);
        expect(seen.at(-1)?.mistakes).toEqual(mistakes);
      }
    });

    it('is not asked again when a note already draws it', async () => {
      const { ask, asked } = fakeAsk({ [MODELS.convert]: { h5: drawn } });
      const { report } = await convertChapters(mistake, ask);
      expect(asked).toEqual([[MODELS.convert, ['h5']]]);
      expect(report.punished).toBe(0);
    });
  });

  describe('a line from a move the comment condemns', () => {
    /**
     * The ideas on h5's note in `learner`'s lesson when `text` comments it and the model draws
     * 3.e3 e5 4.Bxe5 f6 as a line ending `verdict`.
     */
    const ideasFor = async (text: string, verdict: Evaluation, learner: Color = 'black') => {
      const idea = { type: 'line' as const, moves: ['e3', 'e5', 'Bxe5', 'f6'], verdict };
      const [chapter] = parseStudy(
        `[Event "h5"]\n\n1. d4 d5 2. Bf4 h5 { ${text} } *\n`,
        () => true,
      );
      const { ask } = fakeAsk({
        [MODELS.convert]: { h5: [{ about: 'move', text: 'Careful with e3.', ideas: [idea] }] },
      });
      const {
        extracted: [converted],
      } = await convertChapters([extractChapter(chapter, learner)], ask);
      return notesOn(converted, 'h5')[0].ideas;
    };
    const uci = ['e2e3', 'e7e5', 'f4e5', 'f7f6'];

    it('is a trap when the line ends for the punishing side, so the move gets its mark', async () => {
      for (const text of [
        '3. e3 is a dubious move because after e5 Bxe5 f6 the bishop is trapped.',
        '3.e3?! e5 4.Bxe5 f6 traps the bishop.',
        // The study's number is off by one; the line from e3 places it.
        '4. e3 is a dubious move because after e5 Bxe5 f6 the bishop is trapped.',
        'Here the dubious 3.e3 runs into e5 4.Bxe5 f6.',
      ])
        expect(await ideasFor(text, 'blackSlightly')).toEqual([
          { type: 'trap', moves: uci, verdict: 'blackSlightly' },
        ]);
    });

    it('stays a line when it ends well for the side that played the move, or the comment condemns another', async () => {
      for (const [text, verdict] of [
        ['3. e3 looks dubious, but after e5 Bxe5 f6 White is fine.', 'whiteSlightly'],
        ['3. e3 is natural; 3. Nf3 is dubious.', 'blackSlightly'],
        ['This is dubious: 3. e3 e5 4. Bxe5 f6.', 'blackSlightly'],
      ] as const)
        expect(await ideasFor(text, verdict)).toEqual([{ type: 'line', moves: uci, verdict }]);
    });

    it("stays a line from the learner's own move, which the lesson may book", async () => {
      expect(await ideasFor('3.e3?! e5 4.Bxe5 f6.', 'blackSlightly', 'white')).toEqual([
        { type: 'line', moves: uci, verdict: 'blackSlightly' },
      ]);
    });
  });

  it('tells the model when a comment was written for the other side, asking the rest as before', async () => {
    const [london] = parseStudy(
      '[Event "London"]\n\n1. d4 d5 2. Bf4 { You develop your bishop first. } *\n',
      () => true,
    );
    const theirs = extractChapter({ ...london, writtenFor: 'white' }, 'black');
    const { ask, asked, addenda, seen } = fakeAsk({});
    await convertChapters([extracted[0], theirs], ask);
    expect(addenda).toEqual(['', WRITTEN_FOR_OPPONENT]);
    expect(asked[1]).toEqual([MODELS.convert, ['Bf4']]);
    // Only the London chapter's comment, asked last, carries the side it was written for.
    expect(seen.at(-1)?.writtenFor).toBe('white');
    expect(seen.slice(0, -1).filter((comment) => comment.writtenFor)).toEqual([]);
  });

  it('tells the model when a comment claims results, asking the rest as before', async () => {
    const [london] = parseStudy(
      '[Event "London"]\n\n1. d4 d5 2. Bf4 { Most of the games I\'ve won came from this bishop. } *\n',
      () => true,
    );
    const { ask, asked, addenda } = fakeAsk({});
    await convertChapters([extracted[0], extractChapter(london, 'white')], ask);
    expect(addenda).toEqual(['', RESULT_CLAIMS]);
    expect(asked[1]).toEqual([MODELS.convert, ['Bf4']]);
  });

  describe('a comment whose trap starts later', () => {
    const [italian] = withTrapStarts(
      parseStudy(
        '[Event "Italian"]\n\n1. e4 e5 2. Nf3 Nc6 3. Bc4 { 3...Nd4 4.Nxe5?? Qg5 wins. } *\n',
        () => true,
      ),
      { 'e4 e5 Nf3 Nc6 Bc4': 'Nd4 Nxe5' },
    );
    const chapters = [extractChapter(italian, 'white')];
    const trap: AnswerNote = {
      about: 'trap',
      text: 'Taking on e5 loses to the queen coming to g5.',
      ideas: [{ type: 'trap', moves: ['Nxe5', 'Qg5', 'Nxf7', 'Qxg2'], verdict: 'blackClearly' }],
    };

    it('is asked with where its trap starts, and its trap note goes there', async () => {
      const { ask, addenda, seen } = fakeAsk({ [MODELS.convert]: { Bc4: [trap] } });
      const {
        extracted: [chapter],
      } = await convertChapters(chapters, ask);
      expect(addenda).toEqual([TRAP_START]);
      expect(seen[0].trapStart).toEqual({
        moves: '3...Nd4 4.Nxe5',
        fen: 'r1bqkbnr/pppp1ppp/8/4p3/2BnP3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4',
      });
      const bc4 = [...chapterMoves(italian)].find((move) => move.san === 'Bc4')!;
      const at = positionKey(trapPosition(bc4)!);
      expect(
        chapter.positionNotes.filter(({ pos }) => positionKey(pos) === at).map(({ note }) => note),
      ).toEqual([
        {
          text: 'Taking on e5 loses to the queen coming to g5.',
          original: '3...Nd4 4.Nxe5?? Qg5 wins.',
          model: MODELS.convert,
          ideas: [
            { type: 'trap', moves: ['f3e5', 'd8g5', 'e5f7', 'g5g2'], verdict: 'blackClearly' },
          ],
        },
      ]);
    });

    it('asks again when the checker refuses its trap, keeping the answer that draws it', async () => {
      const plan: AnswerNote = {
        about: 'move',
        text: 'Your bishop eyes f7.',
        ideas: [{ type: 'purpose', from: 'c4', relation: 'attacks', targets: ['f7'] }],
      };
      const wrong: AnswerNote = {
        ...trap,
        ideas: [{ type: 'trap', moves: ['Nxe5', 'Qg5'], verdict: 'losesMaterial' }],
      };
      // The retry keeps no more ideas than the first answer, but draws the trap.
      const { ask, asked } = fakeAsk({
        [MODELS.convert]: { Bc4: [plan, wrong] },
        [MODELS.retry]: { Bc4: [trap] },
      });
      const {
        extracted: [chapter],
        report,
      } = await convertChapters(chapters, ask);
      expect(asked.map(([model]) => model)).toEqual([MODELS.convert, MODELS.retry]);
      expect(report.retried).toBe(1);
      expect(chapter.positionNotes.map(({ note }) => note.ideas?.[0]?.type)).toContain('trap');
    });

    it('drops a trap note for a comment without one', async () => {
      const [plain] = parseStudy(
        '[Event "Italian"]\n\n1. e4 e5 2. Nf3 Nc6 3. Bc4 { 3...Nd4 4.Nxe5?? Qg5 wins. } *\n',
        () => true,
      );
      const { ask, addenda } = fakeAsk({ [MODELS.convert]: { Bc4: [trap] } });
      const {
        extracted: [chapter],
        report,
      } = await convertChapters([extractChapter(plain, 'white')], ask);
      expect(addenda).toEqual(['']);
      expect(chapter.positionNotes.map(({ note }) => note.text)).not.toContain(trap.text);
      expect(report.unconverted).toBe(1);
    });
  });
});

describe('noteComment', () => {
  const commentOn = (pgn: string, san: string): Comment | undefined => {
    const [chapter] = parseStudy(pgn, () => true);
    const notes = extractChapter(chapter, 'black');
    const moveNote = notes.moveNotes.find(({ move }) => move.san === san)!;
    return noteComment(moveNote, notes);
  };

  it('joins a fragment starting with "..." to the comment before it', () => {
    const comment = commentOn(
      '1. e4 { White takes the centre. } 1... c6 2. d4 { ...and builds a big one. } *',
      'd4',
    );
    expect(comment?.comment).toBe('White takes the centre. ...and builds a big one.');
    expect(comment?.previousComment).toBe('');
  });

  it('leaves a comment that starts with a move alone', () => {
    const comment = commentOn(
      '1. e4 { White takes the centre. } 1... c6 2. d4 { ...d5 is the answer. } *',
      'd4',
    );
    expect(comment?.comment).toBe('...d5 is the answer.');
    expect(comment?.previousComment).toBe('White takes the centre.');
  });

  it('gives the position: the line, whose turn, the pieces and the legal moves', () => {
    const comment = commentOn('1. e4 c6 2. d4 { The centre. } *', 'd4')!;
    expect(comment).toMatchObject({
      line: '1.e4 c6 2.d4',
      move: 'd4',
      moved: 'white',
      toMove: 'black',
      check: false,
    });
    expect(comment.piecesAfter.white).toContain('Pd4');
    expect(comment.legalAfter).toContain('d5');
  });
});
