import { describe, expect, it } from '@jest/globals';

import type { EngineVerdict, MoveQuality } from '@/analysis/quality';
import { sanAt } from '@/game/replay';
import type { Guess } from '@/profile/habits';
import { game, profileOf } from '@/profile/profile.fixture';
import type { AnalysisSearch, MovesSearch, SearchState } from '@/resources/analysis';
import type { LiveShares } from '@/opportunity/walk';

import {
  cueActs,
  guidance,
  type EngineView,
  type Guidance,
  type GuidanceInput,
  type LessonMode,
  type LessonSwitches,
  listedEngineMoves,
  listsOpportunities,
  opportunitiesShown,
  notePlayback,
  type ShownIdea,
  shownRows,
  listsOtherSteps,
  stepRows,
  judgedList,
  verdictSearch,
  withoutAnswersAt,
} from './guidance';
import type { Lesson } from './lesson';
import type { BoardIdea, BoardNote } from './mistakes';
import type { TrapStep } from './opportunityGuide';
import { type Candidate, engineCandidates } from './select';
import {
  ADVANCE,
  keyAfter,
  MAIN,
  SAMPLE,
  sampleView,
  TRAP,
  TRAP_PUNISHED,
  uci,
  uciLine,
  viewAfter,
  WITH_RARE,
  withMistakeLine,
  withMoves,
  quietNote,
  readShippedLesson,
} from './lesson.fixture';
import {
  againstPerson,
  type LessonView,
  lessonView,
  type Pointer,
  preview,
  previewedCandidate,
} from './view';

/** The trap the sample sets, fallen into: the tempting move and the punishing reply. */
const LANDED = [...TRAP, 'Nxe5', 'Nxe5'];
const ALL_ON: LessonSwitches = { auto: true, showMoves: true, showTraps: true };
const ENGINE = { best: 'g8f6', final: true };
const EVEN = { score: 0.5, pawns: 0 };
/** Where a step that leads on heads: any position, since these tests don't read it. */
const SET_UP = 'set-up';

/** Stockfish's view after `sans`: `best`, and `top` as its top moves' rows there. */
function engineView(
  sans: string[],
  {
    best,
    top = [],
    final,
    verdicts,
  }: {
    best?: string;
    top?: string[];
    final?: boolean;
    verdicts?: ReadonlyMap<string, EngineVerdict>;
  },
) {
  const { key } = sampleView(sans);
  const moves = top.map((uci) => ({ uci, evaluation: EVEN }));
  return { best, top: engineCandidates(key, moves), final, verdicts };
}

function shown(
  sans: string[],
  mode: LessonMode,
  switches: Partial<LessonSwitches> = {},
  {
    pointer,
    lifted,
    engine = ENGINE,
    picking = sans.length === 0,
    refutation,
    quality,
    steps,
    quiet = false,
  }: {
    pointer?: Pointer;
    lifted?: Candidate['from'];
    engine?: {
      best?: string;
      top?: string[];
      final?: boolean;
      verdicts?: ReadonlyMap<string, EngineVerdict>;
    };
    picking?: boolean;
    refutation?: string;
    quality?: MoveQuality;
    steps?: ReadonlyMap<string, TrapStep>;
    /** The card's notes name no move (`quietNote`), as most don't: the sample's often name the next. */
    quiet?: boolean;
  } = {},
): Guidance {
  const view = quiet ? quietView(sampleView(sans)) : sampleView(sans);
  const stockfish = engineView(sans, engine);
  // As useLesson does: a pointer previews only the rows the list shows.
  const listed = listedEngineMoves(view, mode, picking, stockfish.top, stockfish.final);
  return guidance({
    view,
    mode,
    switches: { ...ALL_ON, ...switches },
    picking,
    preview: pointer && preview(view, pointer, listed),
    lifted,
    engine: { ...stockfish, top: listed },
    refutation,
    quality,
    steps,
  });
}

/** `view` with notes that name no move (`quietNote`). */
const quietView = (view: LessonView): LessonView => ({
  ...view,
  notes: view.notes.map(quietNote),
  playedFrom: view.playedFrom.map(quietNote),
  card: view.card.map(quietNote),
  gaveAway: [],
});

/** What a guidance shows, in words: candidates by SAN, notes by kind, ideas by type. */
const summary = (shown: Guidance) => ({
  candidates: shown.candidates.map(({ san }) => san),
  preview: previewedCandidate(shown.preview)?.san,
  notes: shown.notes.map(({ before }) => (before ? 'move' : 'position')),
  ideas: shown.ideas.map(({ idea }) => idea.type),
  best: shown.best,
  top: shown.top.map(({ san }) => san),
});

