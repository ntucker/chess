import { describe, expect, it } from '@jest/globals';
import { Chess } from 'chessops/chess';
import { parseFen } from 'chessops/fen';
import type { SquareName } from 'chessops/types';

import { parsePositionKey } from '@/game/replay';

import { candidateDrawings, ideaDrawings, ideaPlayback, lessonDrawings } from './drawings';
import { guidance, type LessonSwitches } from './guidance';
import type { Idea, Relation } from './lesson';
import type { BoardIdea } from './mistakes';
import {
  ADVANCE,
  keyAfter,
  MAIN,
  SAMPLE,
  sampleView,
  TRAP,
  TRAP_PUNISHED,
  uciLine,
} from './lesson.fixture';
import { START } from './opportunityGuide.fixture';
import { engineCandidates, mainCandidate } from './select';
import { type OpportunityPreview, preview, previewedCandidate } from './view';

const SWITCHES: LessonSwitches = {
  auto: true,
  showMoves: true,
  showTraps: false,
};

const explore = (sans: string[], row?: string, switches = SWITCHES) => {
  const view = sampleView(sans);
  const pointed = row === undefined ? undefined : preview(SAMPLE, view, { at: 'row', uci: row });
  return {
    view,
    shown: guidance({ picking: false, view, mode: 'explore', switches, preview: pointed }),
  };
};

const after = (...sans: string[]) => parsePositionKey(keyAfter(...sans))!;
const STAFFORD_BC5 = [...START, 'Nc3', 'Bc5'];
const fen = (text: string) => Chess.fromSetup(parseFen(text).unwrap()).unwrap();
/** `idea` drawn after `sans` for a learner playing Black, as in the Caro-Kann. */
const drawn = (idea: BoardIdea, position: Chess) => ideaDrawings(idea, position, 'black');

describe('mainCandidate', () => {
  it('picks the book move, else the most played', () => {
    expect(mainCandidate(sampleView(ADVANCE).candidates)?.san).toBe('Bf5');
    expect(mainCandidate(sampleView(MAIN).candidates)?.san).toBe('e5');
    expect(mainCandidate([])).toBeUndefined();
  });
});

describe('candidateDrawings', () => {
  it('lights each piece with an arrow, the main one last so its glow wins', () => {
    const [bf5, c5] = sampleView(ADVANCE).candidates;
    expect(candidateDrawings([bf5, c5], new Set())).toEqual([
      { kind: 'glow', square: 'c6', tone: 'other' },
      { kind: 'arrow', from: 'c6', to: 'c5', tone: 'other' },
      { kind: 'glow', square: 'c8', tone: 'main' },
      { kind: 'arrow', from: 'c8', to: 'f5', tone: 'main' },
    ]);
  });
  it('draws an opportunity in the danger tone', () => {
    const [bf5, c5] = sampleView(ADVANCE).candidates;
    expect(candidateDrawings([bf5, c5], new Set([c5.move.uci])).slice(0, 2)).toEqual([
      { kind: 'glow', square: 'c6', tone: 'danger' },
      { kind: 'arrow', from: 'c6', to: 'c5', tone: 'danger' },
    ]);
    expect(candidateDrawings([bf5, c5], new Set())[0]).toMatchObject({ tone: 'other' });
  });
});

