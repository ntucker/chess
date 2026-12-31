import { describe, expect, it } from '@jest/globals';

import type { LiveShares } from '@/opportunity/walk';
import { game, profileOf } from '@/profile/profile.fixture';

import type { Lesson, Note } from './lesson';
import {
  ADVANCE,
  keyAfter,
  MAIN,
  readShippedLesson,
  SAMPLE,
  sampleView as view,
  TRAP,
  TRAP_PUNISHED,
  uci,
  uciLine,
  viewAfter,
  WITH_RARE,
  withMoves,
  withMistakeLine,
} from './lesson.fixture';
import { guideLesson } from './openings.fixture';
import { guideMove, isGuideRow, lineKeys, mainCandidate } from './select';
import {
  againstPerson,
  type LessonView,
  lessonView,
  type Pointer,
  preview,
  type ShownNote,
} from './view';

describe('lessonView', () => {
  it('places the position in the guide, and says whether the learner is to move', () => {
    expect(view(MAIN)).toMatchObject({
      key: keyAfter(...MAIN),
      learnerToMove: false,
      place: 'inside',
    });
    expect(view(ADVANCE)).toMatchObject({ learnerToMove: true, place: 'inside' });
    expect(view([...ADVANCE, 'Bf5', 'Nf3', 'e6', 'Be2', 'c5', 'O-O', 'Nc6']).place).toBe('end');
    expect(view([...ADVANCE, 'a6']).place).toBe('beyond');
  });

  it('ends a guide line where the file keeps an entry without moves, however it was reached', () => {
    const lesson = {
      ...SAMPLE,
      positions: {
        ...SAMPLE.positions,
        [keyAfter(...ADVANCE, 'a6')]: { variation: 'advance', moves: [] },
      },
    };
    expect(viewAfter(lesson, [...ADVANCE, 'a6'])).toMatchObject({ place: 'end', candidates: [] });
  });

  it("ends a guide line where the guide's move leads off the file, as the shipped lessons do", () => {
    const lesson = readShippedLesson('caro-kann');
    const line: string[] = [];
    let entry = lesson.positions[lineKeys(line).at(-1)!];
    while (entry) {
      line.push(entry.moves[0].uci);
      entry = lesson.positions[lineKeys(line).at(-1)!];
    }
    const at = (ply: number) => lessonView({ lesson, line, ply, opponent: 1500 });
    expect(at(line.length)).toMatchObject({ place: 'end', lineEnd: line.length });
    expect(at(line.length - 1)).toMatchObject({ place: 'inside', lineEnd: undefined });
  });

  it("lists the candidates in the opponent's band", () => {
    expect(view(MAIN, { opponent: 1100 }).candidates[0].san).toBe('exd5');
    expect(view(MAIN, { opponent: 1500 }).candidates[0].san).toBe('e5');
    expect(view([...ADVANCE, 'a6']).candidates).toEqual([]);
  });

  describe('against a person', () => {
    /** Ned as White after `MAIN`: 3.e5 twice, and once each the guide's 3.Nc3 and 3.f3, which it lacks. */
    const NED = profileOf(
      ...['e5', 'e5', 'Nc3', 'f3'].map((san) => game('white', ...MAIN, san)),
      // His games as Black are no replies of White's.
      game('black', ...ADVANCE, 'a6'),
    );
    const counts = (sans: string[]) =>
      view(sans, { profile: NED }).candidates.map((row) => [row.san, row.theirGames, row.share]);

    it('lists what they played first, the guide’s or not, then what they never played', () => {
      expect(counts(MAIN)).toEqual([
        ['e5', 2, 0.5],
        ['Nc3', 1, 0.25],
        ['f3', 1, 0.25],
        ['exd5', 0, 0],
        ['Nd2', 0, 0],
      ]);
      expect(view(MAIN, { profile: NED }).theirs).toEqual({
        name: 'Ned',
        games: 4,
        rated: expect.any(String),
      });
    });

    it("lists their moves past the guide, and the band's where they have no game", () => {
      const past = profileOf(game('white', ...ADVANCE, 'a6', 'f4'));
      expect(view([...ADVANCE, 'a6'], { profile: past })).toMatchObject({
        place: 'beyond',
        candidates: [{ san: 'f4', theirGames: 1, share: 1 }],
      });
      const unmet = [...ADVANCE, 'Bf5'];
      expect(view(unmet, { profile: NED })).toEqual(view(unmet));
    });

    it("keeps what players at their level do beside their games: the guide's count until lichess's are in", () => {
      const levels = (seen: LessonView) =>
        seen.candidates.map(({ san, theirGames, atLevel }) => [san, theirGames, atLevel?.share]);
      const alone = view(MAIN);
      const guided = view(MAIN, { profile: NED });
      const shareOf = (san: string) => alone.candidates.find((row) => row.san === san)!.share;
      expect(levels(guided)).toEqual([
        ['e5', 2, shareOf('e5')],
        ['Nc3', 1, shareOf('Nc3')],
        ['f3', 1, undefined],
        ['exd5', 0, shareOf('exd5')],
        ['Nd2', 0, shareOf('Nd2')],
      ]);
      // Maia, asked while signed out, fills in only what the guide doesn't count.
      const maia: LiveShares = {
        shares: { [uci(...MAIN, 'e5')]: 0.9, [uci(...MAIN, 'f3')]: 0.05 },
        source: { from: 'maia', rating: 1500 },
      };
      const filled = againstPerson(alone, 1500, NED, { level: maia });
      expect(levels(filled)).toEqual(
        levels(guided).map(([san, games, share]) => [san, games, share ?? 0.05]),
      );

      // It replaces the guide's own estimates, so every row's come from one source.
      const key = keyAfter(...MAIN);
      const few = { ...SAMPLE.positions[key], games: Array(5).fill(50) };
      const thin = withMoves(
        { ...SAMPLE, positions: { ...SAMPLE.positions, [key]: few } },
        key,
        (moves) => moves.map((move) => ({ ...move, estimate: Array(5).fill(0.3) })),
      );
      const thinly = { ...alone, guides: [thin] };
      expect(levels(againstPerson(thinly, 1500, NED))).toEqual([
        ['e5', 2, 0.3],
        ['Nc3', 1, 0.3],
        ['f3', 1, undefined],
        ['exd5', 0, 0.3],
        ['Nd2', 0, 0.3],
      ]);
      const estimated = againstPerson(thinly, 1500, NED, {
        level: maia,
      });
      expect(levels(estimated)).toEqual([
        ['e5', 2, 0.9],
        ['Nc3', 1, 0],
        ['f3', 1, 0.05],
        ['exd5', 0, 0],
        ['Nd2', 0, 0],
      ]);

      // lichess's counts replace the guide's, so every row's come from one source.
      const counted: LiveShares = { ...maia, source: { from: 'lichess', band: 1400 } };
      const asked = againstPerson(alone, 1500, NED, {
        level: counted,
      });
      expect(levels(asked)).toEqual([
        ['e5', 2, 0.9],
        ['Nc3', 1, 0],
        ['f3', 1, 0.05],
        ['exd5', 0, 0],
        ['Nd2', 0, 0],
      ]);

      // Past the guide, the moves common at their level are listed too.
      const line = [...ADVANCE, 'a6'];
      const past = profileOf(game('white', ...line, 'f4'));
      const level: LiveShares = {
        shares: {
          [uci(...line, 'Nf3')]: 0.5,
          [uci(...line, 'f4')]: 0.07,
          [uci(...line, 'h4')]: 0.02,
        },
        source: { from: 'lichess', band: 1400 },
      };
      const seen = againstPerson(view(line), 1500, past, { level });
      expect(levels(seen)).toEqual([
        ['f4', 1, 0.07],
        ['Nf3', 0, 0.5],
      ]);
      expect(seen.theirs).toMatchObject({ level });
    });

    it('lists the moves they are likely to play where they have no game, beside those their level is', () => {
      const line = [...ADVANCE, 'a6'];
      const guess = (san: string, share: number, level: number) => ({
        uci: uci(...line, san),
        share,
        level,
      });
      const guessed = {
        rating: 1800,
        guesses: [
          guess('h4', 0.5, 0.05),
          guess('Nf3', 0.3, 0.6),
          guess('f4', 0.06, 0.2),
          guess('a4', 0.04, 0.02),
        ],
      } as const;
      const seen = againstPerson(view(line), 1500, NED, { guessed });
      expect(seen.candidates.map((row) => [row.san, row.share, row.atLevel])).toEqual(
        [
          ['h4', 0.5, 0.05],
          ['Nf3', 0.3, 0.6],
          ['f4', 0.06, 0.2],
        ].map(([san, share, level]) => [
          san,
          share,
          { share: level, sharedBy: { from: 'maia', rating: 1800 } },
        ]),
      );
      expect(seen.theirs).toMatchObject({ name: 'Ned', rated: 'about 1800' });
      expect(mainCandidate(seen.candidates)?.san).toBe('h4');
      // Their own games say more, and the learner's moves aren't theirs.
      expect(againstPerson(view(MAIN), 1500, NED, { guessed })).toEqual(
        view(MAIN, { profile: NED }),
      );
      expect(againstPerson(view(ADVANCE), 1500, NED, { guessed })).toEqual(view(ADVANCE));
    });

    it("lists the likely moves of the Maia that plays on, but not in a guide's place", () => {
      const past = [...ADVANCE, 'a6'];
      const shares = {
        [uci(...past, 'f4')]: 0.04,
        [uci(...past, 'Nf3')]: 0.3,
        [uci(...past, 'h4')]: 0.5,
      };
      const estimated = { rating: 1900, shares } as const;
      const seen = againstPerson(view(past), 1900, NED, { estimated });
      expect(seen.candidates.map(({ san, share }) => [san, share])).toEqual([
        ['h4', 0.5],
        ['Nf3', 0.3],
      ]);
      expect(seen.theirs).toMatchObject({ name: 'Maia 1900', estimates: { shares } });
      // Until Maia has answered, the list waits, as for guesses.
      const waiting = againstPerson(view(past), 1900, NED, {
        estimated: { rating: 1900, shares: {} },
      });
      expect(waiting).toMatchObject({ candidates: [], theirs: { name: 'Maia 1900' } });
      const unplayed = profileOf(game('white', 'd4', 'd5', 'c4'));
      expect(againstPerson(view(MAIN), 1900, unplayed, { estimated })).toEqual(view(MAIN));
    });

    it("keeps the guide's rows until the guesses are in", () => {
      const past = profileOf(game('white', 'd4', 'd5', 'c4'));
      const waiting = { guessed: { rating: 1500, guesses: [] } } as const;
      const seen = againstPerson(view(MAIN), 1500, past, waiting);
      expect(seen.candidates).toEqual(view(MAIN).candidates);
      expect(seen.theirs).toMatchObject({ name: 'Ned', guesses: [] });
      // Past the guide too, where Stockfish's rows then show no other share either.
      const beyond = againstPerson(view([...ADVANCE, 'a6']), 1500, NED, waiting);
      expect(beyond).toMatchObject({ candidates: [], theirs: { name: 'Ned', guesses: [] } });
    });

    it("lists the guide's moves too, however unlikely, in the order they are likely", () => {
      const moves = view(MAIN).candidates.map(({ move }) => move.uci);
      const past = profileOf(game('white', 'd4', 'd5', 'c4'));
      const guesses = [...moves].reverse().map((move, n) => ({
        uci: move,
        share: n ? 0.01 / n : 0.99,
        level: 0.01,
      }));
      const seen = againstPerson(view(MAIN), 1500, past, {
        guessed: { rating: 1500, guesses },
      });
      expect(seen.candidates.map(({ move }) => move.uci)).toEqual([...moves].reverse());
      expect(seen.candidates.every((row) => isGuideRow(row) && row.guessed)).toBe(true);
    });

    it("leaves the learner's own candidates as they are", () => {
      expect(view(ADVANCE, { profile: NED })).toEqual(view(ADVANCE));
    });
  });

  it('shows the notes of the move that led here, then those of the position', () => {
    const keys = lineKeys(uciLine(...ADVANCE));
    const e5 = guideMove(SAMPLE, keys[4], 'e4e5')!;
    expect(view(ADVANCE).notes).toMatchObject([
      ...e5.notes!.map((note) => ({ note, before: keys[4], after: keys[5] })),
      ...SAMPLE.positions[keys[5]].notes!.map((note) => ({ note, after: keys[5] })),
    ]);
    expect(view([]).notes).toMatchObject(
      SAMPLE.positions[keys[0]].notes!.map((note) => ({ note, after: keys[0] })),
    );
    expect(view([...ADVANCE, 'a6']).notes).toEqual([]);
  });

  describe('where another order of its moves has the note', () => {
    // The note is on 2...d5, played last; the other order plays it first.
    const drawn: Note = {
      text: 'You hold e4.',
      ideas: [{ type: 'purpose', from: 'd5', relation: 'controls', targets: ['e4'] }],
    };
    const lesson = (...onNf6: Note[]) => {
      const guide = guideLesson(
        'anti-london',
        'black',
        ['d4', 'd5', 'Bf4', 'Nf6', 'e3'],
        ['d4', 'Nf6', 'Bf4', 'd5'],
      );
      const noted = withMoves(guide, keyAfter('d4', 'Nf6', 'Bf4'), (moves) =>
        moves.map((move) => ({ ...move, notes: [{ text: 'Your main move.' }, drawn] })),
      );
      return withMoves(noted, keyAfter('d4', 'd5', 'Bf4'), (moves) =>
        moves.map((move) => ({ ...move, notes: onNf6 })),
      );
    };
    const words = (notes: readonly ShownNote[]) =>
      notes.map(({ lead, note: { text } }) => [lead, text]);
    const after = (of: Lesson, ...sans: string[]) =>
      words(
        lessonView({ lesson: of, line: uciLine(...sans), ply: sans.length, opponent: 1500 }).notes,
      );

    it('shows what that draws, led by the move it was written for, after the words of the move played', () => {
      const own = { text: 'You develop.' };
      expect(after(lesson(own), 'd4', 'd5', 'Bf4', 'Nf6')).toEqual([
        [undefined, own.text],
        ['If 2…d5 came last', drawn.text],
      ]);
      // Also in the preview of the move.
      const line = uciLine('d4', 'd5', 'Bf4');
      const before = lessonView({ lesson: lesson(), line, ply: 3, opponent: 1500 });
      const shown = preview(before, { at: 'row', uci: 'g8f6' });
      expect(shown?.kind === 'candidate' && words(shown.notes)).toEqual([
        ['If 2…d5 came last', drawn.text],
      ]);
      // In its own order it is the move's.
      expect(after(lesson(), 'd4', 'Nf6', 'Bf4', 'd5')).toEqual([
        [undefined, 'Your main move.'],
        [undefined, drawn.text],
      ]);
    });

    it("keeps to the move's own where that draws something", () => {
      const own = { ...drawn, text: 'Your knight holds e4 too.' };
      expect(after(lesson(own), 'd4', 'd5', 'Bf4', 'Nf6')).toEqual([[undefined, own.text]]);
    });

    it('shows none of a move the line never played', () => {
      // The pawn went to d5 in two steps, so 2...d5 was never played.
      const slow = guideLesson('slow', 'black', ['d4', 'd6', 'Bf4', 'Nf6', 'Bg3', 'd5', 'Bf4']);
      const merged = { ...lesson(), positions: { ...slow.positions, ...lesson().positions } };
      expect(after(merged, 'd4', 'd6', 'Bf4', 'Nf6', 'Bg3', 'd5', 'Bf4')).toEqual([]);
    });
  });

  it("says which notes name a move the learner's side plays next", () => {
    // The position's note on the Advance names ...c5, a book move there.
    const [move, position] = view(ADVANCE).notes;
    expect(move).toMatchObject({ names: { moves: new Set(['e5d6', 'e5f6']) }, givesAway: false });
    expect(position).toMatchObject({ names: { moves: new Set(['c6c5']) }, givesAway: true });
  });

  it("holds Practice's card: after the learner's move, the position it was played in too", () => {
    const [move, position] = view(ADVANCE).notes;
    // On the learner's turn the position's notes are the next card's.
    expect(view(ADVANCE).card).toEqual([move]);
    // After 3...Bf5 the Advance's note on ...c5 shows, tested against Black's next move, ...e6.
    const played = view([...ADVANCE, 'Bf5']).card.filter(({ after }) => after === position.after);
    expect(played).toEqual([{ ...position, givesAway: false }]);
  });

  it('keeps the earlier notes that gave a move away, with where that stopped', () => {
    // 1...c6's note names ...d5, and its arrow cxd5 (the Exchange's recapture): next until 3.e5.
    // 2...d5's arrow is ...dxe4, Black's next move after 3.Nc3: until 3.e5 too.
    expect(view(ADVANCE).gaveAway).toEqual([
      expect.objectContaining({
        ply: 2,
        lead: 'On 1…c6',
        holds: [true, true, true, false],
        note: expect.objectContaining({ text: expect.stringMatching(/You prepare d5/) }),
      }),
      expect.objectContaining({ ply: 4, holds: [true, false] }),
    ]);
    // Still named next.
    expect(view(MAIN).gaveAway.map(({ holds }) => holds)).toEqual([[true, true, true]]);
  });

  it('keeps the card of the position the last move was played in', () => {
    const played = view([...ADVANCE, 'Bf5']).playedFrom;
    expect(played).toEqual(view(ADVANCE).notes);
    // Not an empty card: the position's own notes are there.
    expect(played.some(({ after }) => after === keyAfter(...ADVANCE))).toBe(true);
    expect(view([]).playedFrom).toEqual([]);
  });

  it('names the variation, keeping the last one passed beyond the guide', () => {
    const names = (sans: string[]) => view(sans).variation.map(({ name }) => name);
    expect(names(ADVANCE)).toEqual(['Caro-Kann Defence', 'Advance Variation']);
    expect(names([...ADVANCE, 'a6', 'Nf3'])).toEqual(['Caro-Kann Defence', 'Advance Variation']);
  });

  it('shows the position at the cursor, with every move judged against the guide', () => {
    const shown = view([...ADVANCE, 'a6'], { ply: 2 });
    expect(shown.key).toBe(keyAfter('e4', 'c6'));
    expect(shown.candidates.map(({ san }) => san)).toEqual(['d4']);
    expect(shown.variation.map(({ name }) => name)).toEqual(['Caro-Kann Defence']);
    expect(shown.guides).toEqual([SAMPLE]);
  });

  describe('trap', () => {
    const LANDED = [...TRAP, 'Nxe5', 'Nxe5'];

    it('follows the guide from a marked move, in the shipped Caro-Kann', () => {
      // After 5...Qa5+? 6.Bd2 the guide's most played reply for Black is 6...Qb6, then 7.fxe4.
      const lesson = readShippedLesson('caro-kann');
      const start = ['e4', 'c6', 'd4', 'd5', 'e5', 'Bf5', 'g4', 'Be4', 'f3', 'Qa5+', 'Bd2'];
      const line = uciLine(...start);
      const trap = lessonView({ lesson, line, ply: line.length, opponent: 1500 }).trap;
      expect(trap!.trap.moves.slice(0, 4)).toEqual(['d8a5', 'c1d2', 'a5b6', 'f3e4']);
    });

    it('is absent until the punishing reply is played', () => {
      expect(view(TRAP).trap).toBeUndefined();
      expect(view([...TRAP, 'Nxe5']).trap).toBeUndefined();
      expect(view([...TRAP, 'e6']).trap).toBeUndefined();
    });

    it('lands at the punishing reply, with its note and where its tempting move is', () => {
      const { trap } = view(LANDED);
      expect(trap).toMatchObject({
        ply: TRAP.length,
        landed: keyAfter(...LANDED),
        trap: { type: 'trap', verdict: 'losesMaterial', learnerFalls: true },
      });
      expect(trap!.trap.moves).toEqual(uciLine(...TRAP_PUNISHED).slice(TRAP.length));
      expect(trap!.note).toMatchObject({
        note: expect.objectContaining({ ideas: expect.arrayContaining([trap!.trap]) }),
        after: keyAfter(...TRAP),
      });
    });

    it('lands a one-move trap at its only move', () => {
      const lesson = withMistakeLine(SAMPLE, keyAfter(...TRAP), uci(...TRAP, 'Nxe5'), []);
      const line = uciLine(...TRAP, 'Nxe5');
      expect(lessonView({ lesson, line, ply: line.length, opponent: 1500 }).trap).toMatchObject({
        ply: TRAP.length,
        landed: keyAfter(...TRAP, 'Nxe5'),
      });
    });

    it('follows the cursor, and stays as the line goes on, in the trap or out of it', () => {
      expect(view(LANDED, { ply: LANDED.length - 1 }).trap).toBeUndefined();
      expect(view(TRAP_PUNISHED).trap).toMatchObject({ ply: TRAP.length });
      expect(view([...LANDED, 'Be6']).trap).toMatchObject({ ply: TRAP.length });
    });
  });
});