describe('guidance', () => {
  describe('Explore', () => {
    it("shows everything on the learner's turn; Stockfish's best is tagged only when the guide lacks it", () => {
      expect(summary(shown(ADVANCE, 'explore'))).toEqual({
        candidates: ['Bf5', 'c5'],
        preview: undefined,
        notes: ['move', 'position'],
        ideas: ['purpose', 'imbalance', 'structure', 'structure'],
        best: 'g8f6',
        top: [],
      });
      expect(
        shown(ADVANCE, 'explore', {}, { engine: { best: 'c8f5', final: true } }).best,
      ).toBeUndefined();
      // Inside the guide, a move outside it waits for the search to finish.
      expect(shown(ADVANCE, 'explore', {}, { engine: { best: 'g8f6' } }).best).toBeUndefined();
    });

    it("shows the opponent's candidates with auto play on and off", () => {
      expect(shown(MAIN, 'explore', { auto: true }).candidates).toHaveLength(4);
      expect(shown(MAIN, 'explore', { auto: false }).candidates).toHaveLength(4);
    });

    it("draws nothing of the game's beside a set-up's preview, and keeps the game's notes", () => {
      const setup: Pointer = {
        at: 'opportunity',
        preview: { kind: 'setup', at: keyAfter(...ADVANCE, 'Bf5'), mistake: 'f1d3', mates: false },
      };
      const resting = shown(ADVANCE, 'explore');
      const previewing = shown(ADVANCE, 'explore', {}, { pointer: setup, refutation: 'c8f5' });
      expect(previewing.preview).toBe(setup.preview);
      expect(previewing.notes).toEqual(resting.notes);
      expect(previewing).toMatchObject({
        drawnCandidates: [],
        drawn: [],
        pointable: [],
        best: undefined,
        refutation: undefined,
      });
      // Practice lists no opportunities, so a set-up left pointed at shows nothing.
      expect(shown(MAIN, 'practice', { auto: false }, { pointer: setup }).preview).toBeUndefined();
    });

    it("draws nothing of the game's beside a guide row's preview either, in Explore only", () => {
      const row: Pointer = {
        at: 'opportunity',
        preview: { kind: 'guideRow', at: keyAfter(...ADVANCE), reply: 'c8f5', mistake: false },
      };
      const previewing = shown(ADVANCE, 'explore', {}, { pointer: row, refutation: 'c8f5' });
      expect(previewing.preview).toBe(row.preview);
      expect(previewing).toMatchObject({ drawnCandidates: [], drawn: [], refutation: undefined });
      expect(shown(MAIN, 'practice', { auto: false }, { pointer: row }).preview).toBeUndefined();
    });

    it("shows a previewed move's notes and ideas in place of the position's", () => {
      const previewing = shown(ADVANCE, 'explore', {}, { pointer: { at: 'row', uci: 'c8f5' } });
      expect(summary(previewing)).toMatchObject({
        preview: 'Bf5',
        notes: ['move'],
        ideas: ['plan'],
      });
    });

    it("hands Stockfish's verdicts on the candidates to the list, only in Explore", () => {
      const verdicts = new Map([
        [
          'c8f5',
          { quality: 'good', change: { label: '\u22120.1', description: '' }, loss: 0.01 },
        ] as const,
      ]);
      const at = (sans: string[], mode: LessonMode, engine: EngineView = { verdicts }) =>
        guidance({
          view: sampleView(sans),
          mode,
          switches: ALL_ON,
          picking: sans.length === 0,
          engine,
        }).verdicts;
      expect(at(ADVANCE, 'explore')).toBe(verdicts);
      // None judged yet: the list shows verdicts, and waits for them.
      expect(at(ADVANCE, 'explore', {})).toEqual(new Map());
      expect(at(ADVANCE, 'practice')).toBeUndefined();
      // The moves that pick the opening are judged too.
      expect(at([], 'explore')).toBe(verdicts);
    });

    it("points out the other side's marked mistakes only in Explore, on its turn, off the picking moves", () => {
      // After 1.e4 c6 2.d4 d5 White's 3.e5 is marked; the sample's learner plays Black.
      const marked = withMoves(SAMPLE, keyAfter(...MAIN), (moves) =>
        moves.map((move) => (move.uci === uci(...ADVANCE) ? { ...move, mistake: {} } : move)),
      );
      const at = (sans: string[], mode: LessonMode) => [
        ...guidance({
          view: viewAfter(marked, sans),
          mode,
          switches: ALL_ON,
          picking: sans.length === 0,
        }).opportunities,
      ];
      expect(at(MAIN, 'explore')).toEqual([uci(...ADVANCE)]);
      expect(at(MAIN, 'practice')).toEqual([]);
      expect(at([], 'explore')).toEqual([]);
      // The same marked mistake, where the board still picks the opening.
      const picking = guidance({
        view: viewAfter(marked, MAIN),
        mode: 'explore',
        switches: ALL_ON,
        picking: true,
      });
      expect([...picking.opportunities]).toEqual([]);
      // The learner's own marked move is a trap, not an opportunity.
      const learnerMarked = withMoves(SAMPLE, keyAfter(...ADVANCE), (moves) =>
        moves.map((move) => ({ ...move, mistake: {} })),
      );
      const learnerTurn = guidance({
        view: viewAfter(learnerMarked, ADVANCE),
        mode: 'explore',
        switches: ALL_ON,
        picking: false,
      });
      expect([...learnerTurn.opportunities]).toEqual([]);
    });

    it("points out the mistakes the list's steps count too, on the picking moves as well", () => {
      const reply = { kind: 'reply', among: [], mates: false, best: false } as const;
      const [nc3, exd5] = [uci(...MAIN, 'Nc3'), uci(...MAIN, 'exd5')];
      const steps = new Map<string, TrapStep>([
        [nc3, { ...reply, cost: 0.3 }],
        [exd5, reply],
      ]);
      const at = (mode: LessonMode, picking: boolean) => {
        const view = viewAfter(SAMPLE, MAIN);
        return [...guidance({ view, mode, switches: ALL_ON, picking, steps }).opportunities];
      };
      expect(at('explore', false)).toEqual([nc3]);
      expect(at('explore', true)).toEqual([nc3]);
      expect(at('practice', false)).toEqual([]);
    });

    it("lists Stockfish's top three beyond the guide, and at a guide end, marking the first as best", () => {
      const beyond = [...ADVANCE, 'a6'];
      // One analysis names the best move and lists the top three.
      const engine = { best: 'g1f3', top: ['g1f3', 'c2c3', 'f1d3'] };
      expect(summary(shown(beyond, 'explore', {}, { engine }))).toMatchObject({
        candidates: [],
        best: 'g1f3',
        top: ['Nf3', 'c3', 'Bd3'],
      });
      const end = [...ADVANCE, 'Bf5', 'Nf3', 'e6', 'Be2', 'c5', 'O-O', 'Nc6'];
      const atEnd = shown(
        end,
        'explore',
        {},
        { engine: { best: 'c2c3', top: ['c2c3', 'c1e3', 'b1d2'] } },
      );
      expect(summary(atEnd)).toMatchObject({ best: 'c2c3', top: ['c3', 'Be3', 'Nbd2'] });
      // Before the analysis arrives, nothing is marked.
      expect(shown(beyond, 'explore', {}, { engine: {} }).best).toBeUndefined();
    });

    it("has them for the list after a line's end that keeps only marked mistakes", () => {
      const line = [...ADVANCE, 'a6', 'h4'];
      const g5 = { uci: 'g7g5', mistake: { cost: 0.2, line: [] } };
      const lesson = {
        ...SAMPLE,
        positions: {
          ...SAMPLE.positions,
          [keyAfter(...line)]: { variation: 'advance', moves: [g5] },
        },
      } as Lesson;
      const view = viewAfter(lesson, line);
      expect(view).toMatchObject({ place: 'end', candidates: [{ san: 'g5' }] });
      const { top } = engineView(line, { top: ['h7h5', 'c8f5'] });
      const listed = listedEngineMoves(view, 'explore', false, top, false);
      expect(listed.map(({ san }) => san)).toEqual(['h5', 'Bf5']);
    });

    it("previews and plays Stockfish's top moves as the guide's candidates", () => {
      const beyond = [...ADVANCE, 'a6'];
      const engine = { top: ['g1f3', 'c2c3', 'f1d3'] };
      const row = shown(beyond, 'explore', {}, { engine, pointer: { at: 'row', uci: 'c2c3' } });
      expect(row.preview).toMatchObject({ slide: true, candidate: { san: 'c3' } });
      expect(row.best).toBeUndefined();
      const drag = shown(
        beyond,
        'explore',
        {},
        {
          engine,
          pointer: { at: 'drag', from: 'f1', to: 'd3' },
        },
      );
      expect(drag.preview).toMatchObject({ slide: false, candidate: { san: 'Bd3' } });
      // A picked-up piece draws its top moves, as it draws its candidates.
      const pickedUp = shown(beyond, 'explore', {}, { engine, lifted: 'f1' });
      expect(pickedUp.drawnCandidates.map(({ san }) => san)).toEqual(['Bd3']);
      expect(pickedUp.best).toBeUndefined();
      // Practice hides them, as every hint.
      const practice = shown(beyond, 'practice', {}, { engine });
      expect(summary(practice)).toMatchObject({ top: [], best: undefined });
    });

    it("draws a person's own replies, not those they never play", () => {
      const played = profileOf(game('white', ...MAIN, 'Nc3'), game('white', ...MAIN, 'f3'));
      const view = sampleView(MAIN, { profile: played });
      const list = { view, mode: 'explore', switches: ALL_ON, picking: false } as const;
      const drawn = ({ drawnCandidates }: Guidance) => drawnCandidates.map(({ san }) => san);
      expect(drawn(guidance(list))).toEqual(['Nc3', 'f3']);
      expect(guidance(list).main?.san).toBe('Nc3');
      // A piece picked up still lights every move listed.
      expect(drawn(guidance({ ...list, lifted: 'e4' }))).toEqual(['e5', 'exd5']);
    });

    it("lists Stockfish's best after a person's moves past the guide, once it is final", () => {
      const past = [...ADVANCE, 'a6'];
      const view = sampleView(past, { profile: profileOf(game('white', ...past, 'f4')) });
      const { top } = engineView(past, { top: ['g1f3', 'f1d3'] });
      const listed = (final: boolean) =>
        listedEngineMoves(view, 'explore', false, top, final).map(({ san }) => san);
      expect(listed(true)).toEqual(['Nf3']);
      expect(listed(false)).toEqual([]);
    });

    it("lists Stockfish's top moves past the guide until a person's are guessed", () => {
      const past = [...ADVANCE, 'a6'];
      const { top } = engineView(past, { top: ['g1f3', 'f1d3'] });
      const listed = (...guesses: Guess[]) => {
        const ned = profileOf(game('white', 'd4'));
        const guessed = { rating: 1500, guesses } as const;
        const view = againstPerson(sampleView(past), 1500, ned, { guessed });
        return listedEngineMoves(view, 'explore', false, top, false).map(({ san }) => san);
      };
      expect(listed()).toEqual(['Nf3', 'Bd3']);
      expect(listed({ uci: 'f2f4', share: 0.9, level: 0.1 })).toEqual([]);
    });

    it("draws Stockfish's best where only players at the person's level play it, listed once", () => {
      const past = [...ADVANCE, 'a6'];
      const played = profileOf(game('white', ...past, 'f4'));
      const level = { shares: { g1f3: 0.5 }, source: { from: 'lichess', band: 1400 } } as const;
      const engine = engineView(past, { top: ['g1f3'], best: 'g1f3', final: true });
      const shownWith = (shares?: LiveShares) => {
        const view = againstPerson(sampleView(past), 1500, played, { level: shares });
        const top = listedEngineMoves(view, 'explore', false, engine.top, true);
        const list = { view, mode: 'explore', switches: ALL_ON, picking: false } as const;
        const board = guidance({ ...list, engine: { ...engine, top } });
        return { ...summary(board), drawn: board.drawnCandidates.map(({ san }) => san) };
      };
      // Its row moves among the candidates once their level's shares are in; its arrow stays.
      const alone = { candidates: ['f4'], top: ['Nf3'], drawn: ['f4'], best: 'g1f3' };
      expect(shownWith()).toMatchObject(alone);
      expect(shownWith(level)).toMatchObject({ ...alone, candidates: ['f4', 'Nf3'], top: [] });
    });

    it("marks Stockfish's best that a person never plays only where the list shows it", () => {
      const profile = profileOf(game('white', ...MAIN, 'Nc3'));
      const view = sampleView(MAIN, { lesson: WITH_RARE, profile });
      const bestAt = (best: string) => {
        const engine = engineView(MAIN, { best, final: true });
        return guidance({ view, mode: 'explore', switches: ALL_ON, picking: false, engine }).best;
      };
      expect(bestAt('e4e5')).toBe('e4e5');
      expect(bestAt('b2b3')).toBeUndefined();
      expect(view.candidates.find(({ san }) => san === 'b3')?.rare).toBe(true);
    });

    it("lists Stockfish's best after the opponent's candidates when the guide lacks it", () => {
      // After MAIN the guide gives White e5, exd5, Nc3 and Nd2; Stockfish names f3.
      const engine = { best: 'f2f3', top: ['f2f3', 'e4e5', 'b1c3'], final: true };
      expect(summary(shown(MAIN, 'explore', {}, { engine }))).toMatchObject({
        candidates: ['e5', 'exd5', 'Nc3', 'Nd2'],
        best: 'f2f3',
        top: ['f3'],
      });
      // Its row previews, and its piece lights it, as a candidate's does.
      const row = shown(MAIN, 'explore', {}, { engine, pointer: { at: 'row', uci: 'f2f3' } });
      expect(row.preview).toMatchObject({ slide: true, candidate: { san: 'f3' } });
      const pickedUp = shown(MAIN, 'explore', {}, { engine, lifted: 'f2' });
      expect(pickedUp.drawnCandidates.map(({ san }) => san)).toEqual(['f3']);
      // Only the best, once final, when the guide lacks it, on the opponent's turn, in Explore.
      const notFinal = shown(MAIN, 'explore', {}, { engine: { ...engine, final: false } });
      const guides = { best: 'e4e5', top: ['e4e5', 'f2f3'], final: true };
      const learners = { best: 'g8f6', top: ['g8f6', 'c8f5'], final: true };
      expect(notFinal.top).toEqual([]);
      expect(shown(MAIN, 'explore', {}, { engine: guides }).top).toEqual([]);
      expect(shown(ADVANCE, 'explore', {}, { engine: learners }).top).toEqual([]);
      expect(shown(MAIN, 'practice', { auto: false }, { engine }).top).toEqual([]);
      expect(shown(MAIN, 'explore', {}, { engine, picking: true }).top).toEqual([]);
    });

    it('draws each idea in the position it is checked in', () => {
      // The position after ...c5 has its own note: the pawn on d4 attacks c5.
      const attack = shown([...ADVANCE, 'c5'], 'explore').ideas.find(
        ({ idea }) => idea.type === 'purpose',
      );
      expect(attack).toMatchObject({ idea: { from: 'd4' }, at: keyAfter(...ADVANCE, 'c5') });
      const ideas = shown(ADVANCE, 'explore').ideas;
      expect(ideas.map(({ at }) => at)).toEqual(ideas.map(() => keyAfter(...ADVANCE)));
    });
  });

  describe("the reply that punishes the learner's mistake", () => {
    // ...a6 leaves the guide; say it was a mistake that Nf3 punishes.
    const beyond = [...ADVANCE, 'a6'];
    const engine = { best: 'g1f3', top: ['g1f3', 'c2c3', 'f1d3'], final: true };
    const refutation = 'g1f3';

    it('marks it in place of the best, only in Explore with "Arrows" on', () => {
      const marked = shown(beyond, 'explore', {}, { engine, refutation });
      expect(marked.refutation).toBe('g1f3');
      expect(marked.best).toBeUndefined();
      expect(
        shown(beyond, 'explore', { showMoves: false }, { engine, refutation }).refutation,
      ).toBeUndefined();
      for (const showMoves of [true, false]) {
        expect(
          shown(beyond, 'practice', { showMoves }, { engine, refutation }).refutation,
        ).toBeUndefined();
      }
      // Its row stays listed beside the other top moves.
      expect(shown(beyond, 'explore', {}, { engine, refutation }).top).toHaveLength(3);
    });

    it("never marks the reply to the opponent's mistake: on the learner's turn it would be their move", () => {
      // After ADVANCE it is the learner's turn: say White's e5 was a mistake that ...c5 punishes.
      expect(shown(ADVANCE, 'explore', {}, { refutation: 'c7c5' }).refutation).toBeUndefined();
    });

    it('hides it while a move is previewed or a piece picked up', () => {
      const row = { at: 'row', uci: 'c2c3' } as const;
      expect(shown(beyond, 'explore', {}, { engine, refutation, pointer: row })).toMatchObject({
        refutation: undefined,
        best: undefined,
      });
      expect(
        shown(beyond, 'explore', {}, { engine, refutation, lifted: 'f1' }).refutation,
      ).toBeUndefined();
    });

    it("leaves it to the guide's arrow for the same move, which matches its list row", () => {
      // After MAIN the guide gives White e5, exd5, Nc3 and Nd2.
      const engine = { best: 'e4e5', top: [], final: true };
      const marked = shown(MAIN, 'explore', {}, { engine, refutation: 'e4e5' });
      expect(marked).toMatchObject({ refutation: undefined, best: undefined });
      expect(marked.drawnCandidates.map(({ san }) => san)).toEqual(['e5', 'exd5', 'Nc3', 'Nd2']);
    });
  });

  it('badges the label of the move just played only in Explore with "Arrows" on', () => {
    const label = (mode: LessonMode, showMoves: boolean) =>
      shown(ADVANCE, mode, { showMoves }, { quality: 'best' }).quality;
    expect(label('explore', true)).toBe('best');
    expect(label('explore', false)).toBeUndefined();
    expect(label('practice', true)).toBeUndefined();
    expect(label('practice', false)).toBeUndefined();
  });

  describe('Practice', () => {
    it("hides every hint on the learner's turn, keeping only the move just played", () => {
      const learner = shown(
        ADVANCE,
        'practice',
        {},
        { pointer: { at: 'row', uci: 'c8f5' }, quiet: true },
      );
      expect(summary(learner)).toEqual({
        candidates: [],
        preview: undefined,
        notes: ['move'],
        ideas: ['purpose', 'imbalance'],
        best: undefined,
        top: [],
      });
      expect(summary(shown([...ADVANCE, 'a6', 'Nf3'], 'practice'))).toMatchObject({
        best: undefined,
        top: [],
      });
    });

    it("shows the opponent's candidates and previews with auto play off, but not Stockfish's moves", () => {
      const choosing = shown(
        MAIN,
        'practice',
        { auto: false },
        { pointer: { at: 'row', uci: 'b1c3' } },
      );
      expect(summary(choosing)).toMatchObject({
        candidates: ['e5', 'exd5', 'Nc3', 'Nd2'],
        preview: 'Nc3',
      });
      expect(summary(shown([...ADVANCE, 'a6'], 'practice', { auto: false }))).toMatchObject({
        best: undefined,
        top: [],
      });
    });

    it("hides the opponent's candidates with auto play on, but not the notes", () => {
      const auto = shown(
        [...ADVANCE, 'Bf5'],
        'practice',
        { auto: true },
        { pointer: { at: 'row', uci: 'g1f3' }, quiet: true },
      );
      expect(summary(auto)).toMatchObject({
        candidates: [],
        preview: undefined,
        notes: ['move', 'position'],
        best: undefined,
      });
    });

    it('shows the first moves at the start, where they pick the opening, with auto play on', () => {
      const start = shown([], 'practice', { auto: true }, { pointer: { at: 'row', uci: 'e2e4' } });
      expect(summary(start)).toMatchObject({ candidates: ['e4'], preview: 'e4', best: undefined });
    });

    it('shows the moves at a later turn where they still pick the opening, a quiz once picked', () => {
      const picking = shown(['e4'], 'practice', { auto: true }, { picking: true });
      expect(summary(picking).candidates).toEqual(['c6']);
      expect(summary(shown(['e4'], 'practice', { auto: true })).candidates).toEqual([]);
    });

    it("shows, right after the learner's move, its notes and then those of the position it was played in", () => {
      const notes = shown([...ADVANCE, 'Bf5'], 'practice', {}, { quiet: true }).notes;
      expect(notes.map(({ note, after }) => [note.ideas?.map(({ type }) => type), after])).toEqual([
        [['plan'], keyAfter(...ADVANCE, 'Bf5')],
        [['structure', 'structure'], keyAfter(...ADVANCE)],
      ]);
    });

    it("keeps a hidden trap's note off the card after its tempting move, and once it lands", () => {
      // The trap's note as a note about the position the tempting move was played in.
      const [trap] = sampleView(TRAP).notes;
      const view = {
        ...sampleView([...TRAP, 'Nxe5']),
        card: [quietNote({ note: trap.note, after: trap.after })],
      };
      const practice = (showTraps: boolean) =>
        guidance({ picking: false, view, mode: 'practice', switches: { ...ALL_ON, showTraps } })
          .notes;
      expect(practice(true).map(({ note }) => note)).toContain(trap.note);
      expect(practice(false).map(({ note }) => note)).not.toContain(trap.note);
    });

    it("leaves the note on the move into the position the learner's move was played in off the card", () => {
      // The trap's note is on 6.c3, the move into the position of 6...Nxe5?.
      const [trap] = sampleView(TRAP).notes;
      expect(sampleView([...TRAP, 'Nxe5']).playedFrom.map(({ note }) => note)).toContain(trap.note);
      const card = shown([...TRAP, 'Nxe5'], 'practice').notes;
      expect(card.map(({ note }) => note)).not.toContain(trap.note);
    });

    it("keeps a hidden trap's note off the card after the learner's move, on the position or the move", () => {
      const [trap] = sampleView(TRAP).notes;
      const after = sampleView([...TRAP, 'Nxe5']);
      for (const notes of [[quietNote({ note: trap.note, after: after.key })], [trap]]) {
        const practice = (showTraps: boolean) =>
          guidance({
            picking: false,
            view: { ...after, card: notes },
            mode: 'practice',
            switches: { ...ALL_ON, showTraps },
          }).notes;
        expect(practice(true).map(({ note }) => note)).toContain(trap.note);
        expect(practice(false).map(({ note }) => note)).not.toContain(trap.note);
      }
    });

    it('lets only the notes about the position on the board be pointed at', () => {
      // The second note is about the position the move was played in.
      const practice = shown([...ADVANCE, 'Bf5'], 'practice', {}, { quiet: true });
      expect(practice.pointable).toEqual([practice.notes[0].note]);
      // Pointing at the other leaves the board as it is.
      const view = sampleView(ADVANCE);
      const [, position] = view.notes;
      const elsewhere = { ...view, notes: [{ ...position, after: keyAfter('e4') }] };
      const pointing = guidance({
        picking: false,
        view: elsewhere,
        mode: 'explore',
        switches: ALL_ON,
        engine: ENGINE,
        pointed: position.note,
      });
      expect(pointing.drawnCandidates).toEqual(pointing.candidates);
      expect(pointing.best).toBe('g8f6');
    });

    it("hides the position's own notes on the learner's turn, but not a trap's warning with traps shown", () => {
      // The trap's note as a note about the position, where the importer now puts such notes.
      const view = sampleView(TRAP);
      const own = {
        ...view,
        notes: view.notes.map(({ note, after }) => quietNote({ note, after })),
      };
      const practice = (showTraps: boolean) =>
        guidance({
          picking: false,
          view: own,
          mode: 'practice',
          switches: { ...ALL_ON, showTraps },
        }).notes;
      expect(practice(true)).toHaveLength(1);
      expect(practice(false)).toEqual([]);
      expect(summary(shown(ADVANCE, 'practice', {}, { quiet: true })).notes).toEqual(['move']);
    });

    it("keeps a previewed reply's next position notes off the card with auto play off, as on the learner's turn", () => {
      const previewed = (mode: LessonMode, uci: string) =>
        summary(shown(MAIN, mode, { auto: false }, { pointer: { at: 'row', uci } })).notes;
      const replies = ['e4e5', 'e4d5', 'b1c3', 'b1d2'];
      expect(replies.flatMap((uci) => previewed('explore', uci))).toContain('position');
      expect(replies.flatMap((uci) => previewed('practice', uci))).not.toContain('position');
    });

    it("keeps a hidden trap's warning off a previewed reply with auto play off", () => {
      const pointer: Pointer = { at: 'row', uci: 'c2c3' };
      const traps = (showTraps: boolean) =>
        shown(TRAP.slice(0, -1), 'practice', { auto: false, showTraps }, { pointer }).notes.filter(
          ({ note }) => note.ideas?.some(({ type }) => type === 'trap'),
        );
      expect(traps(true)).toHaveLength(1);
      expect(traps(false)).toEqual([]);
    });

    it("keeps a hidden trap's warning off the card on the learner's turn when it is on the move into it", () => {
      const notes = (showTraps: boolean) =>
        shown(TRAP, 'practice', { showTraps }).notes.filter(({ note }) =>
          note.ideas?.some(({ type }) => type === 'trap'),
        );
      expect(notes(true)).toHaveLength(1);
      expect(notes(false)).toEqual([]);
    });
  });

  describe('what the board draws', () => {
    const explore = (sans: string[], input: Partial<GuidanceInput> = {}) =>
      guidance({
        picking: false,
        view: sampleView(sans),
        mode: 'explore',
        switches: ALL_ON,
        engine: ENGINE,
        ...input,
      });
    const types = (ideas: readonly ShownIdea[]) => ideas.map(({ idea }) => idea.type);

    it('draws the candidates without the ideas, until a note is pointed at', () => {
      const plain = explore(ADVANCE);
      expect(plain.drawnCandidates).toEqual(plain.candidates);
      expect(plain.drawn).toEqual([]);
      const [, position] = plain.notes;
      const pointing = explore(ADVANCE, { pointed: position.note });
      expect(pointing.drawnCandidates).toEqual([]);
      expect(types(pointing.drawn)).toEqual(['structure', 'structure']);
    });

    it('keeps the arrows off the resting board with "Arrows" off, until pointed at', () => {
      const off = { ...ALL_ON, showMoves: false };
      const resting = explore(ADVANCE, { switches: off });
      expect(resting.candidates).toEqual(explore(ADVANCE).candidates);
      expect(resting.drawnCandidates).toEqual([]);
      // In the arrows' place, the idea of the move just played (3.e5).
      const [move] = resting.notes;
      expect(resting.drawn.map(({ idea }) => idea)).toEqual(move.note.ideas);
      const previewing = preview(sampleView(ADVANCE), { at: 'row', uci: 'c8f5' });
      expect(types(explore(ADVANCE, { switches: off, preview: previewing }).drawn)).toEqual([
        'plan',
      ]);
      const dragging = explore(ADVANCE, { switches: off, lifted: 'c8' });
      expect(dragging.drawnCandidates.map(({ move }) => move.uci)).toEqual(['c8f5']);
      const [, position] = resting.notes;
      const pointing = explore(ADVANCE, { switches: off, pointed: position.note });
      expect(pointing.pointed).toBe(position.note);
      expect(types(pointing.drawn)).toEqual(['structure', 'structure']);
    });

    it("draws the learner's move's ideas on the opponent's turn with 'Arrows' off", () => {
      const played = shown([...ADVANCE, 'Bf5'], 'explore', { auto: false, showMoves: false });
      const move = played.notes.find(({ before }) => before !== undefined);
      expect(played.drawnCandidates).toEqual([]);
      expect(played.drawn.map(({ idea }) => idea)).toEqual(move?.note.ideas);
    });

    it("draws Practice's choices whatever 'Arrows' says", () => {
      const line = [...ADVANCE, 'Bf5'];
      const off = shown(line, 'practice', { auto: false, showMoves: false });
      expect(off.drawnCandidates.length).toBeGreaterThan(0);
      expect(off).toEqual(shown(line, 'practice', { auto: false, showMoves: true }));
    });

    it("keeps Stockfish's best off the resting board with 'Arrows' off", () => {
      expect(explore(ADVANCE).best).toBe('g8f6');
      expect(explore(ADVANCE, { switches: { ...ALL_ON, showMoves: false } }).best).toBeUndefined();
    });

    it('lets only notes whose ideas draw be pointed at', () => {
      const [move, position] = explore(ADVANCE).notes;
      expect(explore(ADVANCE).pointable).toEqual([move.note, position.note]);
    });

    it('names the pointed note only while its ideas draw, and not during a playback', () => {
      const [, position] = explore(ADVANCE).notes;
      expect(explore(ADVANCE, { pointed: position.note }).pointed).toBe(position.note);
      const [trap] = explore(TRAP).notes;
      expect(explore(TRAP, { pointed: trap.note }).pointed).toBe(trap.note);
      expect(explore(TRAP, { pointed: trap.note, playing: trap.note }).pointed).toBeUndefined();
    });

    it("hides Stockfish's best move while a note is pointed at", () => {
      const [, position] = explore(ADVANCE).notes;
      expect(explore(ADVANCE, { pointed: position.note }).best).toBeUndefined();
    });

    it("hides Stockfish's best move while a move is previewed", () => {
      expect(explore(ADVANCE).best).toBe('g8f6');
      const previewing = preview(sampleView(ADVANCE), { at: 'row', uci: 'c8f5' });
      expect(explore(ADVANCE, { preview: previewing }).best).toBeUndefined();
    });

    it.each([
      ['a text note', { text: 'Just words.' }],
      [
        'a material imbalance',
        {
          text: 'A piece for a pawn.',
          ideas: [{ type: 'imbalance', side: 'white', kind: 'material' }],
        },
      ],
    ] as const)('leaves the board as it is for %s, which draws nothing', (_, note) => {
      const view = sampleView(ADVANCE);
      const withNote = { ...view, notes: [...view.notes, quietNote({ note, after: view.key })] };
      const pointing = guidance({
        picking: false,
        view: withNote,
        mode: 'explore',
        switches: ALL_ON,
        pointed: note,
      });
      expect(pointing.pointable).not.toContain(note);
      expect(pointing.drawnCandidates).toHaveLength(2);
    });

    it("draws a sliding preview's ideas in place of the candidates", () => {
      const view = sampleView(ADVANCE);
      const previewing = preview(view, { at: 'row', uci: 'c8f5' });
      const shownPreview = explore(ADVANCE, { preview: previewing });
      expect(shownPreview.drawnCandidates).toEqual([]);
      expect(types(shownPreview.drawn)).toEqual(['plan']);
    });

    it('leaves rare moves off the list and the board until one is previewed or dragged', () => {
      const view = sampleView(MAIN, { lesson: WITH_RARE });
      const sans = (candidates: readonly Candidate[]) => candidates.map(({ san }) => san);
      const resting = guidance({ picking: false, view, mode: 'explore', switches: ALL_ON });
      expect(sans(resting.candidates)).toEqual(['e5', 'exd5', 'Nc3', 'Nd2', 'f3']);
      expect(sans(resting.drawnCandidates)).toEqual(['e5', 'exd5', 'Nc3', 'Nd2', 'f3']);
      expect(sans(resting.rare)).toEqual(['h3', 'a3', 'g3', 'b3']);
      // Picked up, the pawn draws its rare move at once, and the same over
      // its landing square, so nothing on the board moves as it is dragged.
      const pickedUp = guidance({
        picking: false,
        view,
        mode: 'explore',
        switches: ALL_ON,
        lifted: 'h2',
      });
      expect(sans(pickedUp.drawnCandidates)).toEqual(['h3']);
      const onH3 = preview(view, { at: 'drag', from: 'h2', to: 'h3' });
      const over = guidance({
        picking: false,
        view,
        mode: 'explore',
        switches: ALL_ON,
        preview: onH3,
        lifted: 'h2',
      });
      expect(over.drawnCandidates).toEqual(pickedUp.drawnCandidates);
      expect(over.drawn).toEqual(pickedUp.drawn);
    });

    it("hides a dragged piece's candidates in Practice on the learner's turn", () => {
      const view = sampleView(ADVANCE);
      const shown = guidance({
        picking: false,
        view,
        mode: 'practice',
        switches: ALL_ON,
        lifted: 'c8',
      });
      expect(shown.drawnCandidates).toEqual([]);
    });

    it("doesn't tag a rare move as Stockfish's best", () => {
      const view = sampleView(MAIN, { lesson: WITH_RARE });
      const shown = guidance({
        picking: false,
        view,
        mode: 'explore',
        switches: ALL_ON,
        engine: { best: 'h2h3' },
      });
      expect(shown.best).toBeUndefined();
    });

    it('draws every idea where no candidates are drawn', () => {
      const end = [...ADVANCE, 'Bf5', 'Nf3', 'e6', 'Be2', 'c5', 'O-O', 'Nc6'];
      expect(types(explore(end).drawn).length).toBeGreaterThan(0);
    });

    it('draws only the first of several plans, whose numbers would run together', () => {
      const plan = (from: string): BoardIdea => ({
        type: 'plan',
        side: 'black',
        routes: [{ from: from as never, to: 'a6' }],
      });
      const view = sampleView([...ADVANCE, 'a6']);
      const note = { text: 'Two plans.', ideas: [plan('a7'), plan('b7')] };
      const two = { ...view, notes: [quietNote({ note, after: view.key })] };
      const drawn = guidance({
        picking: false,
        view: two,
        mode: 'explore',
        switches: ALL_ON,
      }).drawn;
      expect(drawn.map(({ idea }) => idea)).toEqual([plan('a7')]);
    });

    it("keeps each position's first plan: one on another position doesn't hide it", () => {
      const plan = (from: string): BoardIdea => ({
        type: 'plan',
        side: 'black',
        routes: [{ from: from as never, to: 'a6' }],
      });
      const view = sampleView([...ADVANCE, 'a6']);
      const before = keyAfter(...ADVANCE);
      const notes = [
        quietNote({ note: { text: 'Earlier.', ideas: [plan('b7')] }, after: before }),
        quietNote({ note: { text: 'Here.', ideas: [plan('a7')] }, after: view.key }),
      ];
      const drawn = guidance({
        picking: false,
        view: { ...view, notes },
        mode: 'explore',
        switches: ALL_ON,
      }).drawn;
      expect(drawn.map(({ at }) => at)).toEqual([before, view.key]);
    });

    it('draws nothing while a note plays back, and names the idea playing', () => {
      const view = sampleView(TRAP);
      const [trap] = view.notes;
      const playing = guidance({
        picking: false,
        view,
        mode: 'explore',
        switches: ALL_ON,
        engine: { best: 'a2a3' },
        playing: trap.note,
      });
      expect(playing.playing?.idea.type).toBe('trap');
      expect(playing.drawn).toEqual([]);
      expect(playing.drawnCandidates).toEqual([]);
      expect(playing.best).toBeUndefined();
    });
  });

  describe('lineEnded', () => {
    it("tells of a guide line's end there, and at the learner's turn right after it", () => {
      const end = [...ADVANCE, 'Bf5', 'Nf3', 'e6', 'Be2', 'c5', 'O-O', 'Nc6'];
      expect(shown(end.slice(0, -1), 'practice').lineEnded).toBe(false);
      expect(shown(end, 'practice').lineEnded).toBe(true);
      expect(shown([...end, 'h3'], 'practice').lineEnded).toBe(true);
      expect(shown([...end, 'h3', 'a6'], 'practice').lineEnded).toBe(false);
    });
  });

  describe('notePlayback', () => {
    it("plays a note's trap back while traps are shown, and not otherwise", () => {
      const view = sampleView(TRAP);
      const [trap] = view.notes;
      const playable = (showTraps: boolean) =>
        guidance({ picking: false, view, mode: 'explore', switches: { ...ALL_ON, showTraps } })
          .playable;
      expect(notePlayback(playable(true), trap.note)?.idea.type).toBe('trap');
      expect(notePlayback(playable(false), trap.note)).toBeUndefined();
    });

    it('plays a trap fallen into back with traps hidden, from before its tempting move', () => {
      const { playable, trap } = shown(LANDED, 'practice', { showTraps: false });
      expect(notePlayback(playable, trap!.note.note)).toEqual({
        idea: trap!.trap,
        at: keyAfter(...TRAP),
      });
    });
  });

  describe('traps', () => {
    it('draws a trap before the learner commits only with "show traps" on', () => {
      for (const mode of ['explore', 'practice'] as const) {
        expect(shown(TRAP, mode, { showTraps: true }).ideas.map(({ idea }) => idea.type)).toContain(
          'trap',
        );
        expect(
          shown(TRAP, mode, { showTraps: false }).ideas.map(({ idea }) => idea.type),
        ).not.toContain('trap');
      }
    });

    it('shows a trap fallen into, with "show traps" on or off', () => {
      for (const showTraps of [true, false]) {
        expect(shown(LANDED, 'practice', { showTraps }).trap).toMatchObject({ ply: TRAP.length });
      }
    });

    it('shows a trap the learner fell into on its own card', () => {
      expect(shown(LANDED, 'explore').trapIn).toBe('card');
      expect(shown(LANDED, 'practice').trapIn).toBe('card');
      expect(shown(TRAP, 'explore').trapIn).toBeUndefined();
    });

    it("shows a trap fallen into through its moves and the learner's turn after them, until the line leaves it", () => {
      expect(shown(TRAP_PUNISHED, 'explore').trap).toMatchObject({ ply: TRAP.length });
      expect(shown([...TRAP_PUNISHED, 'a6'], 'explore').trap).toBeUndefined();
      // A move off the trap's sequence takes the card away before its last move.
      expect(shown([...LANDED, 'Bxd1'], 'explore').trap).toBeDefined();
      expect(shown([...LANDED, 'Qc7'], 'explore').trap).toBeUndefined();
      // So does the opponent's, even with the learner to move.
      expect(shown([...LANDED, 'Bxd1', 'Kxd1'], 'explore').trap).toBeUndefined();
      // Cut to end on the learner's move, the trap stays through the opponent's reply.
      const { moves } = sampleView(LANDED).trap!.trap;
      const lesson = withMistakeLine(SAMPLE, keyAfter(...TRAP), moves[0], moves.slice(1, -1));
      const trapAt = (sans: string[]) => {
        const line = uciLine(...sans);
        const view = lessonView({ lesson, line, ply: line.length, opponent: 1500 });
        return guidance({ picking: false, view, mode: 'explore', switches: ALL_ON }).trap;
      };
      expect(trapAt(TRAP_PUNISHED.slice(0, -1))).toBeDefined();
      expect(trapAt(TRAP_PUNISHED)).toBeDefined();
      expect(trapAt([...TRAP_PUNISHED, 'a6'])).toBeUndefined();
    });
  });
});

