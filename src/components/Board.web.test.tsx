import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { PieceNode } from '@lichess-org/chessground/types';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

import type { Drawing } from '@/board/drawing';
import { endingExamples } from '@/board/endingExamples';
import type { BoardProps } from '@/board/props';
import { gameEnding } from '@/game/ending';
import { lastPosition } from '@/game/replay';

import Board from './Board';

// Chessground in jsdom, with the browser's parts it needs played by hand: the
// board's size, ResizeObserver, animation frames and the clock, which move
// only when a test says so.
let size = 320;
const frames = new Map<number, FrameRequestCallback>();
let lastFrame = 0;
const observers = new Set<ResizeObserverCallback>();
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** Runs the frames asked for so far, `ms` from now: by default late enough to finish any slide. */
const frame = (ms = 1000) =>
  act(() => {
    const now = performance.now() + ms;
    const due = [...frames.values()];
    frames.clear();
    for (const callback of due) callback(now);
  });

/** Time passing by `ms`, with no frame drawn. */
const wait = (ms: number) => act(() => jest.advanceTimersByTime(ms));

/** Resizes the board, as a screen covering it (0) or leaving it does. */
const resize = (to: number) =>
  act(() => {
    size = to;
    const entries = [
      { contentRect: { width: size, height: size } },
    ] as unknown as ResizeObserverEntry[];
    for (const callback of observers) callback(entries, {} as ResizeObserver);
  });

/** Every SVG attribute chessground wrote with NaN in it. */
const nans = () =>
  [...document.querySelectorAll('cg-container svg *')].flatMap((el) =>
    [...el.attributes]
      .filter((a) => a.value.includes('NaN'))
      .map((a) => `<${el.tagName} ${a.name}="${a.value}">`),
  );

/** How many arrows are drawn. */
const arrows = () => document.querySelectorAll('svg.cg-shapes line').length;

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const AFTER_E4 = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';
const board = (props: Partial<BoardProps> = {}): BoardProps => ({
  fen: START,
  orientation: 'white',
  turnColor: 'white',
  dests: {},
  check: false,
  onMove: () => {},
  ...props,
});

/** The lesson's arrow for ...c6. */
const ARROW: Drawing[] = [{ kind: 'arrow', from: 'c7', to: 'c6', tone: 'main' }];

let root: Root;
beforeEach(() => {
  jest.useFakeTimers({ doNotFake: ['requestAnimationFrame', 'cancelAnimationFrame'] });
  size = 320;
  frames.clear();
  observers.clear();
  window.requestAnimationFrame = (callback) => {
    frames.set(++lastFrame, callback);
    return lastFrame;
  };
  window.cancelAnimationFrame = (id) => frames.delete(id ?? 0);
  window.ResizeObserver = class {
    constructor(private readonly callback: ResizeObserverCallback) {
      observers.add(callback);
    }
    observe() {}
    unobserve() {}
    disconnect() {
      observers.delete(this.callback);
    }
  };
  Element.prototype.getBoundingClientRect = () => new DOMRect(0, 0, size, size);
  root = createRoot(document.body.appendChild(document.createElement('div')));
});
afterEach(() => {
  act(() => root.unmount());
  jest.useRealTimers();
});

describe('a board drawing its first position', () => {
  it('says so once its paint surely shows, so a still board under it can go', () => {
    let drawn = 0;
    act(() => root.render(<Board {...board()} onDrawn={() => drawn++} />));
    // Its first frame paints it; the next frame's callbacks come after that paint.
    frame();
    frame();
    wait(999);
    expect(drawn).toBe(0);
    wait(1);
    expect(drawn).toBe(1);
    // Nor again when it is covered and comes back.
    resize(0);
    resize(320);
    frame();
    frame();
    wait(1000);
    expect(drawn).toBe(1);
  });

  it('waits for a size to draw in, as a web view still laying out has none', () => {
    size = 0;
    let drawn = 0;
    act(() => root.render(<Board {...board()} onDrawn={() => drawn++} />));
    frame();
    frame();
    wait(1000);
    expect(drawn).toBe(0);
    resize(320);
    frame();
    frame();
    wait(1000);
    expect(drawn).toBe(1);
  });

  it('waits again when hidden between its frames', () => {
    let drawn = 0;
    act(() => root.render(<Board {...board()} onDrawn={() => drawn++} />));
    frame();
    resize(0);
    frame();
    wait(1000);
    expect(drawn).toBe(0);
    resize(320);
    frame();
    frame();
    wait(1000);
    expect(drawn).toBe(1);
  });

  it('waits again when hidden during the wait for its paint to show', () => {
    let drawn = 0;
    act(() => root.render(<Board {...board()} onDrawn={() => drawn++} />));
    frame();
    frame();
    resize(0);
    wait(1000);
    expect(drawn).toBe(0);
    resize(320);
    frame();
    frame();
    wait(1000);
    expect(drawn).toBe(1);
  });

  it('waits the whole time again when shown again within the wait', () => {
    let drawn = 0;
    act(() => root.render(<Board {...board()} onDrawn={() => drawn++} />));
    frame();
    frame();
    wait(500);
    resize(0);
    resize(320);
    wait(500);
    frame();
    frame();
    wait(999);
    expect(drawn).toBe(0);
    wait(1);
    expect(drawn).toBe(1);
  });

  it('says nothing once gone', () => {
    let drawn = 0;
    act(() => root.render(<Board {...board()} onDrawn={() => drawn++} />));
    frame();
    frame();
    act(() => root.render(null));
    wait(1000);
    expect(drawn).toBe(0);
  });
});

