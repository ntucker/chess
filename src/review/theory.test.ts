import { describe, expect, it } from '@jest/globals';

import type { BookLabels } from '@/analysis/quality';
import type { Color } from '@/game/replay';
import { gameGuides, guideAlone } from '@/lesson/guides';
import { ADVANCE, keyAfter, SAMPLE, TRAP, uciLine, withMoves } from '@/lesson/lesson.fixture';
import {
  guideLesson,
  guidesThrough,
  MEETING_INDEX,
  meetingGuides,
  MEETING_LESSONS,
  MEETING_LINE,
} from '@/lesson/openings.fixture';
import { guidePath, lessonIndex } from '@/lesson/openings';
import { lineKeys } from '@/lesson/select';

import { gameTheory, judgingGuides, learnerLeft } from './theory';

const theoryOf = (...sans: string[]) => {
  const moves = uciLine(...sans);
  return gameTheory(guideAlone(SAMPLE, moves), moves);
};

describe('judgingGuides', () => {
  const line = uciLine(...MEETING_LINE);

  it("goes through the named lesson's side's guides, a side line too where it never gets to that lesson", () => {
    const judging = judgingGuides(MEETING_INDEX, 'black', 'italian', line);
    expect(judging).toBe(guidePath(MEETING_INDEX, 'white', line));
    const aside = uciLine('e4', 'e5', 'Nf3', 'Nf6', 'd4');
    const tried = judgingGuides(MEETING_INDEX, 'black', 'italian', line, aside);
    expect(tried).toBe(guidePath(MEETING_INDEX, 'white', aside));
  });

  it("judges the game, and each side line, by a named lesson the game doesn't lead to", () => {
    const other = uciLine('d4', 'd5');
    expect(judgingGuides(MEETING_INDEX, 'white', 'italian', other).named).toBe('italian');
    expect(judgingGuides(MEETING_INDEX, 'white', 'italian', other, line).named).toBe('italian');
  });

  it("goes through the learner's own side's guides, or the other side's where only it has any", () => {
    const white = guidePath(MEETING_INDEX, 'white', line);
    expect(judgingGuides(MEETING_INDEX, 'white', undefined, line)).toBe(white);
    expect(judgingGuides(MEETING_INDEX, 'black', undefined, line)).toBe(white);
    const none = uciLine('a3');
    expect(judgingGuides(MEETING_INDEX, 'black', undefined, none).side).toBe('black');
  });
});