describe("in Practice, a note naming the learner's next move", () => {
  const BERLIN = readShippedLesson('berlin');
  const BB5 = ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'Nf6'];
  const RETAKE = /retake with dxc6/;
  const texts = (shown: Guidance) => shown.notes.map(({ note }) => note.text);
  const at = (lesson: Lesson, sans: readonly string[], mode: LessonMode, switches = ALL_ON) =>
    guidance({ view: viewAfter(lesson, [...sans]), mode, switches, picking: false });

  it("waits until the learner has played it, then shows as that move's news", () => {
    // White's 4.Bxc6 is no marked mistake, but its note names Black's reply.
    expect(texts(at(BERLIN, [...BB5, 'Bxc6'], 'explore'))).toContainEqual(
      expect.stringMatching(RETAKE),
    );
    expect(texts(at(BERLIN, [...BB5, 'Bxc6'], 'practice'))).not.toContainEqual(
      expect.stringMatching(RETAKE),
    );
    expect(texts(at(BERLIN, [...BB5, 'Bxc6', 'dxc6'], 'practice'))).toContainEqual(
      expect.stringMatching(RETAKE),
    );
  });

  it("stays through the learner's next turn, as the move it was on, then goes", () => {
    // With auto play on, White's 5.d3 comes at once: the note stays.
    const next = at(BERLIN, [...BB5, 'Bxc6', 'dxc6', 'd3'], 'practice');
    expect(next.notes).toContainEqual(
      expect.objectContaining({
        ply: 7,
        holds: [true, false, false],
        lead: 'On 4.Bxc6',
        note: expect.objectContaining({ text: expect.stringMatching(RETAKE) }),
      }),
    );
    expect(texts(at(BERLIN, [...BB5, 'Bxc6', 'dxc6', 'd3', 'Bd6'], 'practice'))).not.toContainEqual(
      expect.stringMatching(RETAKE),
    );
  });

  it('comes back once, within three plies of its card, or two more if it went unread', () => {
    // On the Advance after 3.e5, Black to move: a note of an earlier card, by the plies it named
    // the learner's next moves.
    const view = sampleView(ADVANCE);
    const back = (ply: number, holds: boolean[], switches = ALL_ON) => {
      const note = { text: `Card ${ply}.` };
      const waited = { ...quietNote({ note, after: view.keys[ply] }), givesAway: true, ply, holds };
      const shown = guidance({
        view: { ...view, notes: [], gaveAway: [waited] },
        mode: 'practice',
        switches,
        picking: false,
      });
      return shown.notes.some((one) => one.note === note);
    };
    // Freed after 2...d5: news through Black's turn after 3.e5.
    expect(back(2, [true, true, false, false])).toBe(true);
    // Freed after 1...c6 and still free at 2.d4: news through Black's turn then, not now.
    expect(back(0, [true, true, false, false, true, false])).toBe(false);
    // Freed after 2.d4, Black's turn, then named again: read then, so not back now.
    expect(back(1, [true, true, false, true, false])).toBe(false);
    // Freed after 1...c6, White's turn, and named again at 2.d4: unread, so back now.
    expect(back(0, [true, true, false, true, true, false])).toBe(true);
    // With auto play off, that White's turn waited for the learner: read then.
    expect(back(0, [true, true, false, true, true, false], { ...ALL_ON, auto: false })).toBe(false);
    // First freed five plies after its card: too late to read as news.
    expect(back(0, [true, true, true, true, true, false])).toBe(false);
  });

  it("holds a note of the learner's position that names the learner's move after this one", () => {
    // After 3.e5: develop the bishop with ...Bf5 first, and play ...e6 after White's reply.
    const note = { text: 'Bishop out first, then play e6.' };
    const key = keyAfter(...ADVANCE);
    const position = SAMPLE.positions[key];
    const lesson = {
      ...SAMPLE,
      positions: {
        ...SAMPLE.positions,
        [key]: { ...position, notes: [...(position.notes ?? []), note] },
      },
    };
    const shown = (sans: string[]) => at(lesson, [...ADVANCE, ...sans], 'practice').notes;
    expect(shown(['Bf5']).map((one) => one.note)).not.toContain(note);
    expect(shown(['Bf5', 'Nf3']).map((one) => one.note)).not.toContain(note);
    expect(shown(['Bf5', 'Nf3', 'e6'])).toContainEqual(
      expect.objectContaining({ note, lead: 'On 3…Bf5' }),
    );
  });

  it("keeps a trap's warning with traps shown, even one naming the learner's next move", () => {
    const view = sampleView(ADVANCE);
    const warning = quietNote({
      note: {
        text: 'Not ...Bg4: White wins with Qb3. Play ...c5 instead.',
        ideas: [{ type: 'trap', moves: ['c8g4', 'd1b3'], learnerFalls: true }],
      },
      after: view.key,
      before: keyAfter(...MAIN),
    });
    const notes = guidance({
      view: { ...view, notes: [{ ...warning, givesAway: true }] },
      mode: 'practice',
      switches: ALL_ON,
      picking: false,
    }).notes;
    expect(notes.map(({ note }) => note)).toContain(warning.note);
  });

  it("keeps a trap's warning that names no move of the learner's", () => {
    // White's Ruy Lopez: the warning on 3...Nb4 draws Nxe5 Qg5; its line plays back O-O later.
    const lesson = readShippedLesson('ruy-lopez');
    const warning = /Don't grab e5 yet/;
    expect(texts(at(lesson, ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'Nb4'], 'practice'))).toContainEqual(
      expect.stringMatching(warning),
    );
  });

  it('waits on a reply previewed with auto play off too', () => {
    const view = viewAfter(BERLIN, BB5);
    const previewed = preview(view, { at: 'row', uci: uci(...BB5, 'Bxc6') }, []);
    const shown = (mode: LessonMode) =>
      texts(
        guidance({
          view,
          mode,
          switches: { ...ALL_ON, auto: false },
          picking: false,
          preview: previewed,
        }),
      );
    expect(shown('explore')).toContainEqual(expect.stringMatching(RETAKE));
    expect(shown('practice')).not.toContainEqual(expect.stringMatching(RETAKE));
  });

  it("waits on the other side's turn for the learner's answer to its reply", () => {
    // White's Anti-Sicilian: after 3.Bc4 the guide warns that 3...Bg4 loses to Bxf7+.
    const lesson = readShippedLesson('anti-sicilian');
    const bc4 = ['e4', 'c5', 'Nf3', 'd6', 'Bc4'];
    const warning = /Bg4 is a common beginner blunder/;
    const off = { ...ALL_ON, auto: false };
    expect(texts(at(lesson, bc4, 'explore', off))).toContainEqual(expect.stringMatching(warning));
    expect(texts(at(lesson, bc4, 'practice', off))).not.toContainEqual(
      expect.stringMatching(warning),
    );
  });

  it("shows on the learner's move after the other side's, unless it names the next one too", () => {
    // 3...c5's note names 4...Nc6: shown once Black has played it.
    const strike = /You strike the base/;
    expect(texts(shown([...ADVANCE, 'c5'], 'practice'))).not.toContainEqual(
      expect.stringMatching(strike),
    );
    expect(texts(shown([...ADVANCE, 'c5', 'dxc5', 'Nc6'], 'practice'))).toContainEqual(
      expect.stringMatching(strike),
    );
    // 3...Bf5's names 4...e6 and 5...c5: after 4...e6, c5 is still to play.
    const bishop = /Your light bishop gets out/;
    expect(texts(shown([...ADVANCE, 'Bf5', 'Nf3', 'e6'], 'practice'))).not.toContainEqual(
      expect.stringMatching(bishop),
    );
    // Four plies after its card, once both are played, it would no longer read as news.
    expect(
      texts(shown([...ADVANCE, 'Bf5', 'Nf3', 'e6', 'Be2', 'c5'], 'practice')),
    ).not.toContainEqual(expect.stringMatching(bishop));
  });
});

