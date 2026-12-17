import { Surface, Text, type TextProps } from '@reactive/silk-native';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

import { hovers } from '@/board/pointer';

/**
 * Text cut to `numberOfLines` (one unless given), ending in an ellipsis where
 * it runs out of room. While a mouse rests on it, text that was cut shows
 * whole in its place, raised over what's around it, which keeps its layout.
 *
 * ```tsx
 * <ClampedText role="caption" tone="secondary">Leads to Greedy grab on h6</ClampedText>
 * ```
 */
export function ClampedText({
  numberOfLines = 1,
  onPointerEnter,
  onPointerLeave,
  ...text
}: TextProps) {
  const ref = useRef<HTMLElement>(null);
  // Where the cut text sits on the page, while it shows whole.
  const [box, setBox] = useState<DOMRect>();
  // Anything that scrolls or resizes moves the text from under it.
  useEffect(() => {
    if (!box) return;
    const hide = () => setBox(undefined);
    addEventListener('scroll', hide, { capture: true, passive: true });
    addEventListener('resize', hide);
    return () => {
      removeEventListener('scroll', hide, { capture: true });
      removeEventListener('resize', hide);
    };
  }, [box]);
  const { role, tone, measure, style, children } = text;
  return (
    <>
      <Text
        // On the web, React Native's text is its element.
        ref={ref as never}
        numberOfLines={numberOfLines}
        {...text}
        onPointerEnter={(event) => {
          onPointerEnter?.(event);
          const node = ref.current;
          if (node && hovers(event.nativeEvent.pointerType) && cut(node)) {
            setBox(node.getBoundingClientRect());
          }
        }}
        onPointerLeave={(event) => {
          onPointerLeave?.(event);
          setBox(undefined);
        }}
      />
      {box
        ? createPortal(
            // Fixed to the page, so no box around the text clips it; the mouse
            // goes through to the text, whose leaving ends it.
            <div
              aria-hidden
              style={{
                position: 'fixed',
                left: box.left - INSET.x,
                top: box.top - INSET.y,
                minWidth: box.width + 2 * INSET.x,
                pointerEvents: 'none',
                zIndex: Z_INDEX,
              }}
            >
              <Surface
                elevation="raised"
                radius="sm"
                style={{ paddingHorizontal: INSET.x, paddingVertical: INSET.y }}
              >
                <Text role={role} tone={tone} measure={measure} style={style}>
                  {children}
                </Text>
              </Surface>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}

/** Whether `node`'s text runs past its box: past its line, or its last line. */
const cut = (node: HTMLElement) =>
  node.scrollWidth > node.clientWidth || node.scrollHeight > node.clientHeight;

/** Room around the whole text, which stays where the cut text was. */
const INSET = { x: 4, y: 2 };

/** Over the page, under Silk's floating layers (40), so a tooltip opened on the text lands over it. */
const Z_INDEX = 39;
