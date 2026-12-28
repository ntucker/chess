import { describe, expect, it } from '@jest/globals';

import { bookAlong, lineEndedIn, withPast } from './guides';
import { keyAfter, uciLine, withMoves } from './lesson.fixture';
import { guidesOf } from './openings';
import { MEETING_INDEX, MEETING_LESSONS, MEETING_LINE } from './openings.fixture';
import { lineKeys } from './select';
import { lessonView } from './view';

const line = uciLine(...MEETING_LINE);
const note = { text: 'Both eye f7.' };
/** The guides of `MEETING_LINE`, the first with a note on 3...Nc6. */
const kieseritzky = withMoves(
  MEETING_LESSONS['boden-kieseritzky'],
  keyAfter('e4', 'e5', 'Nf3', 'Nf6', 'Bc4'),
  (moves) => moves.map((move) => (move.uci === 'b8c6' ? { ...move, notes: [note] } : move)),
);
const guides = guidesOf(MEETING_INDEX, 'white', line).map(({ id, ply }) => ({
  lesson: id === 'italian' ? MEETING_LESSONS.italian : kieseritzky,
  ply,
}));

describe('withPast', () => {
  it('keeps what the guide left says of the moves that led to the next one', () => {
    const joined = withPast(guides, 1, line);
    const view = lessonView({ lesson: joined, line, ply: 6, opponent: 1500 });
    expect(view.place).toBe('inside');
    expect(view.candidates.map(({ move }) => move.uci)).toEqual(
      uciLine(...MEETING_LINE).slice(6, 7),
    );
    expect(view.notes.map(({ note: { text } }) => text)).toEqual([note.text]);
    // The passed positions are the opening's, whatever the other lesson calls them.
    expect(view.variation).toEqual([expect.objectContaining({ id: 'italian' })]);
  });

  it('is one lesson for as long as the moves before it stay, and the lesson itself before a change', () => {
    const joined = withPast(guides, 1, line);
    expect(withPast([...guides], 1, line.slice(0, 7))).toBe(joined);
    expect(withPast(guides, 0, line)).toBe(kieseritzky);
  });
});

describe('bookAlong', () => {
  it('labels each move in the guide it was played in', () => {
    const labels = bookAlong(guides, line);
    // White's third move is in the guide left alone, the fourth in the next alone.
    expect([labels[4], labels[6]]).toEqual(['book', 'book']);
    expect(bookAlong(guides.slice(1), line)[4]).toBeUndefined();
    expect(bookAlong([], line)).toEqual(line.map(() => undefined));
  });
});

describe('lineEndedIn', () => {
  it("names the lesson left where its own move led to the next one's position", () => {
    const keys = lineKeys(line);
    const endedAt = (ply: number, at = 1) => lineEndedIn(guides, at, line, { ply, keys });
    expect(endedAt(6)).toBe('boden-kieseritzky');
    expect([endedAt(5), endedAt(7), endedAt(6, 0)]).toEqual([undefined, undefined, undefined]);
    // Not a move of the guide left.
    const off = [{ lesson: MEETING_LESSONS.italian, ply: 0 }, guides[1]];
    expect(lineEndedIn(off, 1, line, { ply: 6, keys })).toBeUndefined();
  });
});