// Black's Berlin: White's 5.Nxe5? is marked, punished by 5...c6 6.Bc4 Qa5+,
// and the guide's note on it names the trap. 6.Bc4? is marked too, punished by
// 6...Qa5+ 7.Nc3 Qxe5.
describe('a cue', () => {
  const BERLIN = readShippedLesson('berlin');
  const LINE = ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'Nf6', 'd3', 'Ne7', 'Nxe5', 'c6', 'Bc4', 'Qa5+'];
  /** On through 6.Bc4's payoff. */
  const PAST_BC4 = [...LINE, 'Nc3', 'Qxe5'];
  const at = (sans: readonly string[], mode: LessonMode, ply = sans.length) => {
    const view = lessonView({ lesson: BERLIN, line: uciLine(...sans), ply, opponent: 1500 });
    return guidance({ view, mode, switches: ALL_ON, picking: false });
  };
  const upTo = (count: number) => LINE.slice(0, count);

  describe('in Explore', () => {
    it('shows its acts beside every hint', () => {
      const cue = at(upTo(9), 'explore');
      expect(cue.acts).toMatchObject({ replied: false, payoff: 'ahead' });
      expect(cue.candidates.length).toBeGreaterThan(0);
      expect(cue.notes.length).toBeGreaterThan(0);
      expect(cue.opportunity).toBeUndefined();
    });

    it('follows the line through the payoff, and keeps its end as news', () => {
      expect(at(upTo(10), 'explore').acts).toMatchObject({ replied: true, payoff: 'playing' });
      // 6.Bc4 is a cue of its own, whose payoff runs to 7...Qxe5.
      expect(at(upTo(11), 'explore').acts).toMatchObject({ replied: false, payoff: 'ahead' });
      expect(at(upTo(12), 'explore').acts).toMatchObject({ replied: true, payoff: 'playing' });
      expect(at(PAST_BC4, 'explore').acts).toMatchObject({ replied: true, payoff: 'done' });
      // The mistake's trap shows its note in the acts, not on its own card.
      expect(at(upTo(10), 'explore').trapIn).toBe('cue');
    });

    it('ends at a move off the line, which keeps only its move label', () => {
      const offLine = [...upTo(9), 'a6'];
      expect(at(offLine, 'explore').acts).toBeUndefined();
      // Stepped back onto the cue, it is the cue again.
      expect(at(offLine, 'explore', 9).acts).toMatchObject({ replied: false });
    });

    it('has no acts before the mistake, nor where the moves pick the opening', () => {
      expect(at(upTo(8), 'explore').acts).toBeUndefined();
      const view = lessonView({
        lesson: BERLIN,
        line: uciLine(...upTo(9)),
        ply: 9,
        opponent: 1500,
      });
      expect(cueActs(view, 'explore', true)).toBeUndefined();
    });
  });

  describe('in Practice', () => {
    it("is an ordinary learner turn: nothing names it, and Practice's hiding applies", () => {
      const cue = at(upTo(9), 'practice');
      expect(cue.acts).toBeUndefined();
      expect(cue.opportunity).toBeUndefined();
      expect(cue.candidates).toEqual([]);
    });

    it('holds the note on the mistake while the learner has a move of its line to play', () => {
      const onMistake = (shown: ReturnType<typeof at>) =>
        shown.notes.filter(({ before }) => before === keyAfter(...upTo(8)));
      // "White has fallen into the Mortimer trap; kick the bishop with c6".
      expect(onMistake(at(upTo(9), 'explore'))).toHaveLength(1);
      const cue = at(upTo(9), 'practice');
      expect(onMistake(cue)).toEqual([]);
      expect(cue.drawn).toEqual([]);
      // Found, 6...Qa5+ is still to play: nothing names it, on either turn.
      expect(onMistake(at(upTo(10), 'practice'))).toEqual([]);
      expect(at(upTo(10), 'practice').mistakeNotes).toEqual([]);
      // Missed, or the opponent off the line, it shows with the answer, through the learner's next turn.
      const missed = [...upTo(9), 'a6'];
      expect(at(missed, 'practice').mistakeNotes).toHaveLength(1);
      expect(at([...missed, 'Nf3'], 'practice').mistakeNotes).toHaveLength(1);
      expect(at([...upTo(10), 'Ba4'], 'practice').mistakeNotes).toHaveLength(1);
      // Explore shows it on the idea card instead.
      expect(at(missed, 'explore').mistakeNotes).toEqual([]);
    });

    it("shows a trap's warning on the mistake as traps are shown, before the learner moves and after", () => {
      // The Italian's 4...Nxe4? is marked; its note warns that 5.Nxf7 falls into a trap.
      const italian = readShippedLesson('italian');
      const nxe4 = ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Nf6', 'Ng5', 'Nxe4'];
      const warnings = (sans: string[], showTraps: boolean, on: 'notes' | 'mistakeNotes') => {
        const line = uciLine(...sans);
        const view = lessonView({ lesson: italian, line, ply: line.length, opponent: 1500 });
        const shown = guidance({
          view,
          mode: 'practice',
          switches: { ...ALL_ON, showTraps },
          picking: false,
        });
        return shown[on].filter(({ note }) =>
          note.ideas?.some((idea) => idea.type === 'trap' && idea.learnerFalls),
        );
      };
      expect(warnings(nxe4, true, 'notes')).not.toEqual([]);
      expect(warnings(nxe4, false, 'notes')).toEqual([]);
      // Missed, the result card shows it the same way.
      expect(warnings([...nxe4, 'd3'], true, 'mistakeNotes')).not.toEqual([]);
      expect(warnings([...nxe4, 'd3'], false, 'mistakeNotes')).toEqual([]);
    });

    it("holds it too on the mistake previewed as the opponent's reply, with auto play off", () => {
      const line = uciLine(...upTo(8));
      const view = lessonView({ lesson: BERLIN, line, ply: line.length, opponent: 1500 });
      const pointer = { at: 'row', uci: uci(...upTo(9)) } as const;
      const previewed = preview(view, pointer, []);
      const shown = (mode: LessonMode) =>
        guidance({
          view,
          mode,
          switches: { ...ALL_ON, auto: false },
          picking: false,
          preview: previewed,
        }).notes.filter(({ before }) => before === view.key);
      expect(shown('explore')).toHaveLength(1);
      expect(shown('practice')).toEqual([]);
    });

    it("holds the other side's trap while the learner has one of its moves to play", () => {
      // After 5...c6, and after 6.Bc4, the Mortimer trap's card would say "...Qa5+ comes next".
      expect(at(upTo(11), 'explore').trap).toBeDefined();
      expect(at(upTo(10), 'practice').trap).toBeUndefined();
      expect(at(upTo(11), 'practice').trap).toBeUndefined();
      // 6.Bc4's own trap waits for 7...Qxe5, then shows with the cue that 6...Qa5+ answers.
      expect(at(upTo(12), 'practice').trap).toBeUndefined();
      expect(at(PAST_BC4, 'practice').trapIn).toBe('cue');
    });

    it("shows the answer found after the learner's move, through the payoff", () => {
      expect(at(upTo(10), 'practice').opportunity).toMatchObject({ ply: 9, found: true });
      expect(at(upTo(12), 'practice').opportunity).toMatchObject({ found: true });
    });

    it("keeps a find as news, its trap marked, past the opponent's move off the line, until the learner's next", () => {
      const offLine = [...upTo(10), 'Ba4'];
      expect(at(offLine, 'practice').opportunity).toMatchObject({ found: true });
      // Off the line, the payoff is no longer the learner's to find: the trap stays marked.
      expect(at(offLine, 'practice').markedTrap).toBeDefined();
      const next = at([...offLine, 'Qa5'], 'practice');
      expect(next.opportunity).toBeUndefined();
      expect(next.markedTrap).toBeUndefined();
    });

    it("shows a miss as news of the learner's move, until their next", () => {
      const missed = [...upTo(9), 'a6'];
      expect(at(missed, 'practice').opportunity).toMatchObject({ found: false });
      const answered = [...missed, 'Nf3'];
      expect(at(answered, 'practice').opportunity).toMatchObject({ found: false });
      expect(at([...answered, 'h6'], 'practice').opportunity).toBeUndefined();
      // Stepped back onto the cue, nothing names it again.
      expect(at(missed, 'practice', 9).opportunity).toBeUndefined();
    });

    it("marks 5.Nxe5?'s trap once answered: 5...c6 found, another booked answer, or a miss", () => {
      const trap = { board: keyAfter(...upTo(9)), answer: uci(...upTo(10)) };
      expect(at(upTo(9), 'practice').markedTrap).toBeUndefined();
      expect(at(upTo(10), 'practice').markedTrap).toEqual(trap);
      expect(at([...upTo(9), 'a6'], 'practice').markedTrap).toEqual(trap);
      // Another answer the guide books marks its own trap.
      const ng6 = uci(...upTo(9), 'Ng6');
      const booked = withMoves(BERLIN, keyAfter(...upTo(9)), (moves) => [
        ...moves,
        { uci: ng6, book: true },
      ]);
      const foundNg6 = viewAfter(booked, [...upTo(9), 'Ng6']);
      expect(
        guidance({ view: foundNg6, mode: 'practice', switches: ALL_ON, picking: false }).markedTrap,
      ).toEqual({ ...trap, answer: ng6 });
      // An opponent's reply previewed (auto play off) shows its own board.
      const view = lessonView({
        lesson: BERLIN,
        line: uciLine(...upTo(10)),
        ply: 10,
        opponent: 1500,
      });
      const previewed = preview(view, { at: 'row', uci: uci(...upTo(11)) }, []);
      expect(previewed).toBeDefined();
      const switches = { ...ALL_ON, auto: false };
      expect(
        guidance({ view, mode: 'practice', switches, picking: false, preview: previewed })
          .markedTrap,
      ).toBeUndefined();
    });

    it('marks a trap note playing back, as in Explore', () => {
      const line = uciLine(...upTo(10));
      const view = lessonView({ lesson: BERLIN, line, ply: line.length, opponent: 1500 });
      const found = guidance({ view, mode: 'practice', switches: ALL_ON, picking: false });
      const trap = found.notes.find(({ note }) => note.ideas?.some(({ type }) => type === 'trap'));
      const playing = guidance({
        view,
        mode: 'practice',
        switches: ALL_ON,
        picking: false,
        playing: trap!.note,
      });
      expect(playing.playing).toBeDefined();
      // The note's own trap, 6.Bc4? Qa5+, not the one just answered.
      expect(playing.markedTrap).toEqual({
        board: keyAfter(...upTo(11)),
        answer: uci(...upTo(12)),
      });
    });

    it("tells a payoff move missed after the answer, as news of the miss until the learner's next turn", () => {
      const nc3 = PAST_BC4.slice(0, 13);
      const missed = [...nc3, 'Qd8'];
      expect(at(missed, 'practice')).toMatchObject({
        opportunity: { found: true },
        missedPayoff: { key: keyAfter(...nc3), uci: uci(...PAST_BC4) },
      });
      expect(at([...missed, 'Nf3'], 'practice').missedPayoff).toBeDefined();
      expect(at([...missed, 'Nf3', 'h6'], 'practice').opportunity).toBeUndefined();
      // Stepped back before the miss, or the payoff played, there is none.
      expect(at(missed, 'practice', 13).missedPayoff).toBeUndefined();
      expect(at(PAST_BC4, 'practice').missedPayoff).toBeUndefined();
      // Explore tells the line in its acts instead.
      expect(at(missed, 'explore').missedPayoff).toBeUndefined();
    });

    it('takes a move the guide books in place of the payoff as no miss', () => {
      const nc3 = PAST_BC4.slice(0, 13);
      const qd8 = uci(...nc3, 'Qd8');
      const booked = withMoves(BERLIN, keyAfter(...nc3), (moves) => [
        ...moves,
        { uci: qd8, book: true },
      ]);
      const view = viewAfter(booked, [...nc3, 'Qd8']);
      const shown = guidance({ view, mode: 'practice', switches: ALL_ON, picking: false });
      expect(shown.opportunity).toMatchObject({ found: true });
      expect(shown.missedPayoff).toBeUndefined();
    });

    it('keeps the marks off while the learner has a payoff move to find', () => {
      // 6.Bc4?'s trap, answered by 6...Qa5+: marked on White's turn.
      const trap = { board: keyAfter(...upTo(11)), answer: uci(...upTo(12)) };
      expect(at(upTo(12), 'practice').markedTrap).toEqual(trap);
      // After 7.Nc3 the learner has 7...Qxe5 to find: the marks would point at e5.
      expect(at(PAST_BC4.slice(0, 13), 'practice').markedTrap).toBeUndefined();
      // Played, the payoff is done: the marks are back as its news.
      expect(at(PAST_BC4, 'practice').markedTrap).toEqual(trap);
    });
  });
});

