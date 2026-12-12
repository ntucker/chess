import { describe, expect, it } from '@jest/globals';

import { toneColors } from '@/theme/drawingTones';
import { qualityLooks } from '@/theme/moveQuality';

import type { Drawing } from './drawing';
import { boardBrushes, boardMarks } from './marks';

describe('boardMarks', () => {
  it('draws nothing for no drawings', () => {
    expect(boardMarks([], 'white')).toEqual({
      shapes: [],
      tints: new Map(),
      glows: new Map(),
      unfaded: undefined,
    });
  });

  it("draws arrows with chessground's brushes, dashed and numbered on request", () => {
    const { shapes } = boardMarks(
      [
        { kind: 'arrow', from: 'g1', to: 'f3', tone: 'main' },
        { kind: 'arrow', from: 'c8', to: 'f5', tone: 'plan', step: 2, dashed: true },
      ],
      'white',
    );
    expect(shapes).toEqual([
      { orig: 'g1', dest: 'f3', brush: 'main', label: undefined },
      { orig: 'c8', dest: 'f5', brush: 'plan-dashed', label: { text: '2' } },
    ]);
    const brushes = boardBrushes({}, 'b');
    expect(brushes['plan-dashed'].color).toBe(toneColors.plan);
    expect(brushes.plan.color).toBe(toneColors.plan);
  });

  it("keys a board's brushes, chessground's own too, by the board", () => {
    const green = { key: 'g', color: toneColors.main, opacity: 1, lineWidth: 10 };
    expect(boardBrushes({ green }, '_r_1_')).toMatchObject({
      engine: { key: '_r_1_-engine', color: toneColors.engine },
      'plan-dashed': { key: '_r_1_-plan-dashed' },
      green: { key: '_r_1_-g', color: green.color },
    });
    expect(green.key).toBe('g');
  });

  it('gives each tone a #rrggbb color, so the board tint can append an alpha', () => {
    for (const color of Object.values(toneColors)) expect(color).toMatch(/^#[0-9a-f]{6}$/);
  });

  it('rings a square with a circle, and ghosts a piece with a see-through one', () => {
    const { shapes } = boardMarks(
      [
        { kind: 'ring', square: 'e5', tone: 'target' },
        { kind: 'ghost', square: 'e2', piece: { role: 'pawn', color: 'white' } },
      ],
      'white',
    );
    expect(shapes).toEqual([
      { orig: 'e5', brush: 'target' },
      { orig: 'e2', piece: { role: 'pawn', color: 'white' } },
    ]);
  });

  it('lights pieces, the later drawing winning, and a badge lights its piece in its label color', () => {
    const { glows, shapes } = boardMarks(
      [
        { kind: 'glow', square: 'f3', tone: 'other' },
        { kind: 'badge', square: 'f3', quality: 'blunder' },
        { kind: 'glow', square: 'd4', tone: 'main' },
      ],
      'white',
    );
    expect(glows).toEqual(
      new Map([
        ['f3', qualityLooks.blunder.color],
        ['d4', toneColors.main],
      ]),
    );
    expect(shapes).toHaveLength(1);
    expect(shapes[0].customSvg?.html).toContain(qualityLooks.blunder.color);
  });

  it('tints squares by tone class, the later tint winning', () => {
    const { tints } = boardMarks(
      [
        { kind: 'tint', squares: ['c1', 'c2'], tone: 'plan' },
        { kind: 'tint', squares: ['c2'], tone: 'danger' },
      ],
      'white',
    );
    expect(tints).toEqual(
      new Map([
        ['c1', 'tint-plan'],
        ['c2', 'tint-danger'],
      ]),
    );
  });

  it('fades every piece but the ones kept, across fades', () => {
    const { unfaded } = boardMarks(
      [
        { kind: 'fade', except: ['d4', 'e5'] },
        { kind: 'fade', except: ['c6'] },
      ],
      'white',
    );
    expect(unfaded).toEqual(new Set(['d4', 'e5', 'c6']));
  });

  it('draws a line under the pieces from the first square through the rest, as the board is turned', () => {
    const chain = { kind: 'line', squares: ['b7', 'c6', 'd5'], tone: 'main' } as const;
    const [asWhite] = boardMarks([chain], 'white').shapes;
    const [asBlack] = boardMarks([chain], 'black').shapes;
    expect(asWhite.below).toBe(true);
    // One square right and down per step for White; left and up for Black.
    expect(asWhite.customSvg?.html).toContain('points="50,50 150,150 250,250"');
    expect(asBlack.customSvg?.html).toContain('points="50,50 -50,-50 -150,-150"');
    expect(boardMarks([{ ...chain, squares: ['b7'] }], 'white').shapes).toEqual([]);
  });

  it('labels a square with escaped text in its tone', () => {
    const [label] = boardMarks(
      [{ kind: 'label', square: 'd5', text: '3 v <2>', tone: 'target' }],
      'white',
    ).shapes;
    expect(label.orig).toBe('d5');
    expect(label.customSvg?.html).toContain('3 v &lt;2&gt;');
    expect(label.customSvg?.html).toContain(toneColors.target);
  });

  it("draws a trap's marks in their tones, each on its own square, lighting no piece", () => {
    const { shapes, glows } = boardMarks(
      [
        { kind: 'crosshair', square: 'g1', tone: 'target' },
        { kind: 'plus', square: 'g4', tone: 'main' },
        { kind: 'brackets', square: 'f1', tone: 'danger' },
      ],
      'black',
    );
    expect(shapes.map(({ orig }) => orig)).toEqual(['g1', 'g4', 'f1']);
    const [crosshair, plus, brackets] = shapes.map(({ customSvg }) => customSvg!.html);
    expect(crosshair).toContain(`<circle cx="50" cy="50" r="37"/>`);
    expect(crosshair).toContain(toneColors.target);
    expect(plus).toContain(toneColors.main);
    expect(brackets).toContain(toneColors.danger);
    expect(glows.size).toBe(0);
  });

  it("puts a trap's plus in the top left corner, across from a move badge on the right", () => {
    const corner = (drawing: Drawing) =>
      /translate\(([\d.]+) ([\d.]+)\)/.exec(
        boardMarks([drawing], 'white').shapes[0].customSvg!.html,
      )!;
    const [, plusX, plusY] = corner({ kind: 'plus', square: 'e4', tone: 'main' });
    const [, badgeX, badgeY] = corner({ kind: 'badge', square: 'e4', quality: 'blunder' });
    expect(Number(plusX)).toBe(100 - Number(badgeX) - 34);
    expect(plusY).toBe(badgeY);
  });
});
