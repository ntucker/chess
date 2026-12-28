import { describe, expect, it } from '@jest/globals';

import { bookMoves, endedInto, placesIn, withPast } from './guides';
import { ADVANCE, keyAfter, readShippedLesson, SAMPLE, uciLine, withMoves } from './lesson.fixture';
import { walkImpliedEnds } from './impliedEnds';
import { openingsLesson } from './openings';
import { MEETING_INDEX, meetingGuides, MEETING_LESSONS, MEETING_LINE } from './openings.fixture';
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
const guides = meetingGuides(line, { ...MEETING_LESSONS, 'boden-kieseritzky': kieseritzky });

describe('endedInto', () => {
  it('is the lesson whose line led into the next, but not the openings', () => {
    const keys = lineKeys(line);
    expect(endedInto(guides, 1, line, keys)).toBe(kieseritzky);
    // 4.d3 is no move of either guide.
    const left = [guides[0], { ...guides[1], ply: 7 }];
    const other = [...line.slice(0, 6), 'd2d3'];
    expect(endedInto(left, 1, other, lineKeys(other))).toBeUndefined();
    const openings = { lesson: openingsLesson(MEETING_INDEX, 'white'), ply: 0 };
    const picked = [openings, { ...guides[1], ply: 1 }];
    expect(endedInto(picked, 1, line, keys)).toBeUndefined();
  });
});

describe('withPast', () => {
  it('keeps what the guide left says of the moves that led to the next one', () => {
    const joined = withPast(guides, 1, line);
    const view = lessonView({ lesson: joined, from: 6, line, ply: 6, opponent: 1500 });
    expect(view.place).toBe('inside');
    expect(view.candidates.map(({ move }) => move.uci)).toEqual(
      uciLine(...MEETING_LINE).slice(6, 7),
    );
    expect(view.notes.map(({ note: { text } }) => text)).toEqual([note.text]);
    // The passed positions are the opening's, whatever the other lesson calls them.
    expect(view.variation).toEqual([expect.objectContaining({ id: 'italian' })]);
  });

  it('keeps what the guide it goes on in says of an earlier position, which a game can get back to', () => {
    const { positions } = withPast(guides, 1, line);
    const { positions: own } = MEETING_LESSONS.italian;
    const [afterE4, afterNf3] = [keyAfter('e4'), keyAfter('e4', 'e5', 'Nf3')];
    expect(positions[afterE4]).toBe(own[afterE4]);
    // 2...Nf6 is the other guide's alone, and it was played there.
    expect(positions[afterNf3].moves.map(({ uci }) => uci)).toEqual(['b8c6', 'g8f6']);
    // Nor is the other's book move one of this guide's, whose game it would be played in now.
    const afterE5 = keyAfter('e4', 'e5');
    const danish = withMoves(kieseritzky, afterE5, () => [{ uci: 'd2d4', book: true }]);
    const other = [
      { lesson: danish, ply: 0 },
      { ...guides[1], ply: 3 },
    ];
    const joined = withPast(other, 1, uciLine('e4', 'e5', 'd4'));
    expect(joined.positions[afterE5].moves).toEqual([
      ...own[afterE5].moves,
      expect.objectContaining({ uci: 'd2d4', book: undefined }),
    ]);
  });

  it('credits the guide left with the one it goes on in, but not the openings', () => {
    const [source] = SAMPLE.sources;
    const own = { ...source, url: 'https://example.com/italian' };
    const italian = { lesson: { ...MEETING_LESSONS.italian, sources: [own] }, ply: 6 };
    expect(withPast([guides[0], italian], 1, line).sources).toEqual([own, ...SAMPLE.sources]);
    const openings = { lesson: openingsLesson(MEETING_INDEX, 'white'), ply: 0 };
    expect(withPast([openings, italian], 1, line).sources).toEqual([own]);
  });

  it("ends the guide's lines where it does by its own order", () => {
    // The Italian's line ends with 5.exd5, which its file has no entry for.
    const whole = [...line.slice(0, 6), ...uciLine(...MEETING_LINE, 'exd5').slice(6)];
    const joined = withPast(guides, 1, whole);
    const ply = whole.length;
    const view = lessonView({ lesson: joined, from: 6, line: whole, ply, opponent: 1500 });
    expect(view).toMatchObject({ place: 'end', lineEnd: ply });
  });

  it('asks nothing of the guide about the positions before it, which would replay all of it', () => {
    // 1.d4 c6 is in neither guide.
    const other = uciLine('d4', 'c6', 'e4');
    const caroKann = readShippedLesson('caro-kann');
    const joined = withPast(
      [
        { lesson: SAMPLE, ply: 0 },
        { lesson: caroKann, ply: 3 },
      ],
      1,
      other,
    );
    const view = lessonView({ lesson: joined, from: 3, line: other, ply: 3, opponent: 1500 });
    expect(view.place).toBe('inside');
    expect(walkImpliedEnds(joined, () => false)).toBe(true);
  });

  it('is one lesson for as long as the moves before it stay, and the lesson itself before a change', () => {
    const joined = withPast(guides, 1, line);
    expect(withPast([...guides], 1, line.slice(0, 7))).toBe(joined);
    expect(withPast(guides, 0, line)).toBe(kieseritzky);
  });
});

describe('bookMoves', () => {
  it("labels the learner's guide moves, not the opponent's or moves off the guide", () => {
    expect(bookMoves([{ lesson: SAMPLE, ply: 0 }], uciLine(...ADVANCE, 'a6'))).toEqual([
      undefined,
      'book',
      undefined,
      'book',
      undefined,
      undefined,
    ]);
  });

  it("labels a book move an opportunity's line added as the opportunity's", () => {
    const lesson = withMoves(SAMPLE, keyAfter('e4'), (moves) =>
      moves.map((move) => ({ ...move, found: move.book })),
    );
    expect(bookMoves([{ lesson, ply: 0 }], uciLine('e4', 'c6'))).toEqual([
      undefined,
      'opportunity',
    ]);
  });

  it('labels each move in the guide it was played in', () => {
    const labels = bookMoves(guides, line);
    // White's third move is in the guide left alone, the fourth in the next alone.
    expect([labels[4], labels[6]]).toEqual(['book', 'book']);
    expect(bookMoves(guides.slice(1), line)[4]).toBeUndefined();
    expect(bookMoves([], line)).toEqual(line.map(() => undefined));
  });
});

describe('placesIn', () => {
  const keys = lineKeys(line);
  const placesAt = (ply: number, through = guides) => placesIn(through, line, { ply, keys });

  it('places a position in the guide the game was in there', () => {
    expect(placesAt(4)).toEqual([{ lesson: 'boden-kieseritzky', place: 'inside' }]);
    expect(placesAt(7)).toEqual([expect.objectContaining({ lesson: 'italian' })]);
    expect(placesAt(2, guides.slice(1))).toEqual([]);
  });

  it("places it too in the guide left, where its own move led to the next one's position", () => {
    const next = { lesson: 'italian', place: 'inside' };
    expect(placesAt(6)).toEqual([next, { lesson: 'boden-kieseritzky', place: 'end' }]);
    // Not a move of the guide left.
    expect(placesAt(6, [{ lesson: MEETING_LESSONS.italian, ply: 0 }, guides[1]])).toEqual([next]);
  });
});