/** A move Stockfish judges a mistake, before it names the reply that punishes it. */
const MISTAKE: EngineVerdict = {
  quality: 'mistake',
  change: { label: '\u22122.0', description: 'two pawns worse' },
  loss: 0.2,
};

/**
 * The row `verdictSearch` searches where it leads, on the lesson's list, the
 * move pointed at its preview's (`judgedList`), with no search of the rows
 * together left to run.
 */
const searchLesson = (
  list: Guidance,
  rareShown: boolean,
  ready: boolean,
  searchOf: (uci: string) => SearchState,
) =>
  verdictSearch(judgedList(list), {
    line: [],
    searches: [],
    rareShown,
    ready,
    stateOf: (_search, [uci]) => searchOf(uci),
  })?.line[0];

describe('verdictSearch', () => {
  // Black's candidates after the Advance: Bf5 and c5, neither judged yet.
  const at = (pointer?: Pointer) => shown(ADVANCE, 'explore', {}, { pointer });
  const none = () => 'none' as const;

  it('waits until the board is ready, and searches the first candidate first', () => {
    expect(searchLesson(at(), false, false, none)).toBeUndefined();
    expect(searchLesson(at(), false, true, none)).toBe('c8f5');
  });

  it('first runs each search of the rows together that covers one listed, then where a row leads', () => {
    const view = sampleView(MAIN, { lesson: WITH_RARE });
    const list = judgedList(
      guidance({
        picking: false,
        view,
        mode: 'explore',
        switches: ALL_ON,
        engine: { verdicts: new Map() },
      }),
    );
    const [first] = list.candidates.map(({ move }) => move.uci);
    const searchOf = (rows: readonly Candidate[]): MovesSearch => ({
      engine: 'stockfish',
      only: rows.map(({ move }) => move.uci),
    });
    const common = searchOf(list.candidates);
    const rare = searchOf(list.rare);
    const line = ['e2e4'];
    const next = (
      rareShown: boolean,
      states: ReadonlyMap<AnalysisSearch, SearchState> = new Map(),
      ready = true,
    ) =>
      verdictSearch(list, {
        line,
        searches: [common, rare],
        rareShown,
        ready,
        stateOf: (search) => states.get(search) ?? 'none',
      });
    expect(next(true, new Map(), false)).toBeUndefined();
    expect(next(true)).toEqual({ search: common, line });
    // One that has started runs to its end, whatever else could be searched.
    expect(next(true, new Map([[common, 'started']]))).toEqual({ search: common, line });
    // The rare rows' waits until the list shows them.
    const where = { search: 'stockfish', line: [...line, first] };
    expect(next(true, new Map([[common, 'final']]))).toEqual({ search: rare, line });
    expect(next(false, new Map([[common, 'final']]))).toEqual(where);
    // One that gave up leaves its rows to be searched one by one.
    expect(next(false, new Map([[common, 'failed']]))).toEqual(where);
  });

  it("searches where a row of the other side's guides leads only once it is pointed at", () => {
    const list = judgedList(at());
    const [theirs, ...candidates] = list.candidates;
    const search = (states: Record<string, SearchState>, pointedMove?: string) =>
      verdictSearch(
        { ...list, candidates, facingRows: [theirs], pointedMove },
        {
          line: [],
          searches: [],
          rareShown: false,
          ready: true,
          stateOf: (_search, [uci]) => states[uci] ?? 'none',
        },
      )?.line[0];
    const done = Object.fromEntries(candidates.map(({ move }) => [move.uci, 'final' as const]));
    const { uci } = theirs.move;
    expect(search({})).toBe(candidates[0].move.uci);
    expect(search(done)).toBeUndefined();
    expect(search(done, uci)).toBe(uci);
    // Once started it runs on.
    expect(search({ ...done, [uci]: 'started' })).toBe(uci);
  });

  it('takes a search already started, then the row pointed at, even one that gave up', () => {
    const pointed = at({ at: 'row', uci: 'c6c5' });
    expect(searchLesson(pointed, false, true, none)).toBe('c6c5');
    expect(searchLesson(pointed, false, true, (uci) => (uci === 'c8f5' ? 'started' : 'none'))).toBe(
      'c8f5',
    );
    expect(searchLesson(pointed, false, true, (uci) => (uci === 'c6c5' ? 'failed' : 'none'))).toBe(
      'c6c5',
    );
    // Unpointed, one that gave up waits, and a finished one is done.
    expect(searchLesson(at(), false, true, (uci) => (uci === 'c8f5' ? 'failed' : 'none'))).toBe(
      'c6c5',
    );
    expect(searchLesson(at(), false, true, () => 'final')).toBeUndefined();
  });

  it('searches on where a mistake leads until it names the reply that punishes it', () => {
    const judged = (verdict: EngineVerdict, pointer?: Pointer) =>
      shown(
        ADVANCE,
        'explore',
        {},
        { pointer, engine: { verdicts: new Map([['c8f5', verdict]]) } },
      );
    expect(searchLesson(judged(MISTAKE), false, true, none)).toBe('c8f5');
    // Once it does, the next candidate's turn comes.
    expect(searchLesson(judged({ ...MISTAKE, refutation: 'b2b3' }), false, true, none)).toBe(
      'c6c5',
    );
    // A final search with no single punishing reply ends the wait too, even pointed at.
    const pointedFinal = judged(MISTAKE, { at: 'row', uci: 'c8f5' });
    expect(
      searchLesson(pointedFinal, false, true, (uci) => (uci === 'c8f5' ? 'final' : 'none')),
    ).toBe('c6c5');
  });

  it('searches where a move leads whose verdict is provisional', () => {
    const kept = { quality: 'good', change: { label: '0.0', description: 'x' }, loss: 0 } as const;
    const judged = (verdict: EngineVerdict) =>
      shown(ADVANCE, 'explore', {}, { engine: { verdicts: new Map([['c8f5', verdict]]) } });
    expect(searchLesson(judged(kept), false, true, none)).toBe('c6c5');
    expect(searchLesson(judged({ ...kept, provisional: true }), false, true, none)).toBe('c8f5');
  });

  it('searches a rare move dragged while the list hides the rare ones', () => {
    const view = sampleView(MAIN, { lesson: WITH_RARE });
    const dragged = guidance({
      picking: false,
      view,
      mode: 'explore',
      switches: ALL_ON,
      preview: preview(view, { at: 'drag', from: 'h2', to: 'h3' }),
      lifted: 'h2',
      engine: { verdicts: new Map() },
    });
    const searched = (uci: string) => (uci === 'h2h3' ? 'none' : 'final');
    expect(searchLesson(dragged, false, true, searched)).toBe('h2h3');
  });

  it("searches Stockfish's own row only where it is judged", () => {
    // White's turn after 3...c5, where the list adds Stockfish's best.
    const engine = { best: 'g1e2', top: ['g1e2'], final: true, verdicts: new Map() };
    const pointer = { at: 'row', uci: 'g1e2' } as const;
    const pointing = shown([...ADVANCE, 'c5'], 'explore', {}, { engine, pointer });
    expect(previewedCandidate(pointing.preview)?.move.uci).toBe('g1e2');
    const searched = (uci: string) => (uci === 'g1e2' ? 'none' : 'final');
    expect(searchLesson(pointing, false, true, searched)).toBeUndefined();
    // One that is a trap's mistake is judged, so it searches for the reply that punishes it.
    const judged = { ...engine, verdicts: new Map([['g1e2', MISTAKE]]) };
    const listing = shown([...ADVANCE, 'c5'], 'explore', {}, { engine: judged });
    expect(searchLesson(listing, false, true, searched)).toBe('g1e2');
  });

  it('searches nothing where the list shows no verdicts', () => {
    expect(searchLesson(shown(ADVANCE, 'practice'), false, true, none)).toBeUndefined();
  });
});

