import { FLOATING_Z_INDEX, Surface } from '@reactive/silk-native';
import {
  type RefObject,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';

import { hovers } from '@/pointing';

/**
 * Shows any text the page cut off (`numberOfLines`, which ends it in an
 * ellipsis) whole while a mouse rests on it: a copy laid over it in its
 * place, raised over what's around it, so nothing moves. Rendered once, at
 * the app's root, so every cut text gets it.
 */
export function CutTextReveal() {
  const [{ text, turn }, setShown] = useState<{ text?: HTMLElement; turn: number }>({ turn: 0 });
  // What shows, for pointer events that come before React renders it.
  const shown = useRef<HTMLElement>(undefined);
  // The cut text the mouse is resting on, until it has rested long enough.
  const resting = useRef<Resting>(undefined);
  const show = (next?: HTMLElement) => {
    stopResting(resting);
    shown.current = next;
    setShown(({ turn }) => ({ text: next, turn: turn + 1 }));
  };
  const onOver = useEffectEvent(({ target, pointerType, buttons }: PointerEvent) => {
    // A drag (a piece on its way to a square) passes over text without resting on it.
    const hovered = hovers(pointerType) && !buttons ? cutTextAt(target) : undefined;
    const next = hovered && overflows(hovered) ? hovered : undefined;
    // Onto another part of the same text (a piece letter in a move) is still resting on it.
    if (next && next === resting.current?.text) return;
    stopResting(resting);
    if (next === shown.current) return;
    // From one cut text to the next it follows at once; from anything else, once the mouse rests.
    if (next && !shown.current) {
      resting.current = { text: next, timer: window.setTimeout(() => show(next), REST_MS) };
    } else show(next);
  });
  // The mouse leaving the window.
  const onOut = useEffectEvent(({ relatedTarget }: PointerEvent) => {
    if (!relatedTarget) show(undefined);
  });
  useEffect(() => {
    // Effect events are called from inside the effect, never handed out.
    const over = (event: PointerEvent) => onOver(event);
    const out = (event: PointerEvent) => onOut(event);
    document.addEventListener('pointerover', over, { passive: true });
    document.addEventListener('pointerout', out, { passive: true });
    return () => {
      stopResting(resting);
      document.removeEventListener('pointerover', over);
      document.removeEventListener('pointerout', out);
    };
  }, []);
  // A new box for each text comes last in the page, so over the popover the text is in.
  return text ? <Whole key={turn} text={text} onGone={() => show(undefined)} /> : null;
}

/** How long a mouse rests on cut text before it shows whole. */
const REST_MS = 250;

/** Cut text the mouse rests on, with the timer that shows it whole once it has rested long enough. */
interface Resting {
  readonly text: HTMLElement;
  readonly timer: number;
}

function stopResting(resting: RefObject<Resting | undefined>) {
  clearTimeout(resting.current?.timer);
  resting.current = undefined;
}

/**
 * `text`'s copy, whole, over the page where `text` is, until the text fits or
 * what holds it scrolls.
 */
function Whole({ text, onGone }: { readonly text: HTMLElement; readonly onGone: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const words = useRef<HTMLDivElement>(null);
  // Before it paints, so it shows where the text is from its first frame.
  useLayoutEffect(() => {
    const stopCopying = copyWhileCut(text, words.current!, onGone);
    const stopFollowing = follow(text, box.current!, insetOf(box.current!, words.current!));
    const stopWatching = goOnScroll(text, onGone);
    return () => {
      stopCopying();
      stopFollowing();
      stopWatching();
    };
  }, [text, onGone]);
  return createPortal(
    // Fixed to the page, so no box around the text clips it; the mouse goes
    // through it to the page, which says when it leaves the text.
    <div ref={box} aria-hidden style={{ ...BOX, zIndex: zIndexOver(text) }}>
      <Surface elevation="raised" border="subtle" radius="sm" style={PADDED}>
        <div ref={words} />
      </Surface>
    </div>,
    document.body,
  );
}

/** Copies `text` into `words`, again as its words or looks change, until it fits. */
function copyWhileCut(text: HTMLElement, words: HTMLElement, onFits: () => void) {
  const copy = () => {
    if (overflows(text)) words.replaceChildren(copyOf(text));
    else onFits();
  };
  copy();
  const changes = new MutationObserver(copy);
  changes.observe(text, { subtree: true, childList: true, characterData: true, attributes: true });
  const sizes = new ResizeObserver(copy);
  sizes.observe(text);
  return () => {
    changes.disconnect();
    sizes.disconnect();
  };
}

/** Keeps `box` over `text`, each frame `text` moves (a row that slides, a line that reflows). */
function follow(text: HTMLElement, box: HTMLElement, inset: Inset) {
  let frame = 0;
  let at: DOMRect | undefined;
  const step = () => {
    const rect = text.getBoundingClientRect();
    if (!same(rect, at)) place(box, rect, inset, linesOf(text), roomOf(text));
    at = rect;
    frame = requestAnimationFrame(step);
  };
  step();
  return () => cancelAnimationFrame(frame);
}

/** Calls `onGone` when what holds `text` scrolls, which takes it from under the mouse. */
function goOnScroll(text: HTMLElement, onGone: () => void) {
  const scrolled = ({ target }: Event) => {
    if (target === document || (target instanceof Node && target.contains(text))) onGone();
  };
  addEventListener('scroll', scrolled, { capture: true, passive: true });
  return () => removeEventListener('scroll', scrolled, { capture: true });
}

/** How far in from `box` its `words` start: its surface's border and padding. */
function insetOf(box: HTMLElement, words: HTMLElement): Inset {
  const outer = box.getBoundingClientRect();
  const inner = words.getBoundingClientRect();
  return { x: inner.left - outer.left, y: inner.top - outer.top };
}

/**
 * The text at `target` that the page cuts, if any: it or the text it is in,
 * up to the first view (React Native Web lays views out as flex boxes, and text never).
 */
function cutTextAt(target: EventTarget | null) {
  for (let node = target instanceof Element ? target : null; node; node = node.parentElement) {
    const style = getComputedStyle(node);
    if (style.display === 'flex') return undefined;
    if (style.textOverflow === 'ellipsis' || linesOf(node)) return node as HTMLElement;
  }
  return undefined;
}

/**
 * Whether the page cut `text`: a line that runs past its width, or text cut
 * to a few lines that runs past its last (by more than the pixel a line's
 * rounding leaves over).
 */
const overflows = (text: HTMLElement) =>
  linesOf(text) ? text.scrollHeight > text.clientHeight + 1 : text.scrollWidth > text.clientWidth;

/** The lines `text` is cut to, when more than its one line. */
const linesOf = (text: Element) => {
  const lines = parseInt(getComputedStyle(text).webkitLineClamp, 10);
  return Number.isNaN(lines) ? undefined : lines;
};

/**
 * `text`'s copy, as it looks but uncut and out of reach: nothing in it takes
 * focus or answers to the text's names. What it inherits from around it is
 * set on it, since the copy is elsewhere on the page.
 */
function copyOf(text: HTMLElement) {
  const copy = text.cloneNode(true) as HTMLElement;
  for (const node of [copy, ...copy.querySelectorAll('*')]) {
    for (const name of NAMES) node.removeAttribute(name);
  }
  copy.inert = true;
  const looks = getComputedStyle(text);
  for (const name of INHERITED) copy.style.setProperty(name, looks.getPropertyValue(name));
  Object.assign(copy.style, UNCUT);
  return copy;
}

/** What names an element for scripts, tests and screen readers, which its copy must not repeat. */
const NAMES = ['id', 'data-testid', 'role', 'aria-live', 'tabindex'];

/** What text takes from around it that would change how its copy looks. */
const INHERITED = [
  'color',
  'font-family',
  'font-size',
  'font-style',
  'font-variant-numeric',
  'font-weight',
  'letter-spacing',
  'line-height',
  'text-transform',
];

/** Undoes what cuts text: one line, or a few, ending in an ellipsis. */
const UNCUT = {
  display: 'block',
  overflow: 'visible',
  width: 'auto',
  maxWidth: 'none',
  whiteSpace: 'normal',
  overflowWrap: 'break-word',
  textOverflow: 'clip',
  webkitLineClamp: 'none',
} satisfies Partial<CSSStyleDeclaration>;

/**
 * Where a line's copy may run on to: the right edge of what clips the text
 * (its list or card), else the window's, less a little room.
 */
function roomOf(text: HTMLElement) {
  for (let node = text.parentElement; node && node !== document.body; node = node.parentElement) {
    if (getComputedStyle(node).overflowX !== 'visible') {
      return Math.min(node.getBoundingClientRect().right, innerWidth - EDGE);
    }
  }
  return innerWidth - EDGE;
}

/** Room left between a long line's copy and the window's edge. */
const EDGE = 8;

/**
 * Just under Silk's floating layers, or level with the one the text is in (a
 * popover, a dialog). Of two layers level with each other, the last in the page
 * covers the other: the box covers the popover, and a tooltip opened later
 * covers the box. A dialog's tooltips are inside it, so the box covers them too.
 */
function zIndexOver(text: HTMLElement) {
  let z = PAGE_Z_INDEX;
  // The outermost z-index is the layer's: any inside it only orders the layer's own parts.
  for (let node = text.parentElement; node && node !== document.body; node = node.parentElement) {
    const own = parseInt(getComputedStyle(node).zIndex, 10);
    if (!Number.isNaN(own)) z = own;
  }
  return Math.max(PAGE_Z_INDEX, z);
}

const PAGE_Z_INDEX = FLOATING_Z_INDEX - 1;

const same = (rect: DOMRect, at?: DOMRect) =>
  at !== undefined && rect.left === at.left && rect.top === at.top && rect.width === at.width;

/**
 * Lays `box` over the cut text at `rect`, its words where the cut text's are:
 * a line runs on to the right as far as `right`, and text cut to `lines`
 * keeps its width and runs on down.
 */
function place(
  box: HTMLElement,
  rect: DOMRect,
  inset: Inset,
  lines: number | undefined,
  right: number,
) {
  const width = rect.width + 2 * inset.x;
  box.style.left = `${rect.left - inset.x}px`;
  box.style.top = `${rect.top - inset.y}px`;
  box.style.minWidth = `${width}px`;
  box.style.width = lines ? `${width}px` : '';
  box.style.maxWidth = `${Math.max(right - rect.left + inset.x, width)}px`;
}

interface Inset {
  readonly x: number;
  readonly y: number;
}

/** Room around the whole text, which stays where the cut text was. */
const PADDED = { paddingHorizontal: 4, paddingVertical: 2 };

const BOX = { position: 'fixed', pointerEvents: 'none' } as const;