describe('a board covered while chessground has a redraw queued', () => {
  it.each<[string, Drawing[], string]>([
    [
      'free play',
      [{ kind: 'badge', square: 'e4', quality: 'best' }],
      'svg.cg-custom-svgs g[transform]',
    ],
    ['the lesson', ARROW, 'svg.cg-shapes line'],
  ])('draws nothing at NaN in %s, and draws again once uncovered', async (_, drawings, drawn) => {
    act(() => root.render(<Board {...board()} />));
    frame();
    // The move slides, and its drawings are set, on frames still to come.
    act(() =>
      root.render(
        <Board
          {...board({ fen: AFTER_E4, turnColor: 'black', lastMove: ['e2', 'e4'], drawings })}
        />,
      ),
    );
    resize(0);
    frame();
    frame();
    expect(nans()).toEqual([]);

    resize(320);
    frame();
    frame();
    expect(nans()).toEqual([]);
    expect(document.querySelector(drawn)).not.toBeNull();
  });
});

describe('a board with no size', () => {
  /** Where chessground placed the piece on `square`. */
  const placed = (square: string) =>
    [...document.querySelectorAll<PieceNode>('cg-board piece')].find(
      (piece) => piece.cgKey === square,
    )?.style.transform;
  /** The page scrolls or the window resizes, so chessground measures again when it next draws. */
  const scroll = () => act(() => void document.dispatchEvent(new Event('scroll')));

  it('draws nothing at NaN in the frame it is covered, when the page scrolls too', () => {
    act(() => root.render(<Board {...board()} />));
    frame();
    // The arrow is drawn on a frame still to come.
    act(() => root.render(<Board {...board({ drawings: ARROW })} />));
    // Covered: its observers hear of the lost size only after the next frame.
    size = 0;
    scroll();
    frame();
    expect(nans()).toEqual([]);
    expect(arrows()).toBe(1);
  });

  it('takes a new position and its drawings while covered, placed once uncovered', () => {
    act(() => root.render(<Board {...board()} />));
    frame();
    resize(0);
    act(() =>
      root.render(<Board {...board({ fen: AFTER_E4, turnColor: 'black', drawings: ARROW })} />),
    );
    frame();
    frame();
    expect(nans()).toEqual([]);
    expect(arrows()).toBe(1);
    resize(320);
    // e4 is the fifth file, fifth row from the top, on squares 40 pixels wide.
    expect(placed('e4')).toBe('translate(160px,160px)');
    expect(placed('e2')).toBeUndefined();
  });

  it('places a piece still sliding when it is uncovered, in the frame before its size is heard of', () => {
    act(() => root.render(<Board {...board()} />));
    frame();
    resize(0);
    act(() => root.render(<Board {...board({ fen: AFTER_E4, turnColor: 'black' })} />));
    size = 320;
    // Halfway from e2 to e4, at 240 and 160 pixels from the top.
    frame(100);
    expect(placed('e4')).toBe('translate(160px,200px)');
    frame();
    expect(placed('e4')).toBe('translate(160px,160px)');
  });

  it('turns around while covered', () => {
    act(() => root.render(<Board {...board({ drawings: ARROW })} />));
    frame();
    resize(0);
    act(() => root.render(<Board {...board({ orientation: 'black', drawings: ARROW })} />));
    scroll();
    frame();
    expect(nans()).toEqual([]);
    expect(arrows()).toBe(1);
    resize(320);
    // From Black's side a1 is the top right corner.
    expect(placed('a1')).toBe('translate(280px,0px)');
  });

  it.each([
    ['no size', 0, 0],
    ['no height yet', 320, 0],
  ])('draws its arrows square when made with %s', (_, width, height) => {
    const measured = Element.prototype.getBoundingClientRect;
    Element.prototype.getBoundingClientRect = () => new DOMRect(0, 0, width, height);
    act(() => root.render(<Board {...board({ drawings: ARROW })} />));
    frame();
    // Straight up the c file, as on a square board.
    const line = document.querySelector('svg.cg-shapes line')!;
    expect(['x1', 'y1', 'x2'].map((name) => line.getAttribute(name))).toEqual([
      '-1.5',
      '-2.5',
      '-1.5',
    ]);
    Element.prototype.getBoundingClientRect = measured;
    resize(320);
    expect(placed('a1')).toBe('translate(0px,280px)');
  });
});