describe('shownRows', () => {
  it("lists the guide's rows, Stockfish's best, the opportunities' moves, then the rare ones only while shown", () => {
    const [bf5, c5] = shown(ADVANCE, 'explore').candidates;
    const rows = { candidates: [bf5], engineBest: c5, stepRows: [c5], rare: [bf5] };
    expect(shownRows({ ...rows, rareShown: false })).toEqual([bf5, c5, c5]);
    expect(shownRows({ ...rows, rareShown: true })).toEqual([bf5, c5, c5, bf5]);
  });
});

describe('listsOtherSteps', () => {
  it("shows the other opportunities' steps in Explore, past the moves that pick the opening", () => {
    expect(listsOtherSteps('explore', false)).toBe(true);
    expect(listsOtherSteps('explore', true)).toBe(false);
    // Practice tests what they would name.
    expect(listsOtherSteps('practice', false)).toBe(false);
  });
});

describe('markedTrap', () => {
  // White's c3 trap: ...Nxe5? is punished by Nxe5. The sample's learner plays Black.
  const answer = new Map<string, TrapStep>([
    ['f3e5', { kind: 'answer', mates: false, punishes: { uci: 'c6e5', san: 'Nxe5', ply: 16 } }],
  ]);
  const fallen = [...TRAP, 'Nxe5'];
  const c5 = [...ADVANCE, 'c5'];

  it("marks the mistake just played: its known answer, else the lesson's trap, else the reply that punishes it", () => {
    const board = sampleView(fallen).key;
    expect(shown(fallen, 'explore', {}, { steps: answer }).markedTrap).toEqual({
      board,
      answer: 'f3e5',
    });
    // The lesson's own trap marks without Stockfish's reply, and before it.
    expect(shown(fallen, 'explore').markedTrap).toEqual({ board, answer: 'f3e5' });
    expect(shown(fallen, 'explore', {}, { refutation: 'd1d2' }).markedTrap).toEqual({
      board,
      answer: 'f3e5',
    });
    // Where the lesson marks none, Stockfish's reply does; a position no mistake led to marks none.
    expect(shown(c5, 'explore', {}, { refutation: 'd4c5' }).markedTrap).toEqual({
      board: sampleView(c5).key,
      answer: 'd4c5',
    });
    expect(shown(TRAP, 'explore').markedTrap).toBeUndefined();
    // With "Warn of traps" off the lesson's trap of the learner's side marks none.
    expect(shown(fallen, 'explore', { showTraps: false }).markedTrap).toBeUndefined();
    // Holding the move that punishes it, or picking a piece up, keeps them.
    const holding = { refutation: 'f3e5', pointer: { at: 'row', uci: 'f3e5' } as const };
    expect(shown(fallen, 'explore', {}, holding).markedTrap).toEqual({ board, answer: 'f3e5' });
    expect(shown(fallen, 'explore', {}, { steps: answer, lifted: 'd1' }).markedTrap).toEqual({
      board,
      answer: 'f3e5',
    });
  });

  it("marks a previewed or dragged candidate's own trap: the reply that punishes it, or the learner's answer", () => {
    // The learner's own ...Nxe5?, which Stockfish finds punished by Nxe5.
    const pointer: Pointer = { at: 'row', uci: 'c6e5' };
    const engine = { verdicts: new Map([['c6e5', { ...MISTAKE, refutation: 'f3e5' }]]) };
    const held = shown(TRAP, 'explore', {}, { pointer, engine });
    expect(held.markedTrap).toEqual({ board: keyAfter(...fallen), answer: 'f3e5' });
    // The opponent's mistake a lesson's opportunity answers: say White's 4.dxc5?, which
    // ...Qa5+ punishes (a step made up for the test, as an opportunity tree would hold it).
    const QA5 = { uci: 'd8a5', san: 'Qa5+', ply: 7 };
    const reply = new Map<string, TrapStep>([
      ['d4c5', { kind: 'reply', among: [], cost: 0.2, mates: false, best: false, answer: QA5 }],
    ]);
    const replied = shown(c5, 'explore', {}, { pointer: { at: 'row', uci: 'd4c5' }, steps: reply });
    expect(replied.markedTrap).toEqual({ board: keyAfter(...c5, 'dxc5'), answer: 'd8a5' });
    const dragged = shown(
      fallen,
      'explore',
      {},
      { pointer: { at: 'drag', from: 'f3', to: 'e5' }, lifted: 'f3', steps: answer },
    );
    expect(dragged.markedTrap).toEqual({ board: sampleView(fallen).key, answer: 'f3e5' });
    // The lesson's own trap marks before Stockfish judges the move.
    expect(shown(TRAP, 'explore', {}, { pointer }).markedTrap).toEqual(held.markedTrap);
    // A candidate no one answers marks none.
    const unanswered = shown(ADVANCE, 'explore', {}, { pointer: { at: 'row', uci: 'c8f5' } });
    expect(unanswered.markedTrap).toBeUndefined();
  });

  it("a pointed note without a trap hides a candidate's trap", () => {
    const view = sampleView(ADVANCE);
    const marked = (pointed?: BoardNote) =>
      guidance({
        picking: false,
        view,
        mode: 'explore',
        switches: ALL_ON,
        preview: preview(view, { at: 'row', uci: 'c8f5' }),
        engine: { verdicts: new Map([['c8f5', { ...MISTAKE, refutation: 'b2b3' }]]) },
        pointed,
      });
    expect(marked().markedTrap).toEqual({ board: keyAfter(...ADVANCE, 'Bf5'), answer: 'b2b3' });
    // After 3...Bf5 the idea card's note is a plan, which has no trap.
    const [plan] = marked().notes;
    const pointing = marked(plan.note);
    expect(pointing.pointed).toBe(plan.note);
    expect(pointing.markedTrap).toBeUndefined();
  });

  it('marks a trap note pointed at: its mistake, answered by its next move', () => {
    const { notes } = sampleView(TRAP);
    const note = notes.find(({ note }) => note.ideas?.some(({ type }) => type === 'trap'))!.note;
    const pointed = guidance({
      picking: false,
      view: sampleView(TRAP),
      mode: 'explore',
      switches: ALL_ON,
      pointed: note,
    });
    expect(pointed.pointed).toBe(note);
    expect(pointed.markedTrap).toEqual({ board: keyAfter(...fallen), answer: 'f3e5' });
  });

  describe('beside an opportunity row', () => {
    const view = sampleView(TRAP);
    const note = view.notes.find(({ note }) => note.ideas?.some(({ type }) => type === 'trap'))!;
    const row = { kind: 'setup', at: view.key, mistake: 'c6e5', mates: false } as const;
    const held = (input: Pick<GuidanceInput, 'pointed' | 'playing'>) =>
      guidance({
        picking: false,
        view,
        mode: 'explore',
        switches: ALL_ON,
        preview: preview(view, { at: 'opportunity', preview: row }),
        refutation: 'f3e5',
        ...input,
      });

    it("marks nothing beside the row's own trap, even with a note pointed at", () => {
      const pointing = held({ pointed: note.note });
      expect(pointing.preview).toBe(row);
      expect(pointing.markedTrap).toBeUndefined();
    });

    it("marks a note's trap playing back over the row, on the playback's frames", () => {
      expect(held({ playing: note.note }).markedTrap).toEqual({
        board: keyAfter(...TRAP, 'Nxe5'),
        answer: 'f3e5',
      });
    });
  });

  it('marks a trap playing back: its mistake, answered by its next move', () => {
    const view = sampleView(TRAP);
    const [trap] = view.notes;
    const playing = (switches: LessonSwitches) =>
      guidance({ picking: false, view, mode: 'explore', switches, playing: trap.note });
    const { playing: shown, markedTrap } = playing(ALL_ON);
    const [mistake, answer] = shown!.idea.type === 'trap' ? shown!.idea.moves : [];
    expect(markedTrap).toEqual({ board: keyAfter(...TRAP, sanAt(shown!.at, mistake)), answer });
    expect(playing({ ...ALL_ON, showMoves: false }).markedTrap).toBeUndefined();
  });

  it('marks no unanswered mistake in Practice, nor any with "Arrows" off', () => {
    // At rest, with an answer known and the lesson's trap, or holding the answer.
    const inputs = [
      { refutation: 'd1d8', steps: answer },
      { pointer: { at: 'row', uci: 'f3e5' } as const },
    ];
    for (const input of inputs)
      for (const off of [
        shown(fallen, 'practice', {}, input),
        shown(fallen, 'explore', { showMoves: false }, input),
      ]) {
        expect(off.markedTrap).toBeUndefined();
        expect(off.trapsMarked).toBe(false);
      }
    expect(shown(fallen, 'explore').trapsMarked).toBe(true);
  });
});

