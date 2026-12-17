import { Surface } from '@reactive/silk-native';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

import { hovers } from '@/board/pointer';

/**
 * Shows any text the page cut off (`numberOfLines`, which ends it in an
 * ellipsis) whole while a mouse rests on it: a copy laid over it in its
 * place, raised over what's around it, so nothing moves. Rendered once, at
 * the app's root, so every cut text gets it.
 */
export function CutTextReveal() {
  const [text, setText] = useState<HTMLElement>();
  useEffect(() => {
    const over = ({ target, pointerType }: PointerEvent) => {
      const text = hovers(pointerType) ? cutTextAt(target) : undefined;
      setText(text && overflows(text) ? text : undefined);
    };
    // The mouse leaving the window.
    const out = ({ relatedTarget }: PointerEvent) => {
      if (!relatedTarget) setText(undefined);
    };
    document.addEventListener('pointerover', over, { passive: true });
    document.addEventListener('pointerout', out, { passive: true });
    return () => {
      document.removeEventListener('pointerover', over);
      document.removeEventListener('pointerout', out);
    };
  }, []);
  return text ? <Whole text={text} onGone={() => setText(undefined)} /> : null;
}

/** `text`'s copy, whole, over the page where `text` is, until it fits or the page scrolls. */
function Whole({ text, onGone }: { readonly text: HTMLElement; readonly onGone: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const words = useRef<HTMLDivElement>(null);
  // Placed before it paints, then moved with the text each frame it moves (a
  // row that slides, a line that reflows), and copied again as its words change.
  useLayoutEffect(() => {
    const copy = () => words.current!.replaceChildren(copyOf(text));
    copy();
    const changes = new MutationObserver(copy);
    changes.observe(text, { subtree: true, childList: true, characterData: true });
    // How far in from the box the words start: the surface's border and padding.
    const outer = box.current!.getBoundingClientRect();
    const inner = words.current!.getBoundingClientRect();
    const inset = { x: inner.left - outer.left, y: inner.top - outer.top };
    let frame = 0;
    let at: DOMRect | undefined;
    const follow = () => {
      const rect = text.getBoundingClientRect();
      if (!same(rect, at)) place(box.current!, rect, inset, linesOf(text));
      at = rect;
      frame = requestAnimationFrame(follow);
    };
    follow();
    const fits = new ResizeObserver(() => {
      if (!overflows(text)) onGone();
    });
    fits.observe(text);
    addEventListener('scroll', onGone, { capture: true, passive: true });
    return () => {
      cancelAnimationFrame(frame);
      changes.disconnect();
      fits.disconnect();
      removeEventListener('scroll', onGone, { capture: true });
    };
  }, [text, onGone]);
  return createPortal(
    // Fixed to the page, so no box around the text clips it; the mouse goes
    // through it to the page, which says when it leaves the text.
    <div ref={box} aria-hidden style={BOX}>
      <Surface elevation="raised" radius="sm" style={PADDED}>
        <div ref={words} />
      </Surface>
    </div>,
    document.body,
  );
}

/**
 * The text at `target` that the page cuts to its lines, if any: it or the
 * text it is in, up to the first view (React Native Web lays views out as
 * flex boxes, and text never).
 */
function cutTextAt(target: EventTarget | null) {
  for (let node = target instanceof Element ? target : null; node; node = node.parentElement) {
    const style = getComputedStyle(node);
    if (style.display === 'flex') return undefined;
    if (style.textOverflow === 'ellipsis' || linesOf(node)) return node as HTMLElement;
  }
  return undefined;
}

/** Whether `text` runs past its box: past its line, or its last line. */
const overflows = (text: HTMLElement) =>
  text.scrollWidth > text.clientWidth || text.scrollHeight > text.clientHeight;

/** The lines `text` is cut to, when more than its one line. */
const linesOf = (text: Element) => {
  const lines = parseInt(getComputedStyle(text).webkitLineClamp, 10);
  return Number.isNaN(lines) ? undefined : lines;
};

/**
 * `text`'s copy, as it looks but uncut. What it inherits from around it is
 * set on it, since the copy is elsewhere on the page.
 */
function copyOf(text: HTMLElement) {
  const copy = text.cloneNode(true) as HTMLElement;
  const looks = getComputedStyle(text);
  for (const name of INHERITED) copy.style.setProperty(name, looks.getPropertyValue(name));
  Object.assign(copy.style, UNCUT);
  return copy;
}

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
  maxWidth: 'none',
  whiteSpace: 'normal',
  textOverflow: 'clip',
  webkitLineClamp: 'none',
} satisfies Partial<CSSStyleDeclaration>;

const same = (rect: DOMRect, at?: DOMRect) =>
  at !== undefined && rect.left === at.left && rect.top === at.top && rect.width === at.width;

/**
 * Lays `box` over the cut text at `rect`, its words where the cut text's are: a line
 * runs on to the right, and text cut to `lines` keeps its width and runs on down.
 */
function place(box: HTMLElement, rect: DOMRect, inset: Inset, lines?: number) {
  box.style.left = `${rect.left - inset.x}px`;
  box.style.top = `${rect.top - inset.y}px`;
  box.style.minWidth = `${rect.width + 2 * inset.x}px`;
  box.style.width = lines ? box.style.minWidth : '';
}

interface Inset {
  readonly x: number;
  readonly y: number;
}

/** Room around the whole text, which stays where the cut text was. */
const PADDED = { paddingHorizontal: 4, paddingVertical: 2 };

const BOX = {
  position: 'fixed',
  pointerEvents: 'none',
  // Over the page, under Silk's floating layers (40), so a tooltip opened on the text lands over it.
  zIndex: 39,
} as const;