describe('a board turned around with a redraw queued', () => {
  const OTHER: Drawing[] = [{ kind: 'arrow', from: 'b2', to: 'b3', tone: 'main' }];
  const turned = (drawings: Drawing[]) => ({ orientation: 'black' as const, drawings });
  // From Black's side the b file is the seventh from the left.
  it.each<[string, Partial<BoardProps>[], string[]]>([
    ['its arrow gone as it turns', [{ drawings: ARROW }, turned([])], []],
    ['another arrow as it turns', [{ drawings: ARROW }, turned(OTHER)], ['2.5']],
    ['its arrow gone once turned', [turned(ARROW), turned([])], []],
    ['another arrow once turned', [turned(ARROW), turned(OTHER)], ['2.5']],
    [
      'its arrow changed before and after',
      [{ drawings: ARROW }, turned([]), turned(OTHER)],
      ['2.5'],
    ],
  ])('shows the arrows it has now: %s', (_, updates, files) => {
    for (const covered of [false, true]) {
      // A new key makes a new board.
      act(() => root.render(<Board key={String(covered)} {...board()} />));
      frame();
      if (covered) resize(0);
      frame();
      for (const props of updates) {
        act(() => root.render(<Board key={String(covered)} {...board(props)} />));
      }
      frame();
      resize(320);
      frame();
      const lines = [...document.querySelectorAll('svg.cg-shapes line')];
      expect(lines.map((line) => line.getAttribute('x1'))).toEqual(files);
    }
  });
});

describe('an arrow the learner drew', () => {
  it('is cleared as the sides are swapped', () => {
    act(() => root.render(<Board {...board()} />));
    frame();
    /** The right button at a point on the page. */
    const press = (type: string, clientX: number, clientY: number) =>
      act(() => {
        const target = document.querySelector('cg-board')!;
        target.dispatchEvent(new MouseEvent(type, { button: 2, bubbles: true, clientX, clientY }));
      });
    // From c7 to c6, on squares 40 pixels wide.
    press('mousedown', 100, 60);
    press('mousemove', 100, 100);
    frame();
    press('mouseup', 100, 100);
    frame();
    expect(arrows()).toBe(1);

    act(() => root.render(<Board {...board({ orientation: 'black' })} />));
    frame();
    expect(arrows()).toBe(0);
  });
});

describe('two boards on one page', () => {
  // As when a screen left underneath keeps its board, hidden.
  it("draw each arrow with its own board's head", () => {
    const drawings: Drawing[] = [
      { kind: 'arrow', from: 'e2', to: 'e4', tone: 'engine' },
      { kind: 'arrow', from: 'g1', to: 'f3', tone: 'plan', dashed: true },
    ];
    act(() =>
      root.render(
        <>
          <Board {...board({ drawings })} />
          <Board {...board({ drawings })} />
        </>,
      ),
    );
    frame();
    frame();
    const boards = [...document.querySelectorAll<HTMLElement>('cg-container')];
    expect(boards).toHaveLength(2);
    for (const container of boards) {
      const lines = [...container.querySelectorAll('svg.cg-shapes line')];
      expect(lines).toHaveLength(2);
      for (const line of lines) {
        const head = line.getAttribute('marker-end')!.slice('url(#'.length, -1);
        expect(container.contains(document.getElementById(head))).toBe(true);
      }
    }
  });
});