describe('withoutAnswersAt', () => {
  const { key } = sampleView(ADVANCE);
  const bf5 = uci(...ADVANCE, 'Bf5');
  const h6 = uci(...ADVANCE, 'h6');
  const a6 = uci(...ADVANCE, 'a6');
  const leads = (next: string) =>
    ({
      kind: 'leads',
      to: SET_UP,
      odds: {
        chance: 0.2,
        once: true,
        traps: [{ name: 'Trap A', chance: 0.2 }],
        next,
        branches: [{ options: [{ move: next, chance: 0.2, traps: [] }] }],
        more: 1,
      },
    }) as const;
  const steps = new Map<string, TrapStep>([
    [bf5, { kind: 'enters', to: keyAfter(...ADVANCE, 'Bf5') } as const],
    [h6, leads('...e5')],
    [a6, leads('...c5')],
  ]);

  it('keeps every step while nothing is withheld', () => {
    expect(withoutAnswersAt(key, steps, new Set())).toBe(steps);
  });

  it("drops a move that leads to a withheld position, and names no move of the learner's while any is", () => {
    // Bf5 leads to the first position and is dropped. No step leads to the second, yet the other rows still name no move.
    for (const withheld of [keyAfter(...ADVANCE, 'Bf5'), 'elsewhere']) {
      const told = withoutAnswersAt(key, steps, new Set([withheld]));
      expect(told.has(bf5)).toBe(withheld === 'elsewhere');
      for (const uci of [h6, a6]) {
        // The chance stays, with its mark, and the traps.
        expect(told.get(uci)).toMatchObject({
          odds: { chance: 0.2, once: true, traps: [{ name: 'Trap A' }], branches: [], more: 0 },
        });
        expect(told.get(uci)).not.toHaveProperty('odds.next');
      }
    }
  });
});