describe('gameTheory', () => {
  it('marks where a side leaves the guide, and the moves after it out', () => {
    // White's 4.h4 isn't among the guide's replies to 3...Bf5.
    const theory = theoryOf(...ADVANCE, 'Bf5', 'h4', 'h5');
    expect(theory?.steps).toEqual(['in', 'in', 'in', 'in', 'in', 'in', 'left', 'out']);
    expect(theory?.departure).toEqual({ kind: 'left', ply: 6 });
  });

  it("marks where the guide's line ends", () => {
    // The guide's line ends with 6...e6: the position after it has no entry.
    const theory = theoryOf(...TRAP, 'e6', 'Be2');
    expect(theory?.steps.slice(-2)).toEqual(['in', 'out']);
    expect(theory?.departure).toEqual({ kind: 'ended', ply: TRAP.length + 1 });
  });

  it('follows a game the guide covers to its last move', () => {
    expect(theoryOf(...ADVANCE, 'Bf5')?.departure).toEqual({ kind: 'followed' });
  });

  it('follows a game from one guide into another its moves lead to', () => {
    const theoryAlong = (...sans: string[]) => {
      const moves = uciLine(...sans);
      return gameTheory(meetingGuides(moves), moves);
    };
    expect(theoryAlong(...MEETING_LINE)?.departure).toEqual({ kind: 'followed' });
    expect(theoryAlong(...MEETING_LINE, 'a3')?.departure).toEqual({ kind: 'left', ply: 8 });
    // 2.Bc4 is on neither guide's line, 3.Nf3 on none before the Italian's, which it gets to.
    const detour = theoryAlong('e4', 'e5', 'Bc4', 'Nc6', 'Nf3', 'Nf6', 'Ng5', 'a6');
    expect(detour?.departure).toEqual({ kind: 'left', ply: 7 });
    expect(detour?.steps.slice(0, 7)).toEqual(Array(7).fill('in'));
  });

  it("doesn't count a move off the guide that leads into another as leaving", () => {
    const moves = uciLine(...MEETING_LINE);
    const keys = lineKeys(moves);
    // The Boden-Kieseritzky without 3...Nc6, which enters the Italian.
    const first = withMoves(MEETING_LESSONS['boden-kieseritzky'], keys[5], (replies) =>
      replies.filter(({ uci }) => uci !== moves[5]),
    );
    const guides = meetingGuides(moves, { ...MEETING_LESSONS, 'boden-kieseritzky': first });
    expect(gameTheory(guides, moves)?.departure).toEqual({ kind: 'followed' });
  });

  it("counts the learner's move off the guide's own as leaving, though another lesson has the position", () => {
    // 3.Bc4 enters the Bc4 System, but the Vienna recommends 3.f4.
    const moves = uciLine('e4', 'e5', 'Nc3', 'Nf6', 'Bc4', 'Nc6');
    const vienna = guideLesson('vienna', 'white', ['e4', 'e5', 'Nc3', 'Nf6', 'f4', 'd5']);
    const system = guideLesson('bc4-system', 'white', ['e4', 'e5', 'Bc4', 'Nf6', 'Nc3', 'Nc6']);
    const lessons = [vienna, system];
    const theory = gameTheory(guidesThrough(lessonIndex(lessons), 'white', moves, lessons), moves)!;
    expect(theory.steps).toEqual(['in', 'in', 'in', 'in', 'left', 'in']);
    expect(learnerLeft(theory, 'white', [], () => true)).toBe(4);
  });

  it("follows another guide's book move at a position both have", () => {
    // By 2.Bc4 the game is in the Open Game's guide, whose move is 4...d6; the Lucchini's is 4...f5.
    const moves = uciLine('e4', 'e5', 'Bc4', 'Bc5', 'Nf3', 'Nc6', 'd3', 'f5');
    const lessons = [
      guideLesson('open-game', 'black', ['e4', 'e5', 'Bc4', 'Bc5', 'Nf3', 'Nc6', 'd3', 'd6']),
      guideLesson('lucchini', 'black', ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'd3', 'f5']),
    ];
    const theory = gameTheory(guidesThrough(lessonIndex(lessons), 'black', moves, lessons), moves)!;
    expect(theory.recommends[7]).toBe(true);
    expect(theory.departure).toEqual({ kind: 'followed' });
    expect(learnerLeft(theory, 'black', [], () => true)).toBeUndefined();
  });

  it("ends the guide at a line's end, though the game goes back to the guide it was in", () => {
    // The London's line ends at 3.Bf4, and neither guide has the position after 3...c5.
    const moves = uciLine('d4', 'd5', 'Nc3', 'Nf6', 'Bf4', 'c5');
    const lessons = [
      withMoves(
        guideLesson('blackmar-diemer', 'white', ['d4', 'd5', 'Nc3', 'Nf6', 'e4']),
        keyAfter('d4', 'd5', 'Nc3', 'Nf6'),
        // Its 3.e4 not recommended, or 3.Bf4 would leave it.
        (moves) => moves.map(({ uci }) => ({ uci })),
      ),
      guideLesson('london', 'white', ['d4', 'd5', 'Bf4', 'Nf6', 'Nc3']),
    ];
    const guides = guidesThrough(lessonIndex(lessons), 'white', moves, lessons);
    expect(guides.path.steps.slice(-2).map(({ opening }) => opening)).toEqual([
      'london',
      'blackmar-diemer',
    ]);
    expect(gameTheory(guides, moves)?.departure).toEqual({ kind: 'ended', ply: 5 });
  });

  it("leaves a named lesson the game doesn't lead to by another opening's book move", () => {
    const moves = uciLine('d4');
    const lessons = [
      guideLesson('italian', 'white', ['e4', 'e5']),
      guideLesson('london', 'white', ['d4', 'd5']),
    ];
    const index = lessonIndex(lessons);
    const guides = gameGuides(index, judgingGuides(index, 'white', 'italian', moves), lessons);
    expect(gameTheory(guides, moves)?.departure).toEqual({ kind: 'left', ply: 0 });
  });

  it('has nothing to compare with where the guide has no moves at the start', () => {
    const moves = uciLine('d4', 'd5');
    const keys = lineKeys(moves);
    const { [keys[0]]: _, ...positions } = SAMPLE.positions;
    expect(gameTheory(guideAlone({ ...SAMPLE, positions }, moves), moves)).toBeUndefined();
  });
});

describe('learnerLeft', () => {
  const left = (sans: string[], learner: Color = 'black', book: BookLabels = []) => {
    const moves = uciLine(...sans);
    return learnerLeft(gameTheory(guideAlone(SAMPLE, moves), moves)!, learner, book, () => true);
  };

  it("finds the learner's first move off the guide where the guide recommends one", () => {
    expect(left([...ADVANCE, 'a6'])).toBe(5);
  });

  it("counts a move the guide lists but doesn't recommend as leaving it", () => {
    // 6...Nxe5 is a mistake the guide marks, not its book move.
    expect(left([...TRAP, 'Nxe5'])).toBe(TRAP.length);
  });

  it('is undefined while the learner follows the guide, or once it has no moves to compare with', () => {
    expect(left(ADVANCE)).toBeUndefined();
    expect(left(['e4', 'c6', 'a3', 'a6'])).toBeUndefined();
  });

  it("is undefined where the guide is the other side's lesson, which recommends no move of theirs", () => {
    // The Caro-Kann guide doesn't list White's 4.h4, but recommends no White move to retry with.
    expect(left([...ADVANCE, 'Bf5', 'h4'], 'white')).toBeUndefined();
  });

  it('skips a move the review counts as book: a pick of another opening', () => {
    // 3...a6 isn't the guide's, but the review counts it as book, as it would another opening's first move.
    const book = [undefined, undefined, undefined, undefined, undefined, 'book' as const];
    expect(left([...ADVANCE, 'a6'], 'black', book)).toBeUndefined();
  });
});