describe('ideaDrawings', () => {
  it('draws a Purpose as its piece lit, an arrow to each target, and each target ringed', () => {
    expect(
      drawn(
        { type: 'purpose', from: 'e5', relation: 'controls', targets: ['d6', 'f6'] },
        after(...ADVANCE),
      ),
    ).toEqual([
      { kind: 'glow', square: 'e5', tone: 'main' },
      { kind: 'arrow', from: 'e5', to: 'd6', tone: 'main' },
      { kind: 'ring', square: 'd6', tone: 'target' },
      { kind: 'arrow', from: 'e5', to: 'f6', tone: 'main' },
      { kind: 'ring', square: 'f6', tone: 'target' },
    ]);
  });

  it("draws Pressure as each side's pieces lit in its tone, the target ringed and counted", () => {
    const pressure: BoardIdea = {
      type: 'pressure',
      side: 'black',
      target: 'd4',
      attackers: ['c5', 'c6'],
      defenders: ['c3'],
    };
    expect(drawn(pressure, after(...ADVANCE, 'c5', 'c3', 'Nc6'))).toEqual([
      { kind: 'glow', square: 'c5', tone: 'main' },
      { kind: 'glow', square: 'c6', tone: 'main' },
      { kind: 'glow', square: 'c3', tone: 'other' },
      { kind: 'ring', square: 'd4', tone: 'target' },
      { kind: 'label', square: 'd4', text: '2 v 1', tone: 'target' },
    ]);
    // The same idea for a learner playing White swaps the tones.
    expect(
      ideaDrawings(pressure, after(...ADVANCE), 'white')
        .slice(0, 3)
        .map((d) => 'tone' in d && d.tone),
    ).toEqual(['other', 'other', 'main']);
  });

  it('numbers a Plan’s dashed routes and rings its goals; a lone route goes unnumbered', () => {
    expect(
      drawn(
        {
          type: 'plan',
          side: 'black',
          routes: [
            { from: 'b8', to: 'c6' },
            { from: 'd8', to: 'b6' },
          ],
          goals: ['d4'],
        },
        after(...ADVANCE, 'c5'),
      ),
    ).toEqual([
      { kind: 'arrow', from: 'b8', to: 'c6', tone: 'plan', dashed: true, step: 1 },
      { kind: 'arrow', from: 'd8', to: 'b6', tone: 'plan', dashed: true, step: 2 },
      { kind: 'ring', square: 'd4', tone: 'target' },
    ]);
    expect(
      drawn({ type: 'plan', side: 'black', routes: [{ from: 'b8', to: 'c6' }] }, after(...ADVANCE)),
    ).toEqual([
      { kind: 'arrow', from: 'b8', to: 'c6', tone: 'plan', dashed: true, step: undefined },
    ]);
  });

  it('draws a Threat in danger, and its answer as the move to look at', () => {
    expect(
      drawn({ type: 'threat', side: 'white', move: 'h4h5', answer: 'h7h6' }, after(...ADVANCE)),
    ).toEqual([
      { kind: 'arrow', from: 'h4', to: 'h5', tone: 'danger', step: undefined },
      { kind: 'arrow', from: 'h7', to: 'h6', tone: 'main', step: undefined },
    ]);
  });

  it('draws a Trap’s tempting move and the reply that punishes it in its side’s tone, numbered', () => {
    const moves = uciLine(...TRAP_PUNISHED).slice(TRAP.length);
    const trap = (learnerFalls: boolean) =>
      drawn({ type: 'trap', moves, verdict: 'losesMaterial', learnerFalls }, after(...TRAP));
    expect(trap(true)).toEqual([
      { kind: 'arrow', from: 'c6', to: 'e5', tone: 'danger', step: 1 },
      { kind: 'arrow', from: 'f3', to: 'e5', tone: 'other', step: 2 },
    ]);
    // The learner's own punishing reply.
    expect(trap(false)[1]).toMatchObject({ tone: 'main', step: 2 });
  });

  it('draws a Line’s first move', () => {
    expect(
      drawn({ type: 'line', moves: ['c6c5', 'c2c3'], verdict: 'equal' }, after(...ADVANCE)),
    ).toEqual([{ kind: 'arrow', from: 'c6', to: 'c5', tone: 'main', step: undefined }]);
  });

  it('fades all but the pawns for a Structure, and marks each feature', () => {
    const chain: BoardIdea = {
      type: 'structure',
      side: 'white',
      features: [{ kind: 'pawnChain', squares: ['e5', 'd4'] }],
    };
    const [fade, ...marks] = drawn(chain, after(...ADVANCE));
    expect(fade).toEqual({
      kind: 'fade',
      except: expect.arrayContaining(['a2', 'd4', 'e5', 'c6', 'd5', 'h7']),
    });
    expect(fade.kind === 'fade' && fade.except).toHaveLength(16);
    // The chain runs from its base, which is ringed as the place to strike.
    expect(marks).toEqual([
      { kind: 'line', squares: ['d4', 'e5'], tone: 'other' },
      { kind: 'ring', square: 'd4', tone: 'target' },
    ]);
  });

  it('tints a file’s empty squares and rings weak pawns, leaving pieces untinted', () => {
    const files: BoardIdea = {
      type: 'structure',
      side: 'black',
      features: [{ kind: 'halfOpenFile', files: ['c'] }],
    };
    expect(drawn(files, after(...MAIN, 'exd5', 'cxd5')).slice(1)).toEqual([
      { kind: 'tint', squares: ['c3', 'c4', 'c5', 'c6', 'c7'], tone: 'main' },
    ]);
    const isolated: BoardIdea = {
      type: 'structure',
      side: 'black',
      features: [
        { kind: 'isolatedPawn', squares: ['d5'] },
        { kind: 'weakSquare', squares: ['c5', 'd5'] },
        { kind: 'pawnBreak', move: 'd5d4' },
      ],
    };
    expect(drawn(isolated, fen('4k3/pp3ppp/8/3p4/8/8/PP3PPP/4K3 w - - 0 1')).slice(1)).toEqual([
      { kind: 'ring', square: 'd5', tone: 'target' },
      { kind: 'tint', squares: ['c5'], tone: 'target' },
      { kind: 'ring', square: 'd5', tone: 'target' },
      { kind: 'arrow', from: 'd5', to: 'd4', tone: 'main', step: undefined },
    ]);
  });

  it("lights the two bishops, marks the side's space, and draws nothing for material", () => {
    const bishops = fen('2b1k3/8/8/8/8/8/8/2B1KB2 w - - 0 1');
    expect(drawn({ type: 'imbalance', side: 'white', kind: 'bishopPair' }, bishops)).toEqual([
      { kind: 'glow', square: 'c1', tone: 'other' },
      { kind: 'glow', square: 'f1', tone: 'other' },
    ]);
    expect(drawn({ type: 'imbalance', side: 'white', kind: 'space' }, after(...ADVANCE))).toEqual([
      // The empty squares tinted; e5 holds a pawn, so it is ringed.
      { kind: 'tint', squares: ['c5', 'd6', 'f6'], tone: 'other' },
      { kind: 'ring', square: 'e5', tone: 'other' },
    ]);
    expect(drawn({ type: 'imbalance', side: 'white', kind: 'material' }, bishops)).toEqual([]);
  });

  it('draws nothing for an Evaluation', () => {
    expect(drawn({ type: 'evaluation', value: 'equal' }, after(...ADVANCE))).toEqual([]);
  });
});

