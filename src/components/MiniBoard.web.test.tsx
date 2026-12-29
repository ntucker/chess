import { afterEach, describe, expect, it } from '@jest/globals';
import { act, type ReactElement } from 'react';
import { createRoot } from 'react-dom/client';

import { moveArrow } from '@/board/drawing';
import { uciLine } from '@/lesson/lesson.fixture';
import { lineKeys } from '@/lesson/select';
import { boardColors } from '@/theme/boardColors';
import { toneColors } from '@/theme/drawingTones';
import { pieceColors } from '@/theme/pieceColors';

import { MiniBoard } from './MiniBoard';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const AFTER_E4 = lineKeys(uciLine('e4'))[1];

/** What `board` draws, once it is on the page. */
function drawn(board: ReactElement) {
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  act(() => root.render(board));
  mounted.push(() => {
    act(() => root.unmount());
    host.remove();
  });
  return host;
}
const mounted: (() => void)[] = [];
afterEach(() => mounted.splice(0).forEach((unmount) => unmount()));

/** The pieces and lit squares of a board, by square from the top left: `4,6` is five along and seven down. */
function squares(orientation: 'white' | 'black', position: string | undefined) {
  const host = drawn(
    <MiniBoard
      position={position}
      orientation={orientation}
      lit={['e2', 'e4']}
      highlight="lastMove"
      squareSize={20}
    />,
  );
  const pieces = [...host.querySelectorAll('use')].map((use) => {
    const at = use.parentElement!.getAttribute('transform')!.match(/\d+/g)!.join();
    const kind = host.querySelector(use.getAttribute('href')!)!;
    expect(kind.querySelectorAll('path').length).toBeGreaterThan(2);
    // Outlined in the other side's color.
    expect(kind.getAttribute('stroke')).toBe(
      pieceColors[kind.id.includes('white') ? 'black' : 'white'],
    );
    return [at, kind.id.split('-').slice(-2).join(' ')];
  });
  const lit = [...host.querySelectorAll(`path[fill="${boardColors.lastMove}"]`)];
  return {
    host,
    pieces: Object.fromEntries(pieces) as Record<string, string>,
    lit: lit.map((square) => square.getAttribute('d')!.match(/\d+/g)!.slice(0, 2).join()),
  };
}

/** Whether `a` is drawn before `b`, so under it. */
const isBefore = (a: Element, b: Element) =>
  a.compareDocumentPosition(b) === Node.DOCUMENT_POSITION_FOLLOWING;

describe('MiniBoard', () => {
  it('shows the position as White sees it, with the lit squares under the pieces', () => {
    const { host, pieces, lit } = squares('white', AFTER_E4);
    expect(Object.keys(pieces)).toHaveLength(32);
    expect(pieces['0,0']).toBe('black rook'); // a8
    expect(pieces['4,0']).toBe('black king'); // e8
    expect(pieces['7,7']).toBe('white rook'); // h1
    expect(pieces['4,4']).toBe('white pawn'); // e4
    expect(pieces['4,6']).toBeUndefined(); // e2
    expect(lit.sort()).toEqual(['4,4', '4,6']);
    const lastTint = [...host.querySelectorAll(`path[fill="${boardColors.lastMove}"]`)].at(-1)!;
    expect(isBefore(lastTint, host.querySelector('use')!)).toBe(true);
  });

  it('turns it round for Black', () => {
    const { pieces, lit } = squares('black', AFTER_E4);
    expect(pieces['0,0']).toBe('white rook'); // h1
    expect(pieces['3,0']).toBe('white king'); // e1
    expect(pieces['7,7']).toBe('black rook'); // a8
    expect(lit.sort()).toEqual(['3,1', '3,3']);
  });

  it('draws the squares alone with no position', () => {
    const { host, pieces } = squares('white', undefined);
    expect(pieces).toEqual({});
    const dark = host.querySelector(`path[fill="${boardColors.dark}"]`)!.getAttribute('d')!;
    expect(dark.match(/M/g)).toHaveLength(32);
    expect(dark).toContain('M1 0h'); // b8, as g1 from the other side
  });

  // Inline SVG shares the page's ids, even with a screen hidden underneath, whose shapes draw nothing.
  it('draws each board with shapes of its own, one of a kind', () => {
    const board = (
      <MiniBoard position={AFTER_E4} orientation="white" lit={[]} highlight="lastMove" />
    );
    const host = drawn(
      <>
        {board}
        {board}
      </>,
    );
    // Not the whole drawing a second time, as an attribute.
    expect(host.querySelector('svg')!.hasAttribute('xml')).toBe(false);
    const ids = [...host.querySelectorAll('[id]')].map(({ id }) => id);
    // Two boards of twelve kinds of piece, each with its gradient.
    expect(ids).toHaveLength(2 * 12 * 2);
    expect(new Set(ids).size).toBe(ids.length);
    // Each draws from its own.
    for (const svg of host.querySelectorAll('svg')) {
      for (const use of svg.querySelectorAll('use'))
        expect(svg.querySelector(`g${use.getAttribute('href')}`)).not.toBeNull();
      const bodies = [...svg.querySelectorAll('path[fill^="url("]')];
      expect(bodies).toHaveLength(12);
      for (const body of bodies) {
        const [, gradient] = body.getAttribute('fill')!.match(/^url\((#.+)\)$/)!;
        expect(svg.querySelector(`linearGradient${gradient}`)).not.toBeNull();
      }
    }
  });

  it.each([
    // e2 and e4, in squares from the board's top left as each side sees it.
    ['white', '4.500 6.500', '4.500 4.500'],
    ['black', '3.500 1.500', '3.500 3.500'],
  ] as const)('draws an arrow from square to square as %s sees them', (side, from, to) => {
    const host = drawn(
      <MiniBoard
        position={AFTER_E4}
        orientation={side}
        lit={[]}
        highlight="lastMove"
        arrows={[moveArrow('e2e4', 'danger')]}
      />,
    );
    const arrow = host.querySelector(`path[fill="${toneColors.danger}"]`)!;
    expect(isBefore([...host.querySelectorAll('use')].at(-1)!, arrow)).toBe(true);
    const outline = arrow.getAttribute('d')!.slice(1, -1).split('L');
    const [first, last] = [outline[0], outline.at(-1)!].map((point) =>
      point.split(' ').map(Number),
    );
    // The shaft starts across the first square's middle, and the head's tip is the second's.
    expect(first.map((x, n) => ((x + last[n]) / 2).toFixed(3)).join(' ')).toBe(from);
    expect(outline[3]).toBe(to);
  });

  it('draws nothing for a key that is not a position', () => {
    const host = drawn(
      <MiniBoard position="not a key" orientation="white" lit={[]} highlight="lastMove" />,
    );
    expect(host.childElementCount).toBe(0);
  });

  it.each([
    [undefined, '100%'],
    [20, '160px'],
  ])('is as wide as its parent, or eight squares: %s', (squareSize, width) => {
    const host = drawn(
      <MiniBoard
        position={AFTER_E4}
        orientation="white"
        lit={[]}
        highlight="lastMove"
        squareSize={squareSize}
      />,
    );
    const board = getComputedStyle(host.firstElementChild!);
    expect(board.width).toBe(width);
    expect(board.aspectRatio).toBe('1');
  });
});
