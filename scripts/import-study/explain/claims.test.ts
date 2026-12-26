import { describe, expect, it } from '@jest/globals';

import type { Note } from '@/lesson/lesson';
import { keyAfter, uci } from '@/lesson/lesson.fixture';

import type { Answer } from '../convert/answer';
import { MODELS, type Ask } from '../convert/claude';
import { at, testLesson } from '../fixture';
import type { Explorer } from '../popularity';
import { claimsReport, correctPlayClaims, type ClaimItem } from './claims';
import { PLAY_CLAIMS_REFUSED } from './prompt';

const D4 = uci('d4');
const WRONG: Note = {
  text: 'The most common first move: it takes the center.',
  original: 'Most common. Takes the center!',
  model: MODELS.convert,
  ideas: [{ type: 'purpose', from: 'd4', relation: 'controls', targets: ['e5'] }],
};
const RIGHT: Note = { text: 'e4 is the most common move.' };

/** 1.d4, with `notes`; the explorer counts 1.e4 twice as often. */
const lessonWith = (...notes: Note[]) =>
  testLesson({ [keyAfter()]: at([{ uci: D4, book: true, notes }]) });
const explorer: Explorer = async (key) =>
  key === keyAfter()
    ? { counts: { [uci('e4')]: 600, [D4]: 300 }, total: 1000 }
    : { counts: {}, total: 0 };

/** An `Ask` giving `texts` in turn, `''` as an answer without a note, and what it was asked. */
function fakeAsk(...texts: string[]) {
  const asked: { items: readonly ClaimItem[]; addendum?: string }[] = [];
  const ask: Ask<ClaimItem> = async (_model, items, addendum) => {
    const text = texts[asked.length];
    asked.push({ items, addendum });
    if (text === undefined) return new Map();
    return new Map(
      items.map(({ id }): [string, Answer] => [
        id,
        { id, notes: text ? [{ about: 'move', text, ideas: [] }] : [] },
      ]),
    );
  };
  return { ask, asked };
}

const notesOf = ({ positions }: ReturnType<typeof lessonWith>) =>
  positions[keyAfter()].moves[0].notes;

describe('correctPlayClaims', () => {
  it('rewords only the notes the counts contradict, keeping their drawings and the guide’s words', async () => {
    const { ask, asked } = fakeAsk('Your pawn takes the center.');
    const { lesson, report } = await correctPlayClaims(lessonWith(WRONG, RIGHT), ask, explorer);
    expect(notesOf(lesson)).toEqual([
      { ...WRONG, text: 'Your pawn takes the center.', model: MODELS.retry },
      RIGHT,
    ]);
    expect(asked).toHaveLength(1);
    expect(asked[0].items).toMatchObject([
      {
        text: WRONG.text,
        original: WRONG.original,
        move: 'd4',
        moved: 'white',
        ideas: WRONG.ideas,
      },
    ]);
    expect(report).toEqual({
      claiming: 2,
      unjudged: 0,
      wrong: 1,
      reworded: 1,
      dropped: 0,
      refused: [],
    });
  });

  it('keeps the guide’s own words behind a note no model wrote before', async () => {
    const own: Note = { text: 'The most common move, taking the center.' };
    const { ask } = fakeAsk('You take the center.');
    const { lesson } = await correctPlayClaims(lessonWith(own), ask, explorer);
    expect(notesOf(lesson)).toEqual([
      { text: 'You take the center.', original: own.text, model: MODELS.retry },
    ]);
  });

  it('rewords a position’s own note', async () => {
    const own: Note = { text: 'White most often plays d4, taking the center.' };
    const lesson = testLesson({ [keyAfter()]: { ...at([{ uci: D4, book: true }]), notes: [own] } });
    const { ask, asked } = fakeAsk('White can take the center with d4.');
    const { lesson: corrected } = await correctPlayClaims(lesson, ask, explorer);
    expect(asked[0].items[0]).not.toHaveProperty('move');
    expect(corrected.positions[keyAfter()].notes).toEqual([
      {
        text: 'White can take the center with d4.',
        original: own.text,
        model: MODELS.retry,
      },
    ]);
  });

  it('holds a generated note to its own rules, and gives it no original', async () => {
    const generated: Note = {
      text: 'The most common move, taking the center.',
      generated: true,
      model: MODELS.convert,
    };
    const { ask } = fakeAsk('You take the center and are better.', 'You take the center.');
    const { lesson } = await correctPlayClaims(lessonWith(generated), ask, explorer);
    expect(notesOf(lesson)).toEqual([
      { text: 'You take the center.', generated: true, model: MODELS.retry },
    ]);
  });

  it('keeps apart two notes on one move that say the same', async () => {
    const twin: Note = { ...WRONG, original: 'The usual one.', ideas: undefined };
    const reworded = fakeAsk('Your pawn takes the center.');
    const { lesson } = await correctPlayClaims(lessonWith(WRONG, twin), reworded.ask, explorer);
    expect(reworded.asked[0].items).toHaveLength(2);
    expect(notesOf(lesson)).toEqual(
      [WRONG, twin].map((note) => ({
        ...note,
        text: 'Your pawn takes the center.',
        model: MODELS.retry,
      })),
    );
    // Only the one that draws nothing goes with an empty answer.
    const empty = await correctPlayClaims(lessonWith(WRONG, twin), fakeAsk('', '').ask, explorer);
    expect(notesOf(empty.lesson)).toEqual([WRONG]);
    expect(empty.report).toMatchObject({ wrong: 2, dropped: 1, refused: [{ text: '' }] });
  });

  it('drops a note that says and draws nothing else', async () => {
    const { ask } = fakeAsk('');
    const only: Note = { text: 'This is the most common move.' };
    const { lesson, report } = await correctPlayClaims(lessonWith(only), ask, explorer);
    expect(notesOf(lesson)).toBeUndefined();
    expect(report).toMatchObject({ dropped: 1, reworded: 0 });
  });

  it('asks again with why when the new text still claims it, or leaves a drawing without words', async () => {
    const { ask, asked } = fakeAsk('Still the most common move.', '');
    const { lesson, report } = await correctPlayClaims(lessonWith(WRONG), ask, explorer);
    expect(asked[1].addendum).toBe(PLAY_CLAIMS_REFUSED);
    expect(asked[1].items[0].refused).toEqual([
      {
        text: 'Still the most common move.',
        why: 'it still says how often a move is played',
      },
    ]);
    expect(notesOf(lesson)).toEqual([WRONG]);
    expect(report.refused).toEqual([{ text: '', why: 'it is empty' }]);
  });

  it('keeps the old note without an answer, and reports it', async () => {
    const { ask } = fakeAsk();
    const { lesson, report } = await correctPlayClaims(lessonWith(WRONG), ask, explorer);
    expect(notesOf(lesson)).toEqual([WRONG]);
    expect(claimsReport(report)).toContain('1 unanswered');
  });
});