describe('ideaPlayback', () => {
  it("steps through a plan's routes on one board, castling with the rook", () => {
    const frames = ideaPlayback(
      {
        type: 'plan',
        side: 'white',
        routes: [
          { from: 'g1', to: 'f3' },
          { from: 'f1', to: 'e2' },
          { from: 'e1', to: 'g1' },
        ],
      },
      after('e4', 'e5'),
    );
    expect(frames.map(({ move }) => move && [move.from, move.to])).toEqual([
      undefined,
      ['g1', 'f3'],
      ['f1', 'e2'],
      ['e1', 'g1'],
    ]);
    expect(frames.every(({ turn, check }) => turn === 'white' && !check)).toBe(true);
    expect(frames[0].fen).toBe('rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR');
    expect(frames[3].fen).toBe('rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPPBPPP/RNBQ1RK1');
  });

  it("steps through a trap's or line's moves as positions", () => {
    const moves = uciLine(...TRAP_PUNISHED).slice(TRAP.length);
    const frames = ideaPlayback(
      { type: 'trap', moves, verdict: 'losesMaterial', learnerFalls: true },
      after(...TRAP),
    );
    expect(frames).toHaveLength(moves.length + 1);
    expect(frames[1].move).toMatchObject({ from: 'c6', to: 'e5' });
    expect(frames.map(({ turn }) => turn)).toEqual(frames.map((frame) => fen(frame.fen).turn));
    expect(frames.at(-1)!.turn).toBe('black');
    // Each board's key, on which the trap's pieces are marked where they stand.
    expect(frames[1].key).toBe(keyAfter(...TRAP, 'Nxe5'));
  });

  it('reports check where a move gives it', () => {
    const frames = ideaPlayback(
      { type: 'line', moves: ['d1h5'], verdict: 'equal' },
      after('e4', 'f5'),
    );
    expect(frames.map(({ check }) => check)).toEqual([false, true]);
  });
});