describe('preview', () => {
  const drag = (from: string, to: string): Pointer => ({
    at: 'drag',
    from: from as never,
    to: to as never,
  });
  const previewing = (sans: string[], pointer: Pointer) => preview(view(sans), pointer);

  it("previews a row's move, sliding it, with the move's notes and its position's", () => {
    const shown = previewing(MAIN, { at: 'row', uci: 'e4e5' });
    expect(shown).toMatchObject({ kind: 'candidate', candidate: { san: 'e5' }, slide: true });
    expect(shown?.kind === 'candidate' && shown.notes).toEqual(view(ADVANCE).notes);
  });

  it("previews an opportunity row's set-up as the row gives it", () => {
    const setup = {
      kind: 'setup',
      at: keyAfter(...ADVANCE, 'Bf5'),
      mistake: 'f1d3',
      mates: false,
    } as const;
    expect(previewing(MAIN, { at: 'opportunity', preview: setup })).toBe(setup);
  });

  it("previews a dragged piece's move onto the square without sliding it, with its notes", () => {
    const shown = previewing(MAIN, drag('e4', 'e5'));
    expect(shown).toMatchObject({ kind: 'candidate', candidate: { san: 'e5' }, slide: false });
    expect(shown?.kind === 'candidate' && shown.notes).toEqual(view(ADVANCE).notes);
    expect(previewing(MAIN, drag('e4', 'd5'))).toMatchObject({ candidate: { san: 'exd5' } });
    expect(previewing(MAIN, drag('b1', 'c3'))).toMatchObject({ candidate: { san: 'Nc3' } });
  });

  it('previews nothing elsewhere', () => {
    expect(previewing(MAIN, drag('b1', 'a3'))).toBeUndefined();
    expect(previewing(MAIN, drag('h7', 'h6'))).toBeUndefined();
    expect(previewing(MAIN, { at: 'row', uci: 'a2a3' })).toBeUndefined();
  });

  it("previews the dragged piece's move where two land on one square", () => {
    const lesson = withMoves(SAMPLE, keyAfter(...MAIN), (moves) => [
      ...moves,
      { uci: 'c1d2', games: [100, 100, 100, 100, 100] },
    ]);
    const line = uciLine(...MAIN);
    const shown = lessonView({ lesson, line, ply: line.length, opponent: 1500 });
    expect(preview(shown, drag('c1', 'd2'))).toMatchObject({ candidate: { san: 'Bd2' } });
    expect(preview(shown, drag('b1', 'd2'))).toMatchObject({ candidate: { san: 'Nd2' } });
  });

  it("previews a castle with the king dropped on its square or on the rook's", () => {
    const beforeCastling = [...ADVANCE, 'Bf5', 'Nf3', 'e6', 'Be2', 'c5'];
    const castle = { candidate: { san: 'O-O' } };
    expect(previewing(beforeCastling, drag('e1', 'g1'))).toMatchObject(castle);
    expect(previewing(beforeCastling, drag('e1', 'h1'))).toMatchObject(castle);
    expect(previewing(beforeCastling, drag('h1', 'f1'))).toBeUndefined();
  });

  describe('a rare move', () => {
    const rareView = view(MAIN, { lesson: WITH_RARE });

    it('previews when its piece is dragged there, and from its row', () => {
      expect(preview(rareView, drag('h2', 'h3'))).toMatchObject({
        candidate: { san: 'h3', rare: true },
        slide: false,
      });
      expect(preview(rareView, { at: 'row', uci: 'h2h3' })).toMatchObject({
        candidate: { san: 'h3' },
        slide: true,
      });
    });
  });
});