describe("a game's ending", () => {
  const { line, learner } = endingExamples.find(({ title }) => title === 'Loss')!;
  const mated = lastPosition(line);
  const ending = gameEnding(mated, learner)!;
  const spot = () => {
    const veil = document.querySelector<HTMLElement>('cg-ending .veil')!;
    return [veil.style.getPropertyValue('--spot-x'), veil.style.getPropertyValue('--spot-y')];
  };

  // Reduced motion must read as off, or the ending's layer stays empty.
  const { matchMedia } = window;
  beforeEach(() => {
    window.matchMedia = (query) => ({ matches: false, media: query }) as MediaQueryList;
  });
  afterEach(() => {
    window.matchMedia = matchMedia;
  });

  it("moves its light with the learner's king when the board turns around", () => {
    const props = { fen: mated.fen, check: true, ending };
    act(() => root.render(<Board {...board(props)} />));
    frame();
    // Fool's mate: the learner, White, is mated on e1, the middle of the bottom rank's fifth square.
    expect(spot()).toEqual(['56.25%', '93.75%']);

    act(() => root.render(<Board {...board({ ...props, orientation: 'black' })} />));
    frame();
    // From Black's side, e1 is the fourth square of the top rank.
    expect(document.querySelectorAll('cg-ending')).toHaveLength(1);
    expect(spot()).toEqual(['43.75%', '6.25%']);
  });
});

describe('a preview that cuts (trap family boards)', () => {
  // Two boards of one trap: from the start, a knight on f3 then on c3, a pawn on e4 on both.
  const E4_NF3 = 'rnbqkbnr/pppppppp/8/8/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 0 1';
  const E4_NC3 = 'rnbqkbnr/pppppppp/8/8/4P3/2N5/PPPP1PPP/R1BQKBNR b KQkq - 0 1';
  const previewPieces = () =>
    [...document.querySelectorAll<HTMLElement>('cg-preview piece')].map(
      (piece) => `${piece.dataset.square} ${piece.className}`,
    );
  const show = (preview: string, previewCut: boolean) => {
    act(() => root.render(<Board {...board({ preview, previewCut })} />));
    frame();
  };

  it('keeps a piece on the same square, puts the new one straight on its square, and fades out the old', () => {
    show(E4_NF3, false);
    const pawn = document.querySelector<HTMLElement>('cg-preview piece[data-square="e4"]');
    show(E4_NC3, true);
    expect(document.querySelector('cg-preview piece[data-square="e4"]')).toBe(pawn);
    expect(document.querySelector('.cg-wrap')!.classList.contains('preview-cut')).toBe(true);
    const knight = document.querySelector<HTMLElement>('cg-preview piece[data-square="c3"]')!;
    // On its square at once, not sliding from b1: c3 is the third file, sixth row from the top.
    expect(knight.style.transform).toBe('translate(200%, 500%)');
    expect(previewPieces()).toEqual([
      'e4 white pawn',
      'f3 white knight leaving',
      'c3 white knight arriving',
    ]);
    wait(120);
    expect(previewPieces()).toEqual(['e4 white pawn', 'c3 white knight arriving']);
  });

  it('slides a piece on from where the last preview had it, one move on', () => {
    // 1.e4 e5 2.Nf3 Nf6 3.Nxe5: the knight goes on from f3, though the game has it on g1.
    const NXE5 = 'rnbqkb1r/pppp1ppp/5n2/4N3/4P3/8/PPPP1PPP/RNBQKB1R b KQkq - 0 1';
    const NF6 = 'rnbqkb1r/pppp1ppp/5n2/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 0 1';
    show(NF6, false);
    const pawn = document.querySelector('cg-preview piece[data-square="e4"]');
    // Where each piece is laid out before it slides.
    const starts: string[] = [];
    const add = jest.spyOn(Node.prototype, 'appendChild').mockImplementation(function (
      this: Node,
      child,
    ) {
      const { dataset, style } = child as unknown as HTMLElement;
      if (dataset?.square === 'e5') starts.push(style.transform);
      return this.insertBefore(child, null);
    });
    try {
      act(() =>
        root.render(<Board {...board({ preview: NXE5, previewMove: ['f3', 'e5'] as const })} />),
      );
      frame();
    } finally {
      add.mockRestore();
    }
    // f3 is the sixth file, sixth row from the top.
    expect(starts).toEqual(['translate(500%, 500%)']);
    expect(document.querySelector('cg-preview piece[data-square="e4"]')).toBe(pawn);
    expect(document.querySelector('cg-preview piece[data-square="f3"]')).toBeNull();
    // The pawn it takes is gone.
    expect(previewPieces().filter((each) => each.startsWith('e5'))).toEqual(['e5 white knight']);
  });

  it('slides again once the cut ends, dropping a piece still fading out', () => {
    show(E4_NF3, true);
    show(E4_NC3, true);
    show(E4_NF3, false);
    expect(previewPieces()).toEqual(['e4 white pawn', 'f3 white knight']);
    expect(document.querySelector('.cg-wrap')!.classList.contains('preview-cut')).toBe(false);
    // What stands there already doesn't fade in again at the next cut.
    show(E4_NF3, true);
    expect(previewPieces()).toEqual(['e4 white pawn', 'f3 white knight']);
  });
});