describe('stepRows', () => {
  it('makes rows of the moves that serve an opportunity that nothing lists, in their order', () => {
    const view = sampleView(ADVANCE);
    const [bf5] = view.candidates;
    const steps = new Map([
      [uci(...ADVANCE, 'h6'), { kind: 'leads', to: SET_UP } as const],
      [bf5.move.uci, { kind: 'enters', to: SET_UP } as const],
      [uci(...ADVANCE, 'a6'), { kind: 'enters', to: SET_UP } as const],
    ]);
    expect(stepRows(view.key, steps, view.candidates).map(({ san }) => san)).toEqual(['h6', 'a6']);
    expect(stepRows(view.key, new Map(), view.candidates)).toEqual([]);
  });

  it("lifts with a dragged piece, and is judged with the guide's", () => {
    const view = sampleView(ADVANCE);
    const [h6] = stepRows(
      view.key,
      new Map([[uci(...ADVANCE, 'h6'), { kind: 'leads', to: SET_UP }]]),
      [],
    );
    const lifted = guidance({
      view,
      mode: 'explore',
      switches: ALL_ON,
      picking: false,
      lifted: h6.from,
      stepRows: [h6],
    });
    expect(lifted.drawnCandidates).toEqual([h6]);
    expect(lifted.stepRows).toEqual([h6]);
    const none = () => 'none' as const;
    expect(searchLesson({ ...lifted, verdicts: new Map() }, false, true, none)).toBe(
      view.candidates[0].move.uci,
    );
    expect(
      searchLesson({ ...lifted, candidates: [], verdicts: new Map() }, false, true, none),
    ).toBe(h6.move.uci);
  });
});

describe('listsOpportunities', () => {
  it('lists them in Explore alone, since Practice tests what they would name', () => {
    expect(listsOpportunities('explore')).toBe(true);
    expect(listsOpportunities('practice')).toBe(false);
  });
});

describe('opportunitiesShown', () => {
  it("shows all in Explore, an opened guide's branches in Practice where it has a walk", () => {
    expect(opportunitiesShown('explore', false)).toBe('all');
    expect(opportunitiesShown('explore', true)).toBe('all');
    expect(opportunitiesShown('practice', true)).toBe('branches');
    expect(opportunitiesShown('practice', false)).toBeUndefined();
  });
});