describe('lessonDrawings', () => {
  it('draws only the candidates when nothing is previewed', () => {
    const { view, shown } = explore(ADVANCE);
    expect(shown.ideas.length).toBeGreaterThan(0);
    expect(lessonDrawings(shown, view.key, 'black')).toEqual(
      candidateDrawings(shown.candidates, new Set()),
    );
  });

  it("lights a sliding preview's piece where it lands, and draws the ideas about the position after it", () => {
    const { shown } = explore(['e4'], 'c7c6');
    const { next } = previewedCandidate(shown.preview)!;
    expect(lessonDrawings(shown, next, 'black')).toEqual([
      { kind: 'glow', square: 'c6', tone: 'main' },
      { kind: 'glow', square: 'c6', tone: 'main' },
      { kind: 'arrow', from: 'c6', to: 'd5', tone: 'main' },
      { kind: 'ring', square: 'd5', tone: 'target' },
    ]);
  });

  it("lights a sliding opportunity's piece in the danger tone", () => {
    const { shown } = explore(['e4'], 'c7c6');
    const { next } = previewedCandidate(shown.preview)!;
    const drawings = lessonDrawings({ ...shown, opportunities: new Set(['c7c6']) }, next, 'black');
    expect(drawings[0]).toEqual({ kind: 'glow', square: 'c6', tone: 'danger' });
  });

  it('lights a mistake only a set-up counts in the danger tone, as its row is', () => {
    const view = sampleView(MAIN);
    const [{ move, to }] = view.candidates;
    const step = { kind: 'reply', among: [], cost: 0.3, mates: false, best: false } as const;
    const shown = guidance({
      picking: false,
      view,
      mode: 'explore',
      switches: SWITCHES,
      preview: preview(SAMPLE, view, { at: 'row', uci: move.uci }),
      steps: new Map([[move.uci, step]]),
    });
    const { next } = previewedCandidate(shown.preview)!;
    const [landing] = lessonDrawings(shown, next, 'black');
    expect(landing).toEqual({ kind: 'glow', square: to, tone: 'danger' });
  });

  it('leaves out ideas about another position than the one shown', () => {
    const { view, shown } = explore(['e4'], 'c7c6');
    expect(lessonDrawings(shown, view.key, 'black')).toEqual([
      { kind: 'glow', square: 'c6', tone: 'main' },
    ]);
  });

  it('draws a trap beside the candidates when traps are shown', () => {
    const { view, shown } = explore(TRAP, undefined, { ...SWITCHES, showTraps: true });
    const drawings = lessonDrawings(shown, view.key, 'black');
    expect(drawings.slice(0, -2)).toEqual(candidateDrawings(shown.candidates, new Set()));
    expect(drawings.slice(-2)).toEqual([
      { kind: 'arrow', from: 'c6', to: 'e5', tone: 'danger', step: 1 },
      { kind: 'arrow', from: 'f3', to: 'e5', tone: 'other', step: 2 },
    ]);
  });

  it('marks the pieces of the trap guidance names where they stand on the board shown (trap families, piece B)', () => {
    const { shown } = explore(ADVANCE);
    // The Stafford's 8.Qf3? Qh2#, at rest after 8.Qf3?.
    const line = [...STAFFORD_BC5, 'Bc4', 'Ng4', 'O-O', 'Qh4', 'Qf3'];
    const markedTrap = { board: keyAfter(...line), answer: uciLine(...line, 'Qxh2#').at(-1)! };
    const drawings = lessonDrawings({ ...shown, markedTrap }, keyAfter(...line), 'black');
    expect(drawings).toEqual(
      expect.arrayContaining([
        { kind: 'crosshair', square: 'g1', tone: 'target' },
        { kind: 'brackets', square: 'f1', tone: 'danger' },
        { kind: 'plus', square: 'g4', tone: 'main' },
      ]),
    );
  });

  it("leaves a ghost of a trap's tempting move where the punishment lands, and only there", () => {
    const landed = [...TRAP, 'Nxe5', 'Nxe5'];
    const { view, shown } = explore(landed);
    expect(lessonDrawings(shown, view.key, 'black').slice(-2)).toEqual([
      { kind: 'ghost', square: 'c6', piece: { role: 'knight', color: 'black' } },
      { kind: 'arrow', from: 'c6', to: 'e5', tone: 'danger', step: undefined },
    ]);
    // A set-up previewed at the landing draws only its own mistake and punishment.
    const setup = { kind: 'setup', at: view.key, mistake: 'd1g4', mates: false } as const;
    const previewing = lessonDrawings({ ...shown, preview: setup }, view.key, 'black');
    expect(previewing).toContainEqual({
      kind: 'arrow',
      from: 'd1',
      to: 'g4',
      tone: 'danger',
      step: 1,
    });
    expect(previewing).not.toContainEqual(expect.objectContaining({ kind: 'ghost' }));
    expect(previewing).not.toContainEqual(expect.objectContaining({ from: 'c6', to: 'e5' }));
    const later = explore([...landed, 'Bxd1']);
    expect(later.shown.trap).toBeDefined();
    expect(lessonDrawings(later.shown, later.view.key, 'black')).not.toContainEqual(
      expect.objectContaining({ kind: 'ghost' }),
    );
  });

  it("draws a guide row's last moves at once, numbered, its mistake's square ringed (plan, piece 7)", () => {
    const { view, shown: resting } = explore(TRAP);
    // What guidance leaves under a guide row's preview: nothing of the game's.
    const shown = { ...resting, drawnCandidates: [], drawn: [] };
    const row = {
      kind: 'guideRow',
      at: view.key,
      led: 'g8f6',
      reply: 'f3e5',
      mistake: true,
      answer: 'd8e7',
    } as const;
    expect(lessonDrawings({ ...shown, preview: row }, view.key, 'black')).toEqual([
      { kind: 'arrow', from: 'g8', to: 'f6', tone: 'plan', step: 1, dashed: true },
      { kind: 'arrow', from: 'f3', to: 'e5', tone: 'danger', step: 2 },
      { kind: 'arrow', from: 'd8', to: 'e7', tone: 'main', step: 3 },
      { kind: 'ring', square: 'e5', tone: 'danger' },
    ]);
    // A reply that is no mistake is an alternative, with no ring; each move keeps its number.
    const quiet = {
      kind: 'guideRow',
      at: view.key,
      reply: 'f3e5',
      mistake: false,
      answer: 'd8e7',
    } as const;
    expect(lessonDrawings({ ...shown, preview: quiet }, view.key, 'black')).toEqual([
      { kind: 'arrow', from: 'f3', to: 'e5', tone: 'other', step: 2 },
      { kind: 'arrow', from: 'd8', to: 'e7', tone: 'main', step: 3 },
    ]);
  });

  it("marks the pieces a guide row's trap needs where its arrows say nothing (trap families, piece B)", () => {
    const { view, shown: resting } = explore(ADVANCE);
    const shown = { ...resting, drawnCandidates: [], drawn: [] };
    const STAFFORD = ['e4', 'e5', 'Nf3', 'Nf6', 'Nxe5', 'Nc6', 'Nxc6', 'dxc6', 'Nc3'];
    const marks = (preview: OpportunityPreview) =>
      lessonDrawings({ ...shown, preview }, view.key, 'black').filter(
        ({ kind }) => kind === 'crosshair' || kind === 'plus' || kind === 'brackets',
      );
    // 8.Qf3? Qh2#, after 7...Qh4: White's king, the g4 knight guarding h2, the f1 rook.
    const qf3 = {
      kind: 'guideRow',
      at: keyAfter(...STAFFORD, 'Bc5', 'Bc4', 'Ng4', 'O-O'),
      led: 'd8h4',
      reply: 'd1f3',
      mistake: true,
      answer: 'h4h2',
    } as const;
    expect(marks(qf3)).toEqual([
      { kind: 'crosshair', square: 'g1', tone: 'target' },
      { kind: 'brackets', square: 'f1', tone: 'danger' },
      { kind: 'plus', square: 'g4', tone: 'main' },
    ]);
    // 6.Bc4? Ng4, after 5...Bc5: the bishop's own arrow shows it, so only f2 is marked.
    const bc4 = {
      kind: 'guideRow',
      at: keyAfter(...STAFFORD),
      led: 'f8c5',
      reply: 'f1c4',
      mistake: true,
      answer: 'f6g4',
    } as const;
    expect(marks(bc4)).toEqual([{ kind: 'crosshair', square: 'f2', tone: 'target' }]);
    // A reply that is no mistake has no trap to mark.
    expect(marks({ ...bc4, mistake: false })).toEqual([]);
    // The same mate as a list row's set-up crosshairs the king in place of its ring.
    const setup = {
      kind: 'setup',
      at: keyAfter(...STAFFORD, 'Bc5', 'Bc4', 'Ng4', 'O-O', 'Qh4'),
      mistake: 'd1f3',
      reply: 'h4h2',
      mates: true,
    } as const;
    const drawn = lessonDrawings({ ...shown, preview: setup }, view.key, 'black');
    expect(drawn).toContainEqual({ kind: 'crosshair', square: 'g1', tone: 'target' });
    expect(drawn).not.toContainEqual(expect.objectContaining({ kind: 'ring' }));
  });

  it("labels the pieces of a previewed set-up's idea: what each aims at, its target, and the bait (plan, piece 8)", () => {
    const STAFFORD = ['e4', 'e5', 'Nf3', 'Nf6', 'Nxe5', 'Nc6', 'Nxc6', 'dxc6', 'd3'];
    // The shipped Stafford's 5.d3 Bc5: the f6 knight on e4, the c5 bishop on f2.
    const ideas = [
      { type: 'purpose', from: 'f6', relation: 'attacks', targets: ['e4'] },
      { type: 'purpose', from: 'c5', relation: 'attacks', targets: ['f2'] },
    ] as const;
    const { view, shown } = explore(ADVANCE);
    // With "Arrows" off, so no trap's marks stand in for the labels.
    const labels = (preview: OpportunityPreview) =>
      lessonDrawings({ ...shown, trapsMarked: false, preview }, view.key, 'black').filter(
        ({ kind }) => kind === 'label',
      );
    // A reply to the set-up in its guide, 6.Bg5?, drawn before 5...Bc5.
    const bg5 = {
      kind: 'guideRow',
      at: keyAfter(...STAFFORD),
      led: 'f8c5',
      reply: 'c1g5',
      mistake: true,
      answer: 'f6e4',
      ideas,
    } as const;
    // e4 and c5 are left to the numbers of the moves landing there, 3...Nxe4 and 1...Bc5.
    expect(labels(bg5)).toEqual([
      { kind: 'label', square: 'f6', text: '→e4', tone: 'main' },
      { kind: 'label', square: 'f2', text: 'target', tone: 'target' },
    ]);
    // On the list row's preview, after 5...Bc5, the bishop is on c5.
    const listed = {
      kind: 'setup',
      at: keyAfter(...STAFFORD, 'Bc5'),
      mistake: 'c1g5',
      reply: 'f6e4',
      mates: true,
      ideas,
    } as const;
    expect(labels(listed)).toEqual([
      { kind: 'label', square: 'f6', text: '→e4', tone: 'main' },
      { kind: 'label', square: 'c5', text: '→f2', tone: 'main' },
      { kind: 'label', square: 'f2', text: 'target', tone: 'target' },
    ]);
    // A mistake that takes the learner's piece takes the bait, labelled first.
    const takes = {
      kind: 'setup',
      at: keyAfter('e4', 'e5', 'Nf3', 'Nf6'),
      mistake: 'f3e5',
      mates: false,
      ideas,
    } as const;
    expect(labels(takes)).toEqual([
      { kind: 'label', square: 'e5', text: 'bait', tone: 'danger' },
      { kind: 'label', square: 'f6', text: '→e4', tone: 'main' },
      { kind: 'label', square: 'c5', text: '→f2', tone: 'main' },
      { kind: 'label', square: 'e4', text: 'target', tone: 'target' },
      { kind: 'label', square: 'f2', text: 'target', tone: 'target' },
    ]);
    // On a guide row, the mistake takes the bait after the move that led there.
    const guideTakes = {
      kind: 'guideRow',
      at: keyAfter('e4', 'e5', 'Nf3'),
      led: 'g8f6',
      reply: 'f3e5',
      mistake: true,
      answer: 'd8e7',
      ideas,
    } as const;
    expect(labels(guideTakes)).toContainEqual(
      expect.objectContaining({ square: 'e5', text: 'bait' }),
    );
    // A mistake that takes nothing leaves no bait.
    expect(labels({ ...takes, mistake: 'b1c3' })).not.toContainEqual(
      expect.objectContaining({ text: 'bait' }),
    );
    // Without an idea, nothing is labelled.
    expect(labels({ ...bg5, ideas: undefined })).toEqual([]);
  });

  it("marks a set-up's trap in place of its labels, labels it where the trap marks nothing, and marks nothing with Arrows off", () => {
    const { view, shown } = explore(ADVANCE);
    const ideas = [{ type: 'purpose', from: 'c5', relation: 'attacks', targets: ['f2'] }] as const;
    // The Stafford's 8.Qf3? Qh2# under 7...Qh4, with the set-up's idea.
    const setup = {
      kind: 'setup',
      at: keyAfter(...STAFFORD_BC5, 'Bc4', 'Ng4', 'O-O', 'Qh4'),
      mistake: 'd1f3',
      reply: 'h4h2',
      mates: true,
      ideas,
    } as const;
    const kinds = (preview: OpportunityPreview, trapsMarked = true) =>
      lessonDrawings({ ...shown, trapsMarked, preview }, view.key, 'black')
        .map(({ kind }) => kind)
        .filter((kind) => ['crosshair', 'plus', 'brackets', 'ring', 'label'].includes(kind));
    expect(kinds(setup)).toEqual(['crosshair', 'brackets', 'plus']);
    // A quiet reply needs no pieces, so the labels show: c5's "→f2" and f2's "target".
    expect(kinds({ ...setup, reply: 'a7a6', mates: false })).toEqual(['label', 'label']);
    // With "Arrows" off: the labels, and the mate's ring in place of the crosshair.
    expect(kinds(setup, false)).toEqual(['ring', 'label', 'label']);
  });

  it("labels every kind of idea's pieces, but never a piece the idea guards as a target", () => {
    const { view, shown } = explore(ADVANCE);
    // The Stafford's list row after 5.d3 Bc5: 6.Bg5 lands on g5, 6...Nxe4 on e4.
    const at = keyAfter('e4', 'e5', 'Nf3', 'Nf6', 'Nxe5', 'Nc6', 'Nxc6', 'dxc6', 'd3', 'Bc5');
    const labelled = (...ideas: Idea[]) =>
      lessonDrawings(
        {
          ...shown,
          trapsMarked: false,
          preview: { kind: 'setup', at, mistake: 'c1g5', reply: 'f6e4', mates: true, ideas },
        },
        view.key,
        'black',
      ).flatMap((drawing) => (drawing.kind === 'label' ? [[drawing.square, drawing.text]] : []));
    const purpose = (from: SquareName, relation: Relation, ...targets: SquareName[]): Idea => ({
      type: 'purpose',
      from,
      relation,
      targets,
    });
    expect(labelled(purpose('d8', 'defends', 'd4'))).toEqual([['d8', 'guards']]);
    expect(labelled(purpose('c6', 'blocks', 'c5'))).toEqual([['c6', 'blocks']]);
    expect(labelled(purpose('c5', 'pins', 'f2'))).toEqual([
      ['c5', 'pins'],
      ['f2', 'target'],
    ]);
    expect(labelled(purpose('c5', 'checks', 'e1'))).toEqual([
      ['c5', 'check'],
      ['e1', 'target'],
    ]);
    // Two targets don't fit a square: the first, and an ellipsis.
    expect(labelled(purpose('c5', 'attacks', 'f2', 'b2'))).toEqual([
      ['c5', '→f2…'],
      ['f2', 'target'],
      ['b2', 'target'],
    ]);
    expect(
      labelled({ type: 'plan', side: 'black', routes: [{ from: 'd8', to: 'h4' }], goals: ['h2'] }),
    ).toEqual([
      ['d8', '→h4'],
      ['h2', 'target'],
    ]);
    expect(labelled({ type: 'threat', side: 'black', move: 'd8h4' })).toEqual([['d8', '→h4']]);
    expect(
      labelled({
        type: 'pressure',
        side: 'black',
        target: 'f2',
        attackers: ['c5', 'd4'],
        defenders: [],
      }),
    ).toEqual([['f2', 'target']]);
    // One label a square: what a piece does before what it is a target of.
    expect(labelled(purpose('f6', 'attacks', 'c5'), purpose('c5', 'controls', 'f2'))).toEqual([
      ['f6', '→c5'],
      ['c5', '→f2'],
      ['f2', 'target'],
    ]);
  });

  it("draws the reply that punishes the learner's mistake in the engine tone, in the best move's place", () => {
    const view = sampleView([...ADVANCE, 'a6']);
    const top = engineCandidates(view.key, [
      { uci: 'g1f3', evaluation: { score: 0.6, pawns: 0.7 } },
    ]);
    const shown = guidance({
      picking: false,
      view,
      mode: 'explore',
      switches: SWITCHES,
      engine: { best: 'g1f3', top },
      refutation: 'g1f3',
    });
    expect(lessonDrawings(shown, view.key, 'black')).toEqual([
      { kind: 'arrow', from: 'g1', to: 'f3', tone: 'engine', step: undefined },
    ]);
  });

  it("marks Stockfish's best move where guidance does", () => {
    const view = sampleView([...ADVANCE, 'a6']);
    const top = engineCandidates(view.key, [
      { uci: 'g1f3', evaluation: { score: 0.6, pawns: 0.7 } },
      { uci: 'c2c3', evaluation: { score: 0.55, pawns: 0.4 } },
    ]);
    const engine = { best: 'g1f3', top };
    const shown = guidance({ picking: false, view, mode: 'explore', switches: SWITCHES, engine });
    // Only the first of the top moves, as the best: no arrows for the rest.
    expect(lessonDrawings(shown, view.key, 'black')).toEqual([
      { kind: 'arrow', from: 'g1', to: 'f3', tone: 'engine', step: undefined },
    ]);
    // A top move previewed glows in Stockfish's tone where it lands.
    const previewed = guidance({
      picking: false,
      view,
      mode: 'explore',
      switches: SWITCHES,
      engine,
      preview: preview(SAMPLE, view, { at: 'row', uci: 'c2c3' }, top),
    });
    expect(lessonDrawings(previewed, keyAfter(...ADVANCE, 'a6', 'c3'), 'black')).toEqual([
      { kind: 'glow', square: 'c3', tone: 'engine' },
    ]);
  });

  it("draws a dragged piece's candidates in the tones the list gives them", () => {
    const view = sampleView(MAIN);
    const knight = view.candidates.find(({ san }) => san === 'Nc3')!;
    const pointed = preview(SAMPLE, view, { at: 'drag', from: 'b1', to: 'c3' });
    const shown = guidance({
      picking: false,
      view,
      mode: 'explore',
      switches: SWITCHES,
      preview: pointed,
      lifted: 'b1',
    });
    // Both knight moves, alternatives to the main e5.
    expect(shown.drawnCandidates.map(({ san }) => san)).toEqual(['Nc3', 'Nd2']);
    expect(lessonDrawings(shown, view.key, 'black')).toContainEqual({
      kind: 'arrow',
      from: knight.from,
      to: knight.to,
      tone: 'other',
    });
  });

  it('draws the ideas guidance draws, and nothing else, while a note is pointed at', () => {
    const view = sampleView(ADVANCE);
    const [note] = view.notes;
    const shown = guidance({
      picking: false,
      view,
      mode: 'explore',
      switches: SWITCHES,
      pointed: note.note,
    });
    expect(lessonDrawings(shown, view.key, 'black')).toEqual(
      shown.drawn.flatMap(({ idea }) => drawn(idea, after(...ADVANCE))),
    );
  });
});
